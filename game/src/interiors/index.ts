/**
 * Walkable building interiors.
 *
 * Every venue (and a few non-venue places: your friend's mökki) gets a procedural interior built from a
 * deterministic layout (layout.ts) in its own THREE.Scene. The sim keeps plain-data state
 * (SimState.interior: id + local x/z/yaw + seat); this module provides the collision (InteriorWorld)
 * to the sim, renders the room, its NPCs and remote players who are in the same room, runs the indoor
 * camera and turns E at points of interest into the existing commands / menus.
 *
 * main.ts wiring:
 *   const interiors = new InteriorSystem({ world, outdoor: scene, parent: app, hooks });
 *   simWorld.interior = (id) => interiors.interiorWorld(id);
 *   outdoors E:   const d = interiors.doorNear(x, z, 4); if (d) interiors.requestEnter(d.id);
 *   indoors E:    interiors.interact(state)
 *   prompt:       interiors.prompt(state)
 *   each frame (after net.update): const indoors = interiors.frame(dt, state, rig, clock, camera);
 *                 renderer.render(indoors ? interiors.scene : scene, camera);
 */
import * as THREE from "three";
import type { World } from "../types";
import type { Command, InteriorWorld, SimState, ToastKind } from "../sim/types";
import type { MenuEntry } from "../sim/items";
import { ITEMS, styleMenu, venueMenu } from "../sim/items";
import { skiHireMenu } from "../sim/skiHire"; // (skis)
import { STYLE_COPY } from "../sim/venueStyle"; // (venues)
import { CLUB_COPY, type ClubConcept } from "../sim/clubs"; // (clubs)
import { ClubFx, strobeLevel } from "./clubFx"; // (clubs)
import { isTuikku, tuikkuMenu } from "./tuikku"; // (tuikku)
import { TUIKKU_ENABLED } from "../flags";
import type { ItemId } from "../sim/types";
import { hourOfDay } from "../sim/state";
import { SIPS } from "../sim/carry";
import type { CameraRig } from "../player/cameraRig";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { remoteHands, type RemoteHandGate } from "../net/remotes";
import { clearHeld } from "../hands/pose";
import { idlePose, walkPose, drunkOverlay, stridePhase } from "../npc/anim";
import { bareLook } from "../npc/look";
import { Bubbles } from "../npc/talk";
import { audio } from "../audio";
import { buildInterior, type BuiltInterior } from "./build";
import { makeCollider, makeLayout, Rand, type Collider, type InteriorKind, type InteriorLayout, type Point } from "./layout";
import { pointReach } from "./counterFaces";
import { interactionSpots, SPOT_SLACK } from "../world/spots";
import { InteriorLife, dancePose, sitPose } from "./life";
import { remoteEmote } from "../player/emotes";
import { remoteSkiPose } from "../player/shotskiPose"; // (shotski)
import { carryPose, weaponFromBits } from "../combat/weapons";
import { InteriorAudio, JUKEBOX, STYLES } from "./audio";
/** (barfix) the bartender on the fourth, eighth... song skip in a row */
const JUKE_QUIP = [
  'The bartender: "Pick one. Any one. Please."',
  'The bartender: "That machine has feelings, you know."',
  'The bartender: "If you change it again I\'m putting on the tango. Forever."',
];
import { addBandPoster, bandNow, BANTER, BAND_NAME, gigOn } from "./band";
import { BarGames } from "./bargames"; // (bargames) darts in the bar games room
import { BarFight } from "./fight"; // (barfight) fights in bars / clubs / restaurants
import { aimAt, AIM_STEAL, SWITCH_S } from "../player/actions"; // (interact) stable E target
import { toLook } from "../net/identity"; // (mpsync) stand-in bouncer carrying a remote player out
import { MEET_ID, MEET_NAME, meetDoor, meetMarker } from "./meetroom"; // (meetroom)

/** drinking games offered at an indoor bar counter (sim/party.ts) */
const PARTY_ACTS = new Set(["kippis", "contest", "roulette"]);

export interface InteriorHooks {
  push(cmd: Command): void;
  toast(text: string, kind?: ToastKind): void;
  openCounter(title: string, sub: string, entries: MenuEntry[], line: string): void;
  /** called once the camera should snap back outside */
  exited?(): void;
}

/** Loose view of a remote player (src/net/remotes.ts RemotePlayer). */
export interface RemoteLike {
  id: number;
  nick: string;
  look: Look;
  cur: { x: number; y: number; z: number; yaw: number; speed: number; intox: number; flags: number; interior: string } | null;
}

export interface InteriorOptions {
  world: World;
  outdoor: THREE.Scene;
  parent: HTMLElement;
  hooks: InteriorHooks;
  /** outdoor speech bubbles (cleared while inside) */
  outdoorBubbles?: { clear(): void };
  /** the local player's current outfit (so the indoor character matches the outdoor avatar) */
  playerLook?: () => Look | undefined;
}

/** (interact) what E points at indoors */
type ITarget =
  | { kind: "point"; p: Point }
  | { kind: "seat"; i: number; budge?: boolean } // (saunaseat) budge: someone sits there, E asks them to make room
  | { kind: "npc"; label: string; say: (r: () => number) => string; x: number; z: number; aim: number }
  | { kind: "stand" };

interface Entry {
  lay: InteriorLayout;
  col: Collider;
  iw: InteriorWorld;
}
interface ExtraDoor {
  id: string;
  name: string;
  kind: InteriorKind;
  door: [number, number];
  yaw: number;
}

/** A character drawn in the current interior (see InteriorSystem.afterDraw). id -1 = the local player. */
export interface IndoorFigure {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: Pose;
  look: Look;
  /** wire flags (remotes) */
  flags: number;
}

// net flag bits (mirrors src/net/protocol.ts F; kept local to avoid a hard dependency)
const NF = { seated: 16, dance: 256, sing: 512, sleep: 1024, plunge: 2048, cup: 4096 };
/** (mpsync) outfit of the stand-in bouncer drawn under a remote player who is being carried out */
let BOUNCER_LOOK: Look | null = null;

const POINT_LINES: Partial<Record<Point["kind"], string[]>> = {
  toilet: [
    "You use the toilet. There is a framed photo of a reindeer watching you. You feel judged.",
    "The toilet roll is sandpaper-grade. Character-building, a Finn would say.",
    'You knock. A voice: "Five more minutes!" It has been five more minutes since 23:10.',
    "You flush. The whole building hears it. A polite Finnish silence follows.",
  ],
  window: [
    "Polar night. Snow, stars, the floodlit fell and, if you squint, the aurora. Worth every euro of the minibar.",
    "You press your forehead against the cold glass. Somewhere out there, your skis are judging you.",
  ],
  dryer: [
    "Your boots are on the dryer. They smell like a reindeer's armpit, but a WARM reindeer's armpit.",
    "The boot dryer hums. Tomorrow your feet will be toasty for the first eleven seconds.",
  ],
  vip: [
    'Bouncer: "VIP only. You are a VIP: a Very Intoxicated Person. Still no."',
    'Bouncer: "Name?" You say your name. "Not on the list." There is no list. You checked.',
    "The VIPs are three retired dentists from Espoo sharing one bottle of cava.",
  ],
  rack: ["You pick up a ski. It's 190 cm. You are not.", 'A ski with a sticker: "PROPERTY OF THE RENTAL. DO NOT LICK IN THE COLD."'],
  boots: ["Every boot on the wall is either size 38 or 47. There is no in-between.", "You smell a boot. Never smell a rental boot."],
  salmiakki: [
    "You try salmiakki. Your face folds in on itself like a deck chair. A Finn nods with pride.",
    "Salty liquorice: the taste of Finnish resilience. You'll be tasting it until Tuesday.",
    '"Turkinpippuri" extra strong. Your tongue files for divorce.',
  ],
  shelf: ["You browse. Rye bread, sausage, more rye bread. A fine selection of rye bread.", "Hand warmers: €9. Your hands cost less than that."],
  tv: [
    "Slalom on TV: a Finn is leading by 0.03 s. The whole bar holds its breath. (Finns can do that for a long time.)",
    'Ski jumping replays. A man in the corner says "I could do that" for the fourth time.',
  ],
  towel: [
    "You grab a towel. It is small. It is very, very small.",
    "You grab a towel to sit on in the sauna. Etiquette: towel under the bum, always. Nothing else is covered.",
  ], // (sweepfix) no towel item: no "acquired"
  bell: ['Ding! The receptionist looks up slowly. "Yes?" You panic and ask about the weather. "Cold."'],
  // (venues)
  coat: [
    "Coat check: €3. Your jacket gets number 666. The attendant doesn't smile. Neither does the jacket.",
    '"Narikka is mandatory." You hand over your jacket, two mittens, a buff, a hat and a single ski pole. You get one ticket.',
    "The coat check is a mountain of identical black jackets. Good luck at 3 a.m.",
  ],
  slots: [
    "You feed the slot machine a euro. Three lemons. It pays out a euro. Net result: you are older.",
    "Cherry, cherry, reindeer. So close. The machine spits your euro back out of pity.",
    "The machine plays a fanfare for nobody. You won €0. The fanfare was free.",
  ],
  quiz: [
    "PUB QUIZ THURSDAY. Q1: how many words do Finns have for slush? A: yes.",
    "The beer list is chalked in three handwritings. One of them is clearly drunk.",
    'Last week\'s quiz winners: "Team Hangover". Runner-up: "Team Still Drunk".',
  ],
  songbook: [
    "The song book: 4,000 songs. 3,000 of them are Finnish tangos. 999 are power ballads. One is the birthday song.",
    'Someone has written "NOT AGAIN" next to every ballad about final countdowns.',
    "You find a song called 'Lumihanki Love'. The request slip already has 6 names on it.",
  ],
  tank: [
    "Three king crabs stare back at you. One raises a claw. You decide it's a wave.",
    'A sign on the tank: "PLEASE DO NOT NAME THE CRABS." Someone has named them Pekka, Pirkko and Kalevi.',
  ],
  dj: [
    "You request a song. The DJ nods, keeps playing the same beat. Respect.",
    '"Can you play something Finnish?" The DJ plays a techno remix of a polka. The floor goes wild.',
  ],
};

/** (clubs) DJ request lines + the two genres the DJ flips between, per club concept (sim/clubs.ts) */
const CLUB_DJ: Record<ClubConcept, string[]> = {
  disco: [
    '"Something from 1994? Everything I own is from 1994." The DJ flips the record.',
    "You request ABBA-but-not-ABBA. The DJ plays a eurodance cover of a humppa classic. The students lose it.",
  ],
  techno: [
    'You ask for "something with words". The DJ stares at you through sunglasses for 32 bars.',
    "The DJ nods without looking up. Three minutes later the kick drum changes slightly. That was your request.",
  ],
  lodge: [
    'The gondola DJ leans out of the cabin window: "HUMPPA OR HOUSE?" Before you answer: both.',
    '"Levi, Levi, oi Levi" again? The gondola DJ sighs, then plays it. Everyone climbs on the benches.',
  ],
};
const CLUB_DJ_STYLES: Record<ClubConcept, [string, string]> = { disco: ["eurodance", "schlager"], techno: ["techno", "house"], lodge: ["humppa", "house"] };

/** what a remote player indoors is doing, for its hand actions (refilled per player per frame) */
const INDOOR_GATE: RemoteHandGate = {
  mode: "inside",
  speed: 0,
  grounded: true,
  fighting: false,
  down: false,
  busy: false,
  yaw: 0,
  turn: false,
  armed: false,
  cup: false,
};

export class InteriorSystem {
  collider(id: string): Collider | null {
    return this.entries.get(id)?.col ?? null;
  }
  readonly scene = new THREE.Scene();
  private entries = new Map<string, Entry>();
  private built = new Map<string, BuiltInterior>();
  private life = new InteriorLife();
  private music = new InteriorAudio();
  private extra: ExtraDoor[] = [];
  private cur: string | null = null;
  private fadeEl: HTMLDivElement;
  private busy = false;
  private pending: { id: string; t: number } | null = null;
  private leaving = false;
  private fp = { x: 0, y: 0, z: 0, yaw: 0 };
  private camPos = new THREE.Vector3();
  private camTgt = new THREE.Vector3();
  private snapCam = true;
  private anim = { kind: "", t: 0, dur: 0 };
  private hasCup = 0;
  /** arena band state on this client: "" (unknown), "off", "break", "song:<idx>" */
  private bandMode = "";
  private bandTalkT = 0;
  private jukeIdx = -1;
  /** (barfix) jukebox presses in a row (a line from the bartender, never trouble) */
  private jukeN = 0;
  private jukeT = 0;
  private fightErr = false;
  private rnd = new Rand(Date.now() >>> 0);
  private t = 0;
  private hourT = 0;
  private steam: THREE.Points | null = null;
  private steamT = 0;
  private fog = new THREE.Fog("#000000", 500, 1000);
  private bubbles: Bubbles;
  private remoteBatch = new CharacterBatch(44, "interior-remotes");
  private remotePoses = new Map<
    number,
    {
      pose: Pose;
      tag: THREE.Sprite;
      phase: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      look: Look;
      flags: number;
      carrier?: { pose: Pose; phase: number; x: number; z: number };
    }
  >();
  /**
   * Called at the end of frame() while inside, once everybody is posed: hand-held props (weapons,
   * src/player/crime.ts). Gets the local figure (id -1) and every remote figure in this room.
   */
  afterDraw: ((figs: IndoorFigure[]) => void) | null = null;
  /** (coat) the coat check counter: prompt label + E (src/player/coatCheck.ts) */
  coatHook: { label(s: SimState): string; use(s: SimState): void } | null = null;
  /** (meetroom) Kokoustila Poro points (stand-up screen etc., interiors/meetroom.ts Standup): label null / use false = not ours */
  meetHook: { label(p: Point, s: SimState): string | null; use(p: Point, s: SimState): boolean } | null = null;
  private figs: IndoorFigure[] = [];
  private remotes: () => Iterable<RemoteLike> = () => [];
  private remoteById: (id: number) => RemoteLike | undefined = () => undefined;
  private selfId: () => number = () => -1;
  private headPos = new THREE.Vector3();
  private roomGeneration = 0;
  private pendingRemoteChat: { id: number; remote: RemoteLike; nick: string; text: string; room: string; generation: number }[] = [];
  private lastLocal = { x: 0, y: 0, z: 0 };
  private lastLocalHead = new THREE.Vector3();
  /** (bargames) darts (interiors/bargames.ts) */
  readonly bar: BarGames;
  /** (barfight) bar fights (interiors/fight.ts) */
  readonly fight: BarFight;
  /** (clubs) per-club signature spots, last song (interiors/clubFx.ts) */
  private clubFx: ClubFx;
  private musicBar0 = 0;
  private musicIdle = 99;

  constructor(private o: InteriorOptions) {
    this.scene.name = "interiors";
    this.scene.fog = this.fog;
    this.scene.add(this.life.batch.group, this.life.playerBatch.group, this.remoteBatch.group);
    this.remoteBatch.glow.value = 0.08;
    this.fadeEl = document.createElement("div");
    this.fadeEl.style.cssText = "position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .17s ease;z-index:40";
    o.parent.append(this.fadeEl);
    this.bubbles = new Bubbles(document.body);
    this.setupMokki();
    this.setupMeet(); // (meetroom)
    addBandPoster(o.world, o.outdoor);
    // (barfight)
    this.fight = new BarFight({
      push: (c) => this.o.hooks.push(c),
      say: (text, x, y, z, who, speaker) => {
        const pos = new THREE.Vector3(x, y, z);
        this.bubbles.say(text, pos, {
          small: true,
          seconds: 2.4,
          who,
          prio: 1,
          speaker,
          follow: speaker ? () => pos.set(speaker.x, speaker.y + speaker.h + 0.35, speaker.z) : undefined,
        });
      }, // (subtitles) who, prio
      seatTaken: (i) => this.life.seatsTaken.has(i),
      basePrompt: (s) => this.prompt(s), // (throw) "E: Sit down · Hold E: Grab the chair"
    });
    this.scene.add(this.fight.group);
    this.life.npcFight = this.fight.npcHook;
    this.life.pFight = this.fight.playerHook;
    // (clubs) per-club signature spots + the last-song ritual (interiors/clubFx.ts)
    this.clubFx = new ClubFx({
      push: (c) => this.o.hooks.push(c),
      toast: (t, k) => this.o.hooks.toast(t, k),
      startAnim: (k, d) => this.startAnim(k, d),
      sfx: (k) => this.music.sfx(k),
      parent: o.parent,
    });
    this.bar = new BarGames(
      { push: (c) => this.o.hooks.push(c), life: this.life, scene: this.scene, layout: (s) => (s.interior ? this.layout(s.interior.id) : null) },
      o.parent,
    );
  }

  /** Connect multiplayer: remotes in the same interior are drawn inside. */
  connectNet(remotes: () => Iterable<RemoteLike>, remoteById: (id: number) => RemoteLike | undefined, selfId: () => number): void {
    this.remotes = remotes;
    this.remoteById = remoteById;
    this.selfId = selfId;
  }

  // ------------------------------------------------------------------ data
  private entry(id: string): Entry | null {
    let e = this.entries.get(id);
    if (e) return e;
    const f = this.o.world.features;
    let lay: InteriorLayout | null = null;
    let door: { x: number; z: number; yaw: number } | null = null;
    const v = f.venues.find((q) => q.id === id);
    if (v) {
      const b = f.buildings.find((q) => q.venueId === v.id);
      lay = makeLayout({ id, kind: v.kind, name: v.name, area: b ? polyArea(b.points) : 0, own: /your hotel/i.test(v.name) });
      door = { x: v.door[0], z: v.door[1], yaw: Math.atan2(-(v.door[0] - v.x), -(v.door[1] - v.z)) };
    } else {
      const x = this.extra.find((q) => q.id === id);
      if (x) {
        lay = makeLayout({ id, kind: x.kind, name: x.name, area: 0 });
        door = { x: x.door[0], z: x.door[1], yaw: x.yaw };
      }
    }
    if (!lay || !door) return null;
    for (const p of lay.points) if (p.spot) interactionSpots.add(p.spot);
    const col = makeCollider(lay);
    const iw: InteriorWorld = {
      name: lay.name,
      greeting: lay.greeting,
      door,
      spawn: lay.spawn,
      seats: lay.seats,
      collide: (pos, r) => col.collide(pos, r),
      floorAt: (x2, z2) => col.floorAt(x2, z2),
    };
    e = { lay, col, iw };
    this.entries.set(id, e);
    return e;
  }

  /** a remote player's name tag in the interior we are in, while they are drawn here */
  remoteTag(id: number): THREE.Sprite | null {
    return this.remotePoses.get(id)?.tag ?? null;
  }

  /** For the sim (SimWorld.interior). */
  interiorWorld(id: string): InteriorWorld | null {
    return this.entry(id)?.iw ?? null;
  }

  layout(id: string): InteriorLayout | null {
    return this.entry(id)?.lay ?? null;
  }

  /** Enterable door near (x,z): venues plus extra places (the mökki). */
  doorNear(x: number, z: number, max: number): { id: string; name: string; door?: [number, number] } | null {
    // (touch3) + door (world tags)
    const v = this.o.world.venueNear(x, z, max);
    let best: { id: string; name: string; door?: [number, number] } | null = v ? { id: v.id, name: v.name, door: [v.door[0], v.door[1]] } : null;
    let bd = v ? Math.hypot(v.door[0] - x, v.door[1] - z) : max;
    for (const d of this.extra) {
      const dd = Math.hypot(d.door[0] - x, d.door[1] - z);
      if (dd < bd) {
        bd = dd;
        best = { id: d.id, name: d.name, door: [d.door[0], d.door[1]] }; // (touch3)
      }
    }
    return best;
  }

  /** (meetroom) the conference wing door of your hotel: Kokoustila Poro (interiors/meetroom.ts) */
  private setupMeet(): void {
    const m = meetDoor(this.o.world);
    if (!m) return;
    this.extra.push({ id: MEET_ID, name: MEET_NAME, kind: "hotel", door: m.door, yaw: m.yaw });
    this.o.outdoor.add(meetMarker(this.o.world, m));
  }

  /** Pick a cabin near the village as your friend's mökki, with a lantern and a sign outside. */
  private setupMokki(): void {
    const f = this.o.world.features;
    const sp = f.spawns.find((s) => s.id === "village") ?? f.spawns[0];
    if (!sp) return;
    let best: (typeof f.buildings)[number] | null = null;
    let bd = Infinity;
    for (const b of f.buildings) {
      if (b.kind !== "cabin" && b.kind !== "house") continue;
      const c = centroid(b.points);
      const d = Math.hypot(c[0] - sp.x, c[1] - sp.z);
      if (d < 70 || d > 400) continue;
      const score = Math.abs(d - 140) + (b.kind === "cabin" ? 0 : 60);
      if (score < bd) {
        bd = score;
        best = b;
      }
    }
    if (!best) return;
    const c = centroid(best.points);
    // door: midpoint of the footprint edge facing the village, pushed outward
    let ex = c[0],
      ez = c[1],
      el = Infinity;
    const pts = best.points;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i],
        b = pts[(i + 1) % pts.length];
      const mx = (a[0] + b[0]) / 2,
        mz = (a[1] + b[1]) / 2;
      const d = Math.hypot(mx - sp.x, mz - sp.z);
      if (d < el && Math.hypot(b[0] - a[0], b[1] - a[1]) > 2) {
        el = d;
        ex = mx;
        ez = mz;
      }
    }
    const ox = ex - c[0],
      oz = ez - c[1];
    const ol = Math.hypot(ox, oz) || 1;
    const p = new THREE.Vector3();
    let dx = ex + (ox / ol) * 1.2,
      dz = ez + (oz / ol) * 1.2;
    for (let k = 1.2; k < 6; k += 0.4) {
      dx = ex + (ox / ol) * k;
      dz = ez + (oz / ol) * k;
      p.set(dx, 0, dz);
      if (!this.o.world.collide(p, 0.5)) break;
    }
    const yaw = Math.atan2(-(ox / ol), -(oz / ol));
    this.extra.push({ id: "mokki", name: "your friend's mökki (cabin party!)", kind: "cabin", door: [dx, dz], yaw });
    // outdoor marker: glowing lantern + sign (no lights: keeps the outdoor shaders unchanged)
    const g = new THREE.Group();
    const y = this.o.world.heightAt(dx, dz);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6), new THREE.MeshLambertMaterial({ color: "#2a2a2a" }));
    post.position.set(0, 0.8, 0);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.32, 0.25), new THREE.MeshBasicMaterial({ color: "#ffb860" }));
    lamp.position.set(0, 1.75, 0);
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 12, 8),
      new THREE.MeshBasicMaterial({ color: "#ff9a40", transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    halo.position.copy(lamp.position);
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 96;
    const cg = cv.getContext("2d")!;
    cg.fillStyle = "#3a2416";
    cg.fillRect(0, 0, 256, 96);
    cg.fillStyle = "#ffe0a0";
    cg.font = "bold 40px 'Trebuchet MS', sans-serif";
    cg.textAlign = "center";
    cg.fillText("BILEET! →", 128, 50);
    cg.font = "20px 'Trebuchet MS', sans-serif";
    cg.fillText("(party, shoes off)", 128, 80);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.42), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
    sign.position.set(0, 1.2, 0.06);
    g.add(post, lamp, halo, sign);
    g.position.set(dx + Math.cos(yaw) * 1.2, y, dz - Math.sin(yaw) * 1.2);
    g.rotation.y = yaw + Math.PI;
    g.name = "mokki-marker";
    this.o.outdoor.add(g);
  }

  // ------------------------------------------------------------------ enter / exit
  private fade(mid: () => void, holdMs = 80, onDone?: () => void): void {
    this.busy = true;
    this.fadeEl.style.opacity = "1";
    window.setTimeout(() => {
      mid();
      window.setTimeout(() => {
        this.fadeEl.style.opacity = "0";
        window.setTimeout(() => {
          this.busy = false;
          onDone?.();
        }, 180);
      }, holdMs);
    }, 180);
  }

  /** Fade out, then ask the sim to enter (the fade lifts once the sim has put us inside). */
  requestEnter(id: string): void {
    if (this.busy || this.pending) return;
    const e = this.entry(id);
    if (!e) return;
    this.busy = true;
    this.fadeEl.style.opacity = "1";
    audio.play("door", null, { gain: 0.8 });
    window.setTimeout(() => {
      const t0 = performance.now();
      this.ensureBuilt(id);
      if (performance.now() - t0 > 300) console.warn(`interior ${id} build took ${(performance.now() - t0).toFixed(0)} ms`);
      this.pending = { id, t: performance.now() };
      this.o.hooks.push({ type: "enter", venueId: id });
    }, 180);
  }

  private ensureBuilt(id: string): BuiltInterior | null {
    let b = this.built.get(id);
    if (b) return b;
    const e = this.entry(id);
    if (!e) return null;
    b = buildInterior(e.lay);
    b.root.visible = false;
    this.scene.add(b.root);
    this.built.set(id, b);
    // keep a small cache
    if (this.built.size > 6) {
      for (const [k, v] of this.built) {
        if (k === id || k === this.cur) continue;
        v.root.removeFromParent();
        v.dispose();
        this.built.delete(k);
        break;
      }
    }
    return b;
  }

  private activate(id: string, s: SimState, rig: CameraRig): void {
    const e = this.entry(id)!;
    const b = this.ensureBuilt(id)!;
    this.bubbles.clear();
    for (const [k, v] of this.built) v.root.visible = k === id;
    this.cur = id;
    this.roomGeneration++;
    this.scene.background = new THREE.Color(e.lay.background);
    this.fog.color.set(e.lay.background);
    this.fog.near = 500;
    this.fog.far = 1000;
    this.life.setLayout(e.lay);
    this.syncPlayers(s, e.lay); // (saunaseat)
    this.life.setHour(hourOfDay(s));
    this.fight.reset(e.lay, e.col); // (barfight)
    this.setupSteam(e.lay);
    const it = s.interior!;
    this.fp.x = it.x;
    this.fp.y = it.y;
    this.fp.z = it.z;
    this.fp.yaw = it.yaw;
    rig.yaw = it.yaw;
    rig.pitch = 0.22;
    rig.indoors = true;
    rig.snap();
    this.snapCam = true;
    this.anim.kind = "";
    this.jukeIdx = -1;
    audio.venueMusicGain = 1;
    this.bandMode = "";
    if (e.lay.music === "arena")
      this.o.hooks.toast(
        gigOn(hourOfDay(s))
          ? `LIVE TONIGHT: ${BAND_NAME}! The whole hall is jumping.`
          : `Live tonight 21–01: ${BAND_NAME}. Right now a sound engineer says "yksi, yksi" into a mic.`,
        "good",
      );
    if (e.lay.kind === "cabin") this.music.play("humppa", 0.9);
    else this.music.stop();
    void b;
  }

  private deactivate(rig: CameraRig, s: SimState): void {
    if (this.cur) {
      const b = this.built.get(this.cur);
      if (b) b.root.visible = false;
    }
    this.cur = null;
    this.roomGeneration++;
    this.bar.abort(); // (bargames)
    this.fight.reset(null, null); // (barfight)
    this.music.stop();
    audio.venueMusicGain = 1;
    this.bubbles.clear();
    this.dropRemotes(new Set());
    this.remoteBatch.begin();
    this.remoteBatch.end();
    rig.yaw = s.player.yaw;
    rig.indoors = false;
    rig.snap();
    this.o.hooks.exited?.();
  }

  exit(): void {
    if (this.busy || this.leaving) return;
    this.leaving = true;
    audio.play("door", null, { gain: 0.8 });
    this.fade(
      () => this.o.hooks.push({ type: "leave" }),
      120,
      () => (this.leaving = false),
    );
  }

  // ------------------------------------------------------------------ interaction
  // (interact) The E target indoors, kept stable. rawTarget() scores counters / seats / people by distance and by
  // how centred they are in your view; target() keeps the shown one while it's still in reach unless another is
  // clearly better (score < 65 %) for SWITCH_S in a row. People only take over from a counter / seat / door when
  // you look right at them (AIM_STEAL). interact() runs the target the prompt shows (no fresh pick).
  private focus: { key: string; room: string; t: ITarget; chal: string | null; since: number } | null = null;
  private shownAt = -1;
  private rawTarget(s: SimState): { t: ITarget; key: string; score: number } | null {
    const it = s.interior;
    const e = it ? this.entry(it.id) : null;
    if (!it || !e) return null;
    const fac = (x: number, z: number) => 1 + 0.6 * (1 - aimAt(it.x, it.z, it.yaw, x, z)); // (interact) prefer what you look at
    let best: { kind: "point"; p: Point } | { kind: "seat"; i: number; budge?: boolean } | null = null;
    let bs = Infinity;
    for (const p of e.lay.points) {
      const d = Math.hypot(p.x - it.x, p.z - it.z);
      // a counter or machine from its customer side, within reach; anything else within its circle
      if (!pointReach(p, it.x, it.z)) continue;
      if (it.seat >= 0 && p.kind === "exit") continue;
      if (p.kind === "bed" && this.inBed(it, e)) continue; // (sweepfix) lying in bed: E stands you up (not "sleep" again)
      const sc = (d / p.r) * fac(p.x, p.z);
      if (sc < bs) {
        bs = sc;
        best = { kind: "point", p };
      }
    }
    const key = (b: typeof best) => (b === null ? "" : b.kind === "seat" ? `s${b.i}` : `p${e.lay.points.indexOf(b.p)}`);
    if (it.seat >= 0) return best ? { t: best, key: key(best), score: bs } : { t: { kind: "stand" }, key: "stand", score: 0 };
    const order = best !== null && (best.p.kind === "bar" || best.p.kind === "counter"); // (venues) ordering beats a nearby stool…
    let bud = -1,
      budS = Infinity,
      freeNear = false; // (saunaseat) the nearest occupied seat, any free seat within 3 m
    e.lay.seats.forEach((st, i) => {
      const d = Math.hypot(st.x - it.x, st.z - it.z);
      const r = st.type === "bed" ? 0 : st.y > 0.8 ? 1.7 : 1.1;
      if (this.life.seatsTaken.has(i)) {
        if (st.type !== "bed" && d <= r && this.life.canMakeRoom(i)) {
          const sc = (d / r) * 0.5 * fac(st.x, st.z);
          if (sc < budS) (budS = sc), (bud = i);
        }
        return;
      }
      if (st.type !== "bed" && d < 3) freeNear = true;
      if (order && d > 0.45) return; // …unless you're standing right at the stool
      if (d > r) return;
      const sc = (d / r) * 0.5 * fac(st.x, st.z); // seats win when you're right next to them
      if (sc < bs) {
        bs = sc;
        best = { kind: "seat", i };
      }
    });
    // (saunaseat) every seat round here is taken: ask the nearest sitter to shuffle along (beats talking to them)
    if (bud >= 0 && !freeNear && !order && budS < bs) {
      bs = budS;
      best = { kind: "seat", i: bud, budge: true };
    }
    if (best && (bs < 0.6 || (best.kind === "point" && best.p.kind === "mosh"))) return { t: best, key: key(best), score: bs }; // the gig crowd must not hide the mosh pit
    const n = this.life.nearest(it.x, it.z, it.yaw);
    if (n && (!best || bs > 0.45)) {
      const aim = aimAt(it.x, it.z, it.yaw, n.x, n.z);
      return {
        t: { kind: "npc", label: n.label, say: n.line, x: n.x, z: n.z, aim },
        key: `n${n.x.toFixed(2)},${n.z.toFixed(2)}`,
        score: 0.45 + 0.5 * (1 - aim),
      };
    }
    return best ? { t: best, key: key(best), score: bs } : null;
  }

  /** (sweepfix) seated on a bed (hotel room / mökki): its bed point must not hide "stand up" */
  private inBed(it: { seat: number }, e: Entry): boolean {
    return it.seat >= 0 && e.lay.seats[it.seat]?.type === "bed";
  }

  /** (interact) is the shown target still in reach? Its current score (lower = better), or null. */
  private rescore(s: SimState, t: ITarget): number | null {
    const it = s.interior!;
    const e = this.entry(it.id);
    if (!e) return null;
    const fac = (x: number, z: number) => 1 + 0.6 * (1 - aimAt(it.x, it.z, it.yaw, x, z));
    if (t.kind === "stand") return it.seat >= 0 ? 0 : null;
    if (t.kind === "point") {
      const d = Math.hypot(t.p.x - it.x, t.p.z - it.z);
      // the shown counter keeps a little slack at its zone's edge
      if (!pointReach(t.p, it.x, it.z, SPOT_SLACK) || (it.seat >= 0 && t.p.kind === "exit") || (t.p.kind === "bed" && this.inBed(it, e))) return null;
      return (d / t.p.r) * fac(t.p.x, t.p.z);
    }
    if (it.seat >= 0) return null; // seated: only points / stand up
    if (t.kind === "seat") {
      const st = e.lay.seats[t.i];
      if (!st || (this.life.seatsTaken.has(t.i) && !(t.budge && this.life.canMakeRoom(t.i)))) return null; // (saunaseat) budge
      const d = Math.hypot(st.x - it.x, st.z - it.z);
      const r = st.type === "bed" ? 0 : st.y > 0.8 ? 1.7 : 1.1;
      return d > r ? null : (d / r) * 0.5 * fac(st.x, st.z);
    }
    if (!this.life.activeSpots.some((q) => q.x === t.x && q.z === t.z)) return null;
    const d = Math.hypot(t.x - it.x, t.z - it.z);
    const aim = aimAt(it.x, it.z, it.yaw, t.x, t.z);
    if (d > 2 || (d > 0.8 && aim < 0.15)) return null;
    t.aim = aim;
    return 0.45 + 0.5 * (1 - aim);
  }

  private target(s: SimState, now = performance.now() / 1000): ITarget | null {
    const it = s.interior;
    if (!it) return null;
    const raw = this.rawTarget(s);
    const f = this.focus;
    this.shownAt = now;
    if (f && f.room === it.id) {
      const cur = raw && raw.key === f.key ? raw.score : this.rescore(s, f.t);
      if (cur !== null) {
        if (!raw || raw.key === f.key) {
          if (raw) f.t = raw.t;
          f.chal = null;
          return f.t;
        }
        // a person only takes over from a counter / seat / door when you look right at them
        const steal = raw.t.kind !== "npc" || f.t.kind === "npc" || raw.t.aim >= AIM_STEAL;
        const better = steal && (raw.score < 0.65 * cur || f.t.kind === "stand");
        if (!better) f.chal = null;
        else if (f.chal !== raw.key) {
          f.chal = raw.key;
          f.since = now;
        }
        if (!better || now - f.since < SWITCH_S) return f.t;
      }
    }
    this.focus = raw ? { key: raw.key, room: it.id, t: raw.t, chal: null, since: now } : null;
    return raw ? raw.t : null;
  }

  prompt(s: SimState): string {
    if (this.busy || !s.interior) return "";
    const t = this.target(s);
    const seated = s.interior.seat >= 0;
    const tail = seated ? " · <b>WASD</b>: stand up" : "";
    if (!t) return seated ? "<b>WASD</b>: stand up" : "";
    if (t.kind === "stand") return "<b>E</b>/<b>WASD</b>: Stand up";
    if (t.kind === "npc") return `<b>E</b>: Talk to the ${esc(t.label)}`;
    if (t.kind === "seat") {
      const st = this.entry(s.interior.id)!.lay.seats[t.i];
      if (this.life.seatsTaken.has(t.i)) return `<b>E</b>: Ask them to shuffle along`; // (saunaseat)
      return `<b>E</b>: ${st.type === "stool" ? "Sit on the stool" : st.type === "bench" ? "Sit on the bench" : st.type === "sofa" ? "Sink into the sofa" : "Sit down"}`;
    }
    let label = t.p.label;
    if (t.p.kind === "bed" && s.clockShared) label = "Power nap (online: the world never sleeps)"; // (clock)
    if (t.p.kind === "jukebox") label += ` (now: ${esc(this.music.currentName || "house playlist")})`;
    if (t.p.kind === "coat" && this.coatHook) label = this.coatHook.label(s); // (coat)
    if (this.meetHook) label = this.meetHook.label(t.p, s) ?? label; // (meetroom)
    return `<b>E</b>: ${esc(label)}${tail}`;
  }

  /**
   * (touch3) touch world tags indoors: the counters / seats / doors in reach right now (room coords, y = floor), the one
   * the prompt shows marked `top`. touchPick(key) makes one of them the E target (then E runs it).
   */
  touchTargets(s: SimState, n = 3): { key: string; label: string; x: number; y: number; z: number; top: boolean }[] {
    const it = s.interior;
    const e = it ? this.entry(it.id) : null;
    if (!it || !e || this.busy) return [];
    const out: { key: string; label: string; x: number; y: number; z: number; top: boolean; d: number }[] = [];
    const fk = this.focus && this.focus.room === it.id ? this.focus.key : "";
    const y = this.lastLocal.y;
    e.lay.points.forEach((p, i) => {
      const d = Math.hypot(p.x - it.x, p.z - it.z);
      if (!pointReach(p, it.x, it.z) || (it.seat >= 0 && p.kind === "exit")) return;
      out.push({ key: `p${i}`, label: p.kind === "exit" ? "Leave" : p.label, x: p.x, y, z: p.z, top: fk === `p${i}`, d });
    });
    if (it.seat < 0)
      e.lay.seats.forEach((st, i) => {
        const taken = this.life.seatsTaken.has(i); // (saunaseat) a full bench: the "shuffle along" target shows as a tag too
        if ((taken && fk !== `s${i}`) || st.type === "bed") return;
        const d = Math.hypot(st.x - it.x, st.z - it.z);
        if (d > (st.y > 0.8 ? 1.7 : 1.1)) return;
        out.push({
          key: `s${i}`,
          label: taken ? "Make room" : st.type === "stool" ? "Stool" : st.type === "sofa" ? "Sofa" : "Sit",
          x: st.x,
          y,
          z: st.z,
          top: fk === `s${i}`,
          d,
        });
      });
    out.sort((a, b) => Number(b.top) - Number(a.top) || a.d - b.d);
    return out.slice(0, n).map(({ d: _d, ...r }) => r);
  }

  /** (touch3) make a touchTargets() entry the E target (true = it is). */
  touchPick(s: SimState, key: string): boolean {
    const it = s.interior;
    const e = it ? this.entry(it.id) : null;
    if (!it || !e) return false;
    const m = /^([ps])(\d+)$/.exec(key);
    if (!m) return false;
    const i = +m[2];
    const t: ITarget | null =
      m[1] === "p"
        ? e.lay.points[i]
          ? { kind: "point", p: e.lay.points[i] }
          : null
        : e.lay.seats[i]
          ? { kind: "seat", i, budge: this.life.seatsTaken.has(i) }
          : null; // (saunaseat) budge
    if (!t || this.rescore(s, t) === null) return false;
    this.focus = { key, room: it.id, t, chal: null, since: performance.now() / 1000 };
    this.shownAt = performance.now() / 1000;
    return true;
  }

  /** (venues) a random staff line for a menu */
  private pickLine(lines: string[]): string {
    return lines[Math.floor(this.rnd.next() * lines.length) % lines.length];
  }

  private itemsMenu(ids: ItemId[]): MenuEntry[] {
    return ids.map((id) => ({ kind: "item" as const, id, label: ITEMS[id].name, price: ITEMS[id].price }));
  }

  /** E pressed while inside. */
  interact(s: SimState): void {
    if (this.busy || !s.interior) return;
    const e = this.entry(s.interior.id)!;
    const lay = e.lay;
    // (interact) act on what the prompt shows: the stable target from this frame (prompt() runs every frame)
    const now = performance.now() / 1000;
    const t =
      this.focus && this.focus.room === s.interior.id && now - this.shownAt < 0.3 && this.rescore(s, this.focus.t) !== null
        ? this.focus.t
        : this.target(s, now);
    const H = this.o.hooks;
    if (!t) return;
    if (t.kind === "stand") return H.push({ type: "sit", seat: -1 });
    // (interact) line picked on E; (subtitles) shown as a subtitle with the speaker's label, not a toast
    if (t.kind === "npc")
      return this.bubbles.say(
        t.say(() => this.rnd.next()),
        new THREE.Vector3(t.x, this.lastLocal.y + 1.9, t.z),
        { who: cap(t.label), worldBubble: true, speaker: t },
      );
    if (t.kind === "seat") {
      this.anim.kind = "";
      if (this.life.seatsTaken.has(t.i)) return this.makeRoom(s, t.i); // (saunaseat)
      return H.push({ type: "sit", seat: t.i });
    }
    const p = t.p;
    const kind = lay.kind;
    const say = (k: Point["kind"]) => {
      const lines = POINT_LINES[k] ?? ["..."];
      H.toast(lines[Math.floor(this.rnd.next() * lines.length)], "info");
    };
    if (this.meetHook?.use(p, s)) return; // (meetroom) stand-up screen, whiteboard, flip chart, phone, pulla
    if (TUIKKU_ENABLED && (p.kind === "bar" || p.kind === "counter") && isTuikku(lay.name)) {
      // its own food line and bar menus
      const m = tuikkuMenu(p.kind, (n) => Math.floor(this.rnd.next() * n) % n);
      return H.openCounter(lay.name, m.sub, m.items, m.line);
    }
    switch (p.kind) {
      case "exit":
        return this.exit();
      case "bar": {
        // (venues) the menu and the bartender's line follow the establishment style (sim/venueStyle.ts)
        const st = lay.style ?? (kind === "club" ? "club" : "apres");
        const copy = lay.concept ? CLUB_COPY[lay.concept] : STYLE_COPY[st]; // (clubs) each club's own bar
        const sub = kind === "hotel" ? "lobby bar" : "at the bar"; // "at the bar" = shot ski / odd jobs / "a local who knows a guy"
        return H.openCounter(
          lay.name,
          sub,
          styleMenu(lay.concept ? "club:" + lay.concept : st, hourOfDay(s)).filter((m) => m.kind === "item" || PARTY_ACTS.has(m.id)),
          this.pickLine(copy.line),
        );
      }
      case "counter": {
        if (kind === "hotel")
          return H.openCounter(
            lay.name,
            "reception · ski storage",
            [...this.itemsMenu(["coffee", "water", "glogi"]), ...skiHireMenu(s, { xc: true })],
            '"Welcome! Breakfast is 7–10, the sauna is on floor -1. Skis? The ski storage behind me rents them too."',
          ); // (skis) hotel ski storage
        if (kind === "rental")
          return H.openCounter(
            lay.name,
            "rental counter",
            [...skiHireMenu(s).filter((m) => m.kind === "action"), ...venueMenu("rental")],
            '"Boot size?" the teenager asks, without looking up from a phone.',
          ); // (skis) + re-issue of lost rental skis
        if (kind === "shop")
          return H.openCounter(lay.name, "checkout", styleMenu("shop"), '"Bag? Points card? Salmiakki?" the cashier recites, in one breath.'); // (venues)
        // (venues) restaurant / café / fast food / kiosk menus by style
        const st = lay.style ?? (kind === "cafe" ? "cafe" : "lappish");
        const copy = STYLE_COPY[st];
        return H.openCounter(
          lay.name,
          copy.sub,
          styleMenu(st, hourOfDay(s)).filter((m) => m.kind === "item"),
          this.pickLine(copy.line),
        );
      }
      case "fridge":
        // (venues) the sauna cooler has sausages too; fast-food / kiosk fridges sell soft drinks first
        if (kind === "sauna")
          return H.openCounter(lay.name, "beer cooler (honesty box)", styleMenu("sauna"), 'A sign: "SAUNAOLUT & MAKKARA. Pay in the box. Finland trusts you."');
        if (lay.style === "fastfood" || lay.style === "kiosk")
          return H.openCounter(
            lay.name,
            "drinks fridge",
            this.itemsMenu(["patteri", "water", "beer", "lonkero", "cider"]),
            'The fridge hums. A sticker says: "NO ALCOHOL AFTER 21 — (except, apparently, here)".',
          );
        return H.openCounter(lay.name, "fridges", this.itemsMenu(["beer", "lonkero", "water"]), "The fridge hums the song of its people.");
      case "minibar":
        return H.openCounter(
          lay.name,
          "minibar (hotel prices, sorry)",
          this.itemsMenu(["beer", "lonkero", "jager", "water"]),
          "A tiny fridge. A tiny price list. Enormous prices.",
        );
      case "party":
        return H.openCounter(
          lay.name,
          "party table (chip in for the beer fund)",
          this.itemsMenu(["beer", "lonkero", "kossu", "pontikka", "glogi", "water"]),
          'Teemu: "Help yourself! The beer fund accepts cash, cards and future favours."',
        );
      case "dance":
        this.startAnim("dance", 7);
        return H.push({ type: "act", action: "dance" });
      case "stage":
        this.startAnim("sing", 7);
        audio.play("cheer", null, { gain: 0.6 });
        return H.push({ type: "act", action: "karaoke" });
      case "bed": {
        const bi = lay.seats.findIndex((q) => q.type === "bed");
        if (bi >= 0) H.push({ type: "sit", seat: bi });
        this.startAnim("sleep", 2.5);
        audio.play("snore", null, { gain: 0.7 });
        this.busy = true;
        this.fadeEl.style.transition = "opacity .6s ease";
        this.fadeEl.style.opacity = "1";
        window.setTimeout(() => {
          H.push({ type: "act", action: "sleep" });
          window.setTimeout(() => {
            this.fadeEl.style.opacity = "0";
            window.setTimeout(() => {
              this.fadeEl.style.transition = "opacity .17s ease";
              this.busy = false;
            }, 650);
          }, 900);
        }, 700);
        return;
      }
      case "kiuas":
        if (kind === "cabin") return H.toast('Teemu: "Sauna\'s almost warm! Ten more minutes." He has said this for two hours.', "info");
        this.startAnim("loyly", 1.5);
        this.steamT = 5;
        audio.play("hiss", null, { gain: 0.9 });
        return H.push({ type: "act", action: "sauna" });
      case "avanto":
        this.startAnim("plunge", 3.5);
        window.setTimeout(() => audio.play("splash", null, { gain: 1 }), 800); // as the body hits the water (life.ts plunge)
        return H.push({ type: "act", action: "avanto" });
      case "jukebox": {
        this.jukeIdx = (this.jukeIdx + 1) % JUKEBOX.length;
        const id = JUKEBOX[this.jukeIdx];
        audio.venueMusicGain = 0;
        this.music.play(id, kind === "cabin" ? 0.9 : 0.8);
        this.music.sfx("scratch");
        // (barfix) skipping songs over and over: a line from the bartender, nothing more
        const nowMs = performance.now();
        this.jukeN = nowMs - this.jukeT < 20000 ? this.jukeN + 1 : 1;
        this.jukeT = nowMs;
        if (kind !== "cabin" && this.jukeN >= 4 && this.jukeN % 4 === 0)
          return H.toast(`Now playing “${STYLES[id].name}”. ${JUKE_QUIP[(this.jukeN / 4 - 1) % JUKE_QUIP.length]}`, "info");
        return H.toast(`${kind === "cabin" ? "Stereo" : "Jukebox"} (€0, the coin slot is broken): now playing “${STYLES[id].name}”.`, "good");
      }
      case "toilet":
        H.push({ type: "pee", indoors: true, busy: kind === "bar" || kind === "club" }); // (pee) empties the bladder (src/sim/pee.ts; busy: a late-night queue); the jokes stay
        if (kind === "club") {
          this.music.sfx("knock");
          return say("toilet");
        }
        this.music.sfx("flush");
        return say("toilet");
      case "lift":
        if (!p.to) return;
        audio.play("beep", null, { gain: 0.6 });
        return this.fade(() => {
          H.push({ type: "interiorWarp", x: p.to!.x, z: p.to!.z, yaw: p.to!.yaw });
          this.snapCam = true;
        }, 350);
      case "bell":
        this.music.sfx("bell");
        return say("bell");
      case "band": {
        // the arena's live band (band.ts / sim/party.ts)
        if (!gigOn(hourOfDay(s))) return H.toast("The stage is empty. A roadie tapes down a setlist: live music 21–01.", "info");
        H.push({ type: "act", action: "request" });
        return H.toast(`Up next: "${bandNow().next.name}". Excellent choice. (They had no choice.)`, "info");
      }
      case "mosh": {
        if (!gigOn(hourOfDay(s))) {
          this.startAnim("dance", 7);
          return H.push({ type: "act", action: "dance" });
        }
        if (s.stats.intox >= 50) {
          this.startAnim("surf", 4);
          audio.play("cheer", null, { gain: 0.9 });
          return H.push({ type: "act", action: "surf" });
        }
        this.startAnim("dance", 7);
        return H.push({ type: "act", action: "mosh" });
      }
      case "dj": {
        if (lay.concept)
          H.toast(this.pickLine(CLUB_DJ[lay.concept]), "info"); // (clubs)
        else say("dj");
        const pair = lay.concept ? CLUB_DJ_STYLES[lay.concept] : ["eurodance", "techno"]; // (clubs) the club's own genres
        const id = this.music.currentId === pair[0] ? pair[1] : pair[0];
        audio.venueMusicGain = 0;
        this.music.play(id, 0.9);
        return;
      }
      case "salmiakki":
        audio.play("gulp", null, { gain: 0.6 });
        return say("salmiakki");
      case "slots": // (sweepfix) €1 a spin, charged by the sim (sim/party.ts "slots")
        return H.push({ type: "act", action: "slots" });
      case "coat": // (coat) the narikka hands in / gives back your jacket (src/player/coatCheck.ts)
        if (this.coatHook) return this.coatHook.use(s);
        return say("coat");
      default:
        if (this.clubFx.interact(p, lay, s)) return; // (clubs) dance-off, photo booth, round bell, ice luge, bass bin, bottle service
        return say(p.kind);
    }
  }

  /** Live band at the arena: music per song, banter between songs, crowd jumping (band.ts). */
  private bandFrame(dt: number, s: SimState, e: Entry): void {
    if (e.lay.music !== "arena") {
      this.life.bandPlaying = false;
      return;
    }
    const gig = gigOn(hourOfDay(s));
    const b = bandNow();
    this.life.bandPlaying = gig && b.playing;
    if (!gig) {
      if (this.bandMode !== "off") {
        if (this.bandMode) this.music.stop();
        this.bandMode = "off";
        audio.venueMusicGain = 1;
      }
      return;
    }
    audio.venueMusicGain = 0; // the band replaces the house music
    if (b.playing) {
      const m = "song:" + b.idx;
      if (this.bandMode !== m) {
        const fresh = this.bandMode === "break";
        this.bandMode = m;
        this.music.play(b.song.style, 1.25);
        if (fresh) this.bandSay(`"This one is called '${b.song.name}'! YKSI, KAKSI, KOLME, NELJÄ!"`);
        this.o.hooks.toast(`♪ Now playing: "${b.song.name}" by ${BAND_NAME}`, "info");
      }
      return;
    }
    if (this.bandMode !== "break") {
      if (this.bandMode.startsWith("song:")) audio.play("cheer", null, { gain: 0.9 });
      this.music.stop();
      this.bandMode = "break";
      this.bandTalkT = 1.5;
    }
    this.bandTalkT -= dt;
    if (this.bandTalkT <= 0) {
      this.bandTalkT = 7;
      this.bandSay(BANTER[Math.floor(this.rnd.next() * BANTER.length)]);
    }
  }

  private bandSay(text: string): void {
    const sp = this.cur ? this.entry(this.cur)?.lay.spots.find((q) => q.role === "band singer") : undefined;
    if (!sp) return;
    const pos = new THREE.Vector3(sp.x, (sp.y ?? 0) + 2.3, sp.z);
    this.bubbles.say(text, pos, { who: "Pertti (singer)", seconds: 5, worldBubble: true, speaker: "singer" });
  }

  /** A menu entry was picked (drink animation). */
  onPick(e: MenuEntry): void {
    if (this.cur && (e.id === "kippis" || e.id === "metri")) {
      audio.play("kippis", null, { gain: 0.9 });
      audio.play("cheer", null, { delay: 0.5, gain: 0.8 });
    }
    if (!this.cur || e.kind !== "item") return;
    const def = ITEMS[e.id as ItemId];
    // shots are downed at the counter (a glass in the hand a while after); take-away drinks go into your hand
    // (sim/carry.ts). Drinking and eating themselves are hand actions (src/hands), played from the sim's hints.
    if (def && (def.intox ?? 0) > 0 && !SIPS[e.id as ItemId]) this.hasCup = 40;
  }

  private startAnim(kind: string, dur: number): void {
    this.anim.kind = kind;
    this.anim.t = 0;
    this.anim.dur = dur;
  }

  /** Emote layer on the local player's indoor pose (src/player/wheels.ts). */
  set playerOverlay(fn: ((p: Pose) => void) | null) {
    this.life.pOverlay = fn;
  }

  /** Hand actions on the local player's indoor figure (src/hands), standing, walking or seated. */
  set playerHand(fn: ((p: Pose, yaw: number, turn: boolean) => void) | null) {
    this.life.pHand = fn;
  }

  /** The local player's indoor animation that owns the whole body ("" = none: dancing, singing, sleeping, …). */
  get playerAnim(): string {
    return this.anim.kind;
  }

  /** Held-weapon arm pose on the local player's indoor figure when standing / walking (src/player/crime.ts). */
  set playerHold(fn: ((p: Pose) => void) | null) {
    this.life.pHold = fn;
  }

  /** Bits for the multiplayer wire (what the local player is doing in here). */
  wireFlags(): number {
    let f = 0;
    const k = this.anim.kind;
    if (k === "dance") f |= NF.dance;
    else if (k === "sing") f |= NF.sing;
    else if (k === "sleep") f |= NF.sleep;
    else if (k === "plunge") f |= NF.plunge;
    if (this.hasCup > 0) f |= NF.cup;
    return f;
  }

  /** Chat bubble while inside (returns true if handled, i.e. the local player is inside). */
  chatBubble(id: number, nick: string, text: string, self: boolean): boolean {
    if (!this.cur) return false;
    const room = this.cur;
    const roomGeneration = this.roomGeneration;
    if (self) {
      const pos = new THREE.Vector3();
      pos.copy(this.lastLocalHead);
      this.bubbles.say(text, pos, {
        who: nick,
        seconds: 5,
        worldBubble: true,
        speaker: id,
        follow: () => (this.cur === room && this.roomGeneration === roomGeneration ? pos.copy(this.lastLocalHead) : null),
      });
      return true;
    }
    for (const r of this.remotes()) {
      if (r.id !== id || !r.cur || r.cur.interior !== this.cur) continue;
      const figure = this.remotePoses.get(id);
      if (!figure) {
        this.pendingRemoteChat.push({ id, remote: r, nick, text, room, generation: roomGeneration });
        if (this.pendingRemoteChat.length > 8) this.pendingRemoteChat.shift();
        continue;
      }
      const pos = figure.tag.position.clone();
      this.bubbles.say(text, pos, {
        who: nick,
        seconds: 5,
        worldBubble: true,
        speaker: id,
        follow: () => {
          if (this.roomGeneration !== roomGeneration || this.cur !== room || this.remoteById(id) !== r || !r.cur || r.cur.interior !== room) return null;
          const currentFigure = this.remotePoses.get(id);
          if (currentFigure !== figure) return null;
          return pos.copy(currentFigure.tag.position);
        },
      });
    }
    return true;
  }

  // ------------------------------------------------------------------ per frame
  /**
   * Call every frame (after the outdoor camera / net update). Returns true when an interior is active
   * and should be rendered instead of the outdoor scene (camera already placed).
   */
  frame(dt: number, s: SimState, rig: CameraRig, clock: number, camera: THREE.PerspectiveCamera): boolean {
    const it = s.interior ?? null;
    // pending enter: lift the fade once the sim has put us inside (or the bouncer said no)
    if (this.pending) {
      if (it && it.id === this.pending.id) {
        this.activate(it.id, s, rig);
        this.pending = null;
        window.setTimeout(() => {
          this.fadeEl.style.opacity = "0";
          window.setTimeout(() => (this.busy = false), 180);
        }, 60);
      } else if (performance.now() - this.pending.t > 450) {
        this.pending = null;
        this.fadeEl.style.opacity = "0";
        window.setTimeout(() => (this.busy = false), 180);
      }
    }
    if (it && this.cur !== it.id && !this.pending) {
      // loaded a save while inside, or warped by something else
      if (this.entry(it.id)) this.activate(it.id, s, rig);
    }
    if (!it && this.cur) this.deactivate(rig, s);
    if (!it || !this.cur) return false;
    const e = this.entry(this.cur)!;
    const b = this.built.get(this.cur)!;
    this.o.outdoorBubbles?.clear();

    this.t += dt;
    const t = this.t;
    if (this.anim.kind) {
      this.anim.t += dt;
      if (this.anim.t > this.anim.dur) this.anim.kind = "";
    }
    if (this.hasCup > 0) this.hasCup -= dt;
    this.hourT -= dt;
    if (this.hourT <= 0) {
      this.hourT = 2;
      this.syncPlayers(s, e.lay); // (saunaseat)
      this.life.setHour(hourOfDay(s));
    }
    this.bandFrame(dt, s, e);

    // render position: smoothed toward the sim (snap on warps)
    const fp = this.fp;
    const far = Math.abs(it.x - fp.x) + Math.abs(it.z - fp.z) > 3;
    const k = far ? 1 : 1 - Math.exp(-28 * dt);
    fp.x += (it.x - fp.x) * k;
    fp.y += (it.y - fp.y) * k;
    fp.z += (it.z - fp.z) * k;
    let dy = it.yaw - fp.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    fp.yaw += dy * (far ? 1 : 1 - Math.exp(-16 * dt));
    if (far) this.snapCam = true;

    // walked out through the street door?
    if (!this.busy && !this.leaving && it.seat < 0 && !s.brawl?.eject)
      for (const z of e.col.exitZones) if (it.x >= z.x0 && it.x <= z.x1 && it.z >= z.z0 && it.z <= z.z1) this.exit();

    // (clubs) beat: the music you actually hear (the venue playlist or the jukebox / DJ override, audio.musicBeat /
    // musicBar); a 126 bpm clock only while no music plays (audio not started / muted / the sauna)
    const mBar = audio.musicBar();
    this.musicIdle = mBar !== this.musicBar0 ? 0 : this.musicIdle + dt;
    this.musicBar0 = mBar;
    const live = this.musicIdle < 0.5 && this.music.currentId !== "sauna";
    const beat = live ? audio.musicBeat() : Math.max(0, 1 - (((clock * 126) / 60) % 1) * 5);
    const bar = live && Number.isFinite(mBar) && mBar >= 0 ? mBar : (clock * 126) / 240; // (clubs) never negative / NaN (count-ins)
    for (const a of b.anims) a({ t, dt, beat, bar });
    if (e.lay.concept) this.clubFx.frame(dt, e.lay, b, hourOfDay(s), Math.floor(s.time / 1440)); // (clubs) last song + house lights
    const house = e.lay.concept ? 1 - this.clubFx.house * 0.7 : 1; // (clubs) the show dims when the house lights come up
    for (const L of b.lights) {
      if (L.fx === "flicker") L.light.intensity = L.base * (0.8 + 0.12 * Math.sin(t * 13 + L.phase) + 0.08 * Math.sin(t * 31 + L.phase * 2));
      else if (L.fx === "disco") {
        L.light.color.setHSL((t * 0.15 + L.phase) % 1, 1, 0.55);
        L.light.intensity = L.base * (0.5 + 0.7 * beat);
        L.light.position.x += Math.sin(t * 0.9 + L.phase) * dt * 1.5;
      } else if (L.fx === "pulse") L.light.intensity = L.base * (0.3 + 0.9 * beat);
      else if (L.fx === "strobe")
        L.light.intensity = L.base * (0.03 + strobeLevel(bar, beat)) * house; // (clubs) techno strobe
      else if (L.fx === "sweep") {
        // (clubs) a moving head: fixed colour, swept round its home position, punching on the kick
        const o = (L.light.userData.home ??= L.light.position.clone()) as THREE.Vector3;
        L.light.position.set(o.x + Math.sin(t * 0.7 + L.phase) * 3, o.y, o.z + Math.cos(t * 0.53 + L.phase) * 2.2);
        L.light.intensity = L.base * (0.35 + 0.8 * beat) * house;
      }
      if (house < 1 && (L.fx === "disco" || L.fx === "pulse")) L.light.intensity *= house; // (clubs)
    }
    this.swingDoors(dt, b, e.lay); // (saunaseat)
    const sr = e.lay.rooms.find((r) => r.name === "Sauna");
    this.updateSteam(dt, !!sr && fp.x >= sr.x0 && fp.x <= sr.x1 && fp.z >= sr.z0 && fp.z <= sr.z1);

    // NPCs + player + remote players
    try {
      this.fight.update(dt, s, this.life.activeSpots); // (barfight) before the NPCs are posed
    } catch (err) {
      // (barfix) a bar-fight bug must not stop the frame (the screen froze: nothing after this point drew)
      if (!this.fightErr) console.error("[barfight]", err);
      this.fightErr = true;
    }
    this.life.update(t, beat);
    const seat = it.seat >= 0 ? e.lay.seats[it.seat] : null;
    const p = s.player;
    const pl = this.o.playerLook?.();
    if (pl) this.life.pLook = pl;
    // (sauna) undressed in the public sauna (changing room, löyly, avanto); clothes back on outside
    const bare = e.lay.kind === "sauna";
    this.life.pBare = bare;
    const hole = bare ? e.lay.props.find((q) => q.t === "iceHole") : undefined;
    this.life.pPlungeAt = hole ? { x: hole.x, z: hole.z } : null;
    this.life.updatePlayer(
      fp.x,
      fp.y,
      fp.z,
      fp.yaw,
      p.speed,
      p.walkPhase,
      seat ? seat.y : null,
      seat ? seat.type : null,
      s.stats.intox,
      clock,
      beat,
      this.anim.kind,
      this.anim.t,
      this.hasCup > 0 || !!s.carry?.hand,
    );
    this.lastLocal.x = fp.x;
    this.lastLocal.y = seat ? fp.y - seat.y : fp.y;
    this.lastLocal.z = fp.z;
    this.lastLocalHead.copy(this.life.pHead);
    this.updateRemotes(dt, clock, beat, e.lay);
    this.flushRemoteChat();
    if (this.afterDraw) {
      // hand-held props: local figure + remotes in this room
      const f = this.figs;
      f.length = 0;
      const d = this.life.pDrawn;
      f.push({ id: -1, x: d.x, y: d.y, z: d.z, yaw: d.yaw, pose: this.life.playerPose, look: bare ? bareLook(this.life.pLook) : this.life.pLook, flags: 0 });
      for (const [id, rp] of this.remotePoses) f.push({ id, x: rp.x, y: rp.y, z: rp.z, yaw: rp.yaw, pose: rp.pose, look: rp.look, flags: rp.flags });
      this.afterDraw(f);
    }

    // camera: orbit using the rig's yaw / pitch / zoom, kept inside walls and under the ceiling
    if (!seat) rig.follow(fp.yaw, fp.x, fp.z, dt);
    this.placeCamera(dt, rig, camera, e, seat ? (seat.type === "bed" ? fp.y + 0.6 : fp.y + 0.85) : fp.y + 1.5, s.stats.intox, clock);
    this.bar.frame(dt, s, camera, rig); // (bargames) darts aim view overrides the camera
    this.life.see(camera, e.col); // (crowd) this frame's view: hour changes move people in / out of the room out of it (life.ts churn)
    this.bubbles.update(dt, camera, innerWidth, innerHeight);
    return true;
  }

  private flushRemoteChat(): void {
    for (let i = 0; i < this.pendingRemoteChat.length; i++) {
      const pending = this.pendingRemoteChat[i];
      const figure = this.remotePoses.get(pending.id);
      if (
        this.cur !== pending.room ||
        this.roomGeneration !== pending.generation ||
        this.remoteById(pending.id) !== pending.remote ||
        !pending.remote.cur ||
        pending.remote.cur.interior !== pending.room
      ) {
        this.pendingRemoteChat.splice(i, 1);
        i--;
        continue;
      }
      if (!figure) continue;
      this.pendingRemoteChat.splice(i, 1);
      i--;
      const pos = figure.tag.position.clone();
      this.bubbles.say(pending.text, pos, {
        who: pending.nick,
        seconds: 5,
        worldBubble: true,
        speaker: pending.id,
        follow: () => (this.remotePoses.get(pending.id) === figure && this.roomGeneration === pending.generation ? pos.copy(figure.tag.position) : null),
      });
    }
  }

  private placeCamera(dt: number, rig: CameraRig, camera: THREE.PerspectiveCamera, e: Entry, eyeY: number, intox: number, time: number): void {
    const fp = this.fp;
    const tgt = this.camTgt.set(fp.x, eyeY, fp.z);
    const pitch = Math.max(-0.2, Math.min(0.95, rig.pitch));
    let dist = Math.max(1.6, Math.min(4.2, rig.dist * 0.7));
    const ceil = e.col.ceilingAt(fp.x, fp.z);
    const sx = Math.sin(rig.yaw) * Math.cos(pitch),
      sz = Math.cos(rig.yaw) * Math.cos(pitch),
      sy = Math.sin(pitch);
    if (sy > 0.01 && Number.isFinite(ceil)) dist = Math.min(dist, Math.max(0.6, (ceil - 0.25 - eyeY) / sy));
    for (let i = 1; i <= 12; i++) {
      const d = (dist * i) / 12;
      const x = tgt.x + sx * d,
        z = tgt.z + sz * d;
      if (!e.col.open(x, z, 0.16)) {
        dist = Math.max(0.35, d - dist / 12);
        break;
      }
    }
    let cx = tgt.x + sx * dist,
      cy = tgt.y + sy * dist,
      cz = tgt.z + sz * dist;
    const floor = e.col.floorAt(cx, cz) + 0.35;
    if (cy < floor) cy = floor;
    const dr = intox / 100;
    if (dr > 0.15) {
      const a = (dr - 0.15) * 0.4;
      cx += Math.sin(time * 0.9) * a;
      cy += Math.sin(time * 1.3 + 1) * a * 0.3;
      cz += Math.cos(time * 0.7) * a;
    }
    if (this.snapCam) {
      this.camPos.set(cx, cy, cz);
      this.snapCam = false;
    } else {
      const k = 1 - Math.exp(-14 * dt);
      this.camPos.x += (cx - this.camPos.x) * k;
      this.camPos.y += (cy - this.camPos.y) * k;
      this.camPos.z += (cz - this.camPos.z) * k;
    }
    camera.position.copy(this.camPos);
    camera.lookAt(tgt);
    if (dr > 0.1) camera.rotateZ((Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4) * (dr - 0.1) * 0.25);
  }

  /**
   * (saunaseat) Players in this venue and the seats they sit on, from the wire (interior id, seated flag + position:
   * layouts are the same for everyone), so every client keeps the same seats free (InteriorLife.reserveSeats).
   */
  private syncPlayers(s: SimState, lay: InteriorLayout): void {
    const L = this.life;
    L.playerSeats.clear();
    let n = 1;
    if (s.interior && s.interior.seat >= 0) L.playerSeats.add(s.interior.seat);
    const self = this.selfId();
    for (const r of this.remotes()) {
      const c = r.cur;
      if (!c || c.interior !== this.cur || r.id === self) continue;
      n++;
      if (!(c.flags & NF.seated)) continue;
      let bi = -1,
        bd = 0.7;
      lay.seats.forEach((st, i) => {
        const d = Math.hypot(st.x - c.x, st.z - c.z);
        if (d < bd) (bd = d), (bi = i);
      });
      if (bi >= 0) L.playerSeats.add(bi);
    }
    L.players = n;
  }

  /** (saunaseat) E on an occupied seat: the sitter makes room with a line, gets up and goes; you sit down a moment later */
  private makeRoom(s: SimState, i: number): void {
    const who = this.life.makeRoom(i, this.t);
    if (!who) return;
    const lines =
      this.entry(s.interior!.id)?.lay.kind === "sauna"
        ? ['"Mahtuu! There\'s always room on the lauteet."', '"Sit, sit. I was going to the avanto anyway."', '"Take my spot. I\'ve been cooked enough."']
        : ['"Oh! Sure, sit. I was leaving."', '"Mahtuu! I\'ll go stand somewhere."', '"Take it, take it."'];
    this.bubbles.say(this.pickLine(lines), new THREE.Vector3(who.x, this.lastLocal.y + 1.6, who.z), { who: cap(who.role), seconds: 3 });
    const id = s.interior!.id;
    window.setTimeout(() => {
      const it = s.interior;
      if (!it || it.id !== id || it.seat >= 0 || this.life.seatsTaken.has(i)) return;
      this.o.hooks.push({ type: "sit", seat: i });
    }, 1000);
  }

  /**
   * (saunaseat) Hinged doors (the sauna door): shut unless somebody (you, a remote player, a walking NPC) is in the
   * doorway; they swing open quickly and fall shut behind with a wooden thunk. Held open for long, a sitter in the
   * room complains. Purely visual (no collision), the same rule on every client.
   */
  private swingDoors(dt: number, b: BuiltInterior, lay: InteriorLayout): void {
    if (!b.doors.length) return;
    for (const d of b.doors) {
      const near = (x: number, z: number) => Math.hypot(x - d.x, z - d.z) < 1.0;
      let by = near(this.fp.x, this.fp.z);
      if (!by)
        for (const r of this.remotes())
          if (r.cur && r.cur.interior === this.cur && near(r.cur.x, r.cur.z)) {
            by = true;
            break;
          }
      if (!by) by = this.life.walkerNear(d.x, d.z, 1.0);
      const was = d.open;
      d.open = by ? Math.min(1, d.open + dt * 3.5) : Math.max(0, d.open - dt * 2.2);
      if (was > 0 && d.open === 0) this.music.sfx("door"); // shut: thunk
      const k = d.open;
      const ease = k * k * (3 - 2 * k);
      d.pivot.rotation.y = (d.pivot.userData.base as number) + (d.full - (d.pivot.userData.base as number)) * ease;
      // standing in the doorway with the door open: "Ovi kiinni!"
      d.held = by && d.open > 0.9 ? d.held + dt : 0;
      d.nagT -= dt;
      if (d.held > 4 && d.nagT <= 0 && lay.kind === "sauna") {
        const who = this.life.activeSpots.find((q) => q.act === "sauna");
        if (who) {
          d.nagT = 14;
          const lines = [
            '"Ovi kiinni! The löyly is escaping!"',
            '"Ovi kiinni! Were you born in a tent?"',
            '"Door! DOOR! We are heating the changing room now."',
            '"In or out. The kiuas is not for the whole building."',
          ];
          this.bubbles.say(this.pickLine(lines), new THREE.Vector3(who.x, this.lastLocal.y + 1.7, who.z), {
            who: cap(who.role),
            seconds: 3,
            worldBubble: true,
            speaker: who,
          });
        }
      }
    }
  }

  private updateRemotes(dt: number, time: number, beat: number, lay: InteriorLayout): void {
    const rb = this.remoteBatch;
    rb.begin();
    // (sauna) remote players in the same sauna are undressed too (their interior id is on the wire already);
    // the avanto (NF.plunge) puts them in the middle of the ice hole instead of sinking where they stand
    const bare = lay.kind === "sauna";
    const hole = bare ? lay.props.find((q) => q.t === "iceHole") : undefined;
    const seen = new Set<number>();
    for (const r of this.remotes()) {
      const c = r.cur;
      if (!c || c.interior !== this.cur) continue;
      seen.add(r.id);
      let rp = this.remotePoses.get(r.id);
      if (!rp) {
        rp = {
          pose: newPose(),
          tag: makeTag(r.nick, r.look.jacket),
          phase: 0,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          look: r.look,
          flags: 0,
        };
        this.remotePoses.set(r.id, rp);
        this.scene.add(rp.tag);
      }
      const p = rp.pose;
      let y = c.y;
      const drunk = c.intox / 100;
      if (c.flags & NF.dance) dancePose(p, time, r.id * 0.37, Math.floor(time / 3) % 3, beat);
      else if (c.flags & NF.sing) {
        idlePose(p, time, 0, 1);
        p.shR = 1.3;
        p.elbowR = 2.1;
        p.shL = 1.6 + Math.sin(time * 2) * 0.6;
        p.armOutL = 1.0;
      } else if (c.flags & NF.seated) {
        // find the seat it sits on (layouts are identical for everyone)
        let sy = 0.46,
          best = 1.2;
        for (const st of lay.seats) {
          const d = Math.hypot(st.x - c.x, st.z - c.z);
          if (d < best) {
            best = d;
            sy = st.y;
          }
        }
        sitPose(p, time, r.id, sy, (c.flags & NF.cup) !== 0);
        y = c.y - sy;
      } else if (c.speed > 0.25) {
        rp.phase = (rp.phase + stridePhase(dt * c.speed, c.speed)) % (Math.PI * 200); // distance-driven (src/npc/anim.ts)
        walkPose(p, rp.phase, c.speed);
      } else {
        idlePose(p, time, c.flags & NF.cup ? 1 : drunk > 0.4 ? 3 : 0, r.id);
      }
      let cx = c.x,
        cz = c.z;
      if (c.flags & NF.plunge) {
        y -= 1.1;
        if (hole && Math.hypot(hole.x - c.x, hole.z - c.z) < 3.5) {
          cx = hole.x;
          cz = hole.z;
          y = c.y - 1.25;
        }
      }
      const look = bare ? bareLook(r.look) : r.look;
      drunkOverlay(p, Math.max(0, drunk - 0.2) * 1.2, time, r.id);
      const busy = (c.flags & (NF.seated | NF.dance | NF.sing | NF.sleep | NF.plunge)) !== 0;
      // held weapon (flags bits 16..19): carried in the right fist (the mesh: src/player/crime.ts via afterDraw)
      if (!busy && !(c.flags & NF.cup) && weaponFromBits(c.flags).id) carryPose(p);
      if (!busy) remoteEmote(r.id, c.flags, p, 0, (c.flags & NF.cup) !== 0);
      if (!busy) remoteSkiPose(r.id, p, time); // (shotski) gripping / tipping a shot ski
      clearHeld(p);
      if (remoteHands.pose) {
        // hand actions (src/hands): handing over, eating, drinking; seated too, not while dancing / fighting / carried
        const g = INDOOR_GATE;
        g.mode = "inside";
        g.speed = c.speed;
        g.down = (c.flags & 32768) !== 0;
        g.fighting = (c.flags & (8192 | 16384)) !== 0;
        g.busy = (c.flags & (NF.dance | NF.sing | NF.sleep | NF.plunge | 32)) !== 0;
        g.yaw = c.yaw;
        g.turn = !(c.flags & NF.seated) && c.speed <= 0.25;
        g.armed = !!weaponFromBits(c.flags).id;
        g.cup = (c.flags & NF.cup) !== 0;
        remoteHands.pose(r.id, p, g);
      }
      if (c.flags & (32 | 8192 | 16384 | 32768 | 2 | 4 | 64)) this.fight.remoteHook(c.flags, p, time, r.id); // (fight2) + guard / move bits 2|4|64 (src/combat/moves.ts moveBits) (barfight) swinging / knocked down / carried out (net F.swingA/B, F.down, F.carried)
      if (c.flags & 32) {
        // (mpsync) being thrown out: over a bouncer's shoulder. Our own bouncer NPC doesn't know, so draw a stand-in carrying them.
        const k = (rp.carrier ??= { pose: newPose(), phase: 0, x: c.x, z: c.z });
        const step = Math.min(0.5, Math.hypot(c.x - k.x, c.z - k.z));
        k.x = c.x;
        k.z = c.z;
        k.phase = (k.phase + stridePhase(step, 2.4)) % (Math.PI * 200);
        if (step > 0.002) walkPose(k.pose, k.phase, 2.4);
        else idlePose(k.pose, time, 2, r.id);
        k.pose.shL = k.pose.shR = 2.6; // hands up on the load
        k.pose.elbowL = k.pose.elbowR = 1.2;
        rb.add(c.x, c.y, c.z, c.yaw + Math.PI, k.pose, (BOUNCER_LOOK ??= toLook([0x1c1f26, 0x15171c, 0x111111, 0x111111, 0x2a2a2a, 3, 0])), 0);
        cx += Math.sin(c.yaw) * 0.25;
        cz += Math.cos(c.yaw) * 0.25;
      } else if (rp.carrier) rp.carrier = undefined;
      rb.add(cx, y, cz, c.yaw, p, look, 0, rp.tag.position);
      rp.x = cx;
      rp.y = y;
      rp.z = cz;
      rp.yaw = c.yaw;
      rp.look = look;
      rp.flags = c.flags;
      const h = Math.max(0.13, Math.min(0.45, this.camPos.distanceTo(rp.tag.position) * 0.045));
      rp.tag.scale.set(h * 4, h, 1);
      rp.tag.visible = true;
    }
    rb.end();
    this.dropRemotes(seen);
    void this.headPos;
  }

  private dropRemotes(keep: Set<number>): void {
    for (const [id, rp] of this.remotePoses) {
      if (keep.has(id)) continue;
      rp.tag.removeFromParent();
      (rp.tag.material as THREE.SpriteMaterial).map?.dispose();
      rp.tag.material.dispose();
      this.remotePoses.delete(id);
    }
  }

  // ------------------------------------------------------------------ steam (löyly)
  private setupSteam(lay: InteriorLayout): void {
    if (this.steam) {
      this.steam.removeFromParent();
      this.steam.geometry.dispose();
      this.steam = null;
    }
    const k = lay.points.find((p) => p.kind === "kiuas");
    if (!k || lay.kind !== "sauna") return;
    const n = 70;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const cg = cv.getContext("2d")!;
    const grd = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,0.8)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    cg.fillStyle = grd;
    cg.fillRect(0, 0, 64, 64);
    const m = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 1.4, transparent: true, opacity: 0, depthWrite: false, color: "#f0ece4" });
    this.steam = new THREE.Points(g, m);
    this.steam.userData = { x: k.x - 0.9, z: k.z + 0.2, seeds: Array.from({ length: n }, () => [Math.random(), Math.random(), Math.random()]) };
    this.steam.frustumCulled = false;
    this.scene.add(this.steam);
  }
  private updateSteam(dt: number, inRoom: boolean): void {
    const st = this.steam;
    if (!st) {
      this.fog.near = 500;
      this.fog.far = 1000;
      return;
    }
    this.steamT = Math.max(0, this.steamT - dt);
    const a = Math.min(1, this.steamT / 2);
    (st.material as THREE.PointsMaterial).opacity = 0.55 * a;
    // the whole sauna room goes foggy for a moment
    const fa = inRoom ? a : 0;
    this.fog.color.set("#d8ccbc");
    this.fog.near = 0.5 + (1 - fa) * 500;
    this.fog.far = 7 + (1 - fa) * 1000;
    if (a <= 0) return;
    const pos = st.geometry.getAttribute("position") as THREE.BufferAttribute;
    const u = st.userData as { x: number; z: number; seeds: number[][] };
    const t = 5 - this.steamT;
    u.seeds.forEach(([r1, r2, r3], i) => {
      const life = (t * (0.35 + r1 * 0.3) + r2) % 1;
      pos.setXYZ(i, u.x + Math.cos(r3 * 6.28 + t) * life * 1.6, 0.9 + life * 1.5, u.z + Math.sin(r3 * 6.28 + t) * life * 1.6);
    });
    pos.needsUpdate = true;
  }

  /** Debug / tests. */
  get currentId(): string | null {
    return this.cur;
  }
  get npcCount(): number {
    return this.life.count;
  }
  /** (shotski) the room's people + the local figure's pose hooks (src/player/shotski.ts) */
  get lifeView(): InteriorLife {
    return this.life;
  }
}

// ------------------------------------------------------------------ helpers
function polyArea(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}
function centroid(pts: [number, number][]): [number, number] {
  let x = 0,
    z = 0;
  for (const p of pts) {
    x += p[0];
    z += p[1];
  }
  return [x / pts.length, z / pts.length];
}
function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function makeTag(nick: string, jacket: THREE.Color): THREE.Sprite {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 64;
  const g = cv.getContext("2d")!;
  g.font = "bold 30px system-ui, sans-serif";
  const w = Math.min(250, g.measureText(nick).width + 52);
  const x0 = (256 - w) / 2;
  g.fillStyle = "rgba(10,14,24,0.62)";
  g.beginPath();
  g.roundRect(x0, 10, w, 44, 22);
  g.fill();
  g.fillStyle = `#${jacket.getHexString()}`;
  g.beginPath();
  g.arc(x0 + 22, 32, 8, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fff";
  g.textBaseline = "middle";
  g.fillText(nick, x0 + 38, 33, w - 44);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sp.center.set(0.5, 0);
  sp.scale.set(1.6, 0.4, 1);
  sp.renderOrder = 999;
  return sp;
}
