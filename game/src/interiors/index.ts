import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { boardGeometry } from "../world/signFace";
import { meshSolidToWalkers } from "../world/walkerSolids";
import { stageOffer } from "./arena";
import { keepTrying } from "./keepTrying";
import { addRoomDoor } from "../world/wayFree";
import * as THREE from "three";
import { NAME_FADE, type NameBox, nameHeight, nameRank, newNameBox, PLATE_ROWS, placeName, thinNames } from "../net/nameCrowd";
import type { ActionKind } from "../player/actionKind";
import type { World } from "../types";
import type { Command, InteriorWorld, SimState, ToastKind } from "../sim/types";
import type { MenuEntry } from "../sim/items";
import { ITEMS, styleMenu, venueMenu } from "../sim/items";
import { skiHireMenu } from "../sim/skiHire";
import { STYLE_COPY } from "../sim/venueStyle";
import { CLUB_COPY, type ClubConcept } from "../sim/clubs";
import { ClubFx } from "./clubFx";
import { lampFrame } from "./lamps";
import { CALM_BAR_S, CALM_PACE, CALM_PULSE, LampPulse } from "../comfort/flashes";
import { calmMotion, swayOn } from "../comfort/motion";
import { venueHasTag } from "../place/venues";
import { wx } from "../weather/state";
import { isTuikku, tuikkuMenu } from "./tuikku";
import { linesOfTheDay } from "../mammi/rules";
import { tvLabelOfTheDay, tvLinesOfTheDay } from "../skijumptv/rules";
import type { ItemId } from "../sim/types";
import { hourOfDay } from "../sim/state";
import { SONG_TIP } from "../sim/party";
import { SIPS } from "../sim/carry";
import { CameraRoom } from "./cameraRoom";
import { type CameraRig, overHead, pastHead } from "../player/cameraRig";
import { Settle } from "../player/settle";
import { SharedSeat } from "../player/sharedSeat";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { heardIn } from "../net/heard";
import { remoteHands, type RemoteHandGate } from "../net/remotes";
import { clearHeld } from "../hands/pose";
import { singPose } from "./band";
import { idlePose, walkPose, drunkOverlay, stridePhase } from "../npc/anim";
import { bareLook } from "../npc/look";
import { Bubbles } from "../npc/talk";
import { audio } from "../audio";
import type { BuiltInterior } from "./build";
import { inExitZone, makeCollider, makeLayout, Rand, type Collider, type InteriorKind, type InteriorLayout, type Point, type Seat, type Spot } from "./layout";
import { pointReach } from "./counterFaces";
import { BENCH_BUILDER } from "./knots";
import { interactionSpots, SPOT_SLACK } from "../world/spots";
import { InteriorLife, POSE_EASE, fullBodyRange } from "./life";
import { RoomSitter, SIT_REACH } from "./roomSitter";
import { DanceClock, dancePose, danceSway, handsUp, OWN_DANCES, SILENT_BPM } from "./dance";
import { remoteEmote } from "../player/emotes";
import { remoteSkiPose } from "../player/shotskiPose";
import { carryPose, weaponFromBits } from "../combat/weapons";
import { InteriorAudio, JUKEBOX, STYLES } from "./audio";
const JUKE_QUIP = [
  'The bartender: "Pick one. Any one. Please."',
  'The bartender: "That machine has feelings, you know."',
  'The bartender: "If you change it again I\'m putting on the tango. Forever."',
];
import { addBandPoster, bandNow, BANTER, BAND_NAME, gigOn } from "../../../places/levi/content/interiors/band";
import { BarGames } from "./bargames";
import { BarFight } from "./fight";
import { aimAt, AIM_STEAL, SWITCH_S } from "../player/actions";
import { toLook } from "../net/identity";
import { season } from "../season";
import { MEET_SITES, meetDoor, meetMarker } from "./meetroom";
import { AvantoWater } from "./avantoWater";
import type { RemoteLike } from "./indexTypes";
import { driftSteam, inSaunaRoom, makeSteam, steamFog, undressedAt } from "./steam";
export type { RemoteLike } from "./indexTypes";

const PARTY_ACTS = new Set(["kippis", "contest", "roulette"]);
const BASE_KEEP = 64;

export interface InteriorHooks {
  push(cmd: Command): void;
  toast(text: string, kind?: ToastKind): void;
  sells(item: ItemId): boolean;
  openCounter(title: string, sub: string, entries: MenuEntry[], line: string): void;
  exited?(): void;
}

export interface InteriorOptions {
  world: World;
  outdoor: THREE.Scene;
  parent: HTMLElement;
  hooks: InteriorHooks;
  outdoorBubbles?: { clear(): void };
  playerLook?: () => Look | undefined;
  /** Builds the shaders of everything in a scene ahead of its first picture. */
  warm?: (scene: THREE.Scene) => Promise<void>;
}

type ITarget =
  | { kind: "point"; p: Point }
  | { kind: "seat"; i: number; budge?: boolean }
  | { kind: "npc"; label: string; say: (r: () => number) => string; x: number; z: number; aim: number }
  | { kind: "stand" };

const CAMERA_STEP_M = 0.28;
const CAMERA_NEAREST_M = 0.35;
/** It comes closer at once and goes back slowly, or it pumps in a full room. */
const CAMERA_BACK_RATE = 6;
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

export interface PrivateRoom {
  id: string;
  door: [number, number];
  yaw: number;
  layout(): InteriorLayout;
}

export interface IndoorFigure {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: Pose;
  look: Look;
  flags: number;
  /** undressed for the sauna */
  bare: boolean;
}

// net flag bits (mirrors src/net/protocol.ts F; kept local to avoid a hard dependency)
const PLUNGE_SPLASH_S = 0.8;
const STEAM_S = 5;
const NO_GIG = `No gig tonight: ${BAND_NAME} are at their mothers' until Christmas Day.`;
const NF = { seated: 16, dance: 256, sing: 512, sleep: 1024, plunge: 2048, cup: 4096, carried: 32, down: 32768 };
/** Whoever does one of these gets on or off a seat in one step. */
const AT_ONCE = NF.dance | NF.sing | NF.sleep | NF.plunge | NF.carried | NF.down;
let BOUNCER_LOOK: Look | null = null;

const POINT_LINES: Partial<Record<Point["kind"], string[]>> = {
  toilet: [
    "A framed photo of a reindeer is watching you. You feel judged.",
    "The toilet roll is sandpaper-grade.",
    '"Five more minutes!" It has been five more minutes since 23:10.',
    "You flush. The whole building hears it.",
  ],
  window: ["Snow, the fell and, if you lean out far enough, the sky.", "Somewhere out there, your skis are judging you."],
  dryer: ["Your boots smell like a reindeer's armpit, but a WARM reindeer's armpit.", "Tomorrow your feet will be toasty for the first eleven seconds."],
  rack: ["You pick up a ski. It's 190 cm. You are not.", 'A ski with a sticker: "PROPERTY OF THE RENTAL. DO NOT LICK IN THE COLD."'],
  boots: ["Every boot on the wall is either size 38 or 47. There is no in-between.", "Never smell a rental boot."],
  salmiakki: [
    "Your face folds in on itself like a deck chair.",
    "Salty liquorice. You'll be tasting it until Tuesday.",
    '"Tulipippuri" extra strong. Your tongue files for divorce.',
  ],
  shelf: ["Rye bread, sausage, more rye bread.", "Hand warmers: €9. Your hands cost less than that."],
  tv: [
    "Slalom on TV: a Finn is leading by 0.03 s. The whole bar holds its breath.",
    'Ski jumping replays. A man in the corner says "I could do that" for the fourth time.',
  ],
  towel: ["The towel is very, very small.", "Etiquette: towel under the bum, always. Nothing else is covered."],
  bell: ['"Yes?" You panic and ask about the weather. "Cold."'],

  coat: [
    "Your jacket gets number 666. The attendant doesn't smile. Neither does the jacket.",
    '"Narikka is mandatory." Two mittens, a hat and a single ski pole. You get one ticket.',
    "A mountain of identical black jackets. Good luck at 3 a.m.",
  ],
  slots: [
    "Three lemons. It pays out a euro. Net result: you are older.",
    "Cherry, cherry, reindeer. The machine spits your euro back out of pity.",
    "You won €0. The fanfare was free.",
  ],
  quiz: [
    "PUB QUIZ THURSDAY. Bring your own pencil.",
    "The beer list is chalked in three handwritings. One of them is clearly drunk.",
    'Last week\'s quiz winners: "Team Hangover". Runner-up: "Team Still Drunk".',
  ],
  songbook: [
    "4,000 songs. 3,000 of them are Finnish tangos.",
    'Someone has written "NOT AGAIN" next to every ballad about final countdowns.',
    "'Lumihanki Love'. The request slip already has 6 names on it.",
  ],
  tank: ["One crab raises a claw. You decide it's a wave.", '"PLEASE DO NOT NAME THE CRABS." Someone has named them Pekka, Pirkko and Kalevi.'],
  dj: ["The DJ nods, keeps playing the same beat.", '"Can you play something Finnish?" The DJ plays a techno remix of a polka.'],
};

const CLUB_DJ: Record<ClubConcept, string[]> = {
  disco: [
    '"Something from 1994? Everything I own is from 1994." The DJ flips the record.',
    "The DJ plays a eurodance cover of a humppa classic. The students lose it.",
  ],
  techno: [
    'You ask for "something with words". The DJ stares at you through sunglasses for 32 bars.',
    "Three minutes later the kick drum changes slightly. That was your request.",
  ],
  lodge: ['"HUMPPA OR HOUSE?" Before you answer: both.', '"Levi, Levi, oi Levi" again? The DJ sighs, then plays it.'],
};
const CLUB_DJ_STYLES: Record<ClubConcept, [string, string]> = { disco: ["eurodance", "schlager"], techno: ["techno", "house"], lodge: ["humppa", "house"] };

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

type Standing = Pick<NonNullable<SimState["interior"]>, "x" | "z" | "seat">;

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
  private rooms = new Map<string, PrivateRoom>();
  private baseOf = new Map<string, string>();
  private cur: string | null = null;
  private fadeEl: HTMLDivElement;
  private busy = false;
  private pending: { id: string; t: number } | null = null;
  private leaving = false;
  private fp = { x: 0, y: 0, z: 0, yaw: 0 };
  private camPos = new THREE.Vector3();
  private camTgt = new THREE.Vector3();
  private snapCam = true;
  private camPast = 0;
  private anim = { kind: "", t: 0, dur: 0 };
  private hasCup = 0;
  private bandMode = "";
  private bandTalkT = 0;
  private jukeIdx = -1;
  private jukeN = 0;
  private jukeT = 0;
  private fightErr = false;
  private rnd = new Rand(Date.now() >>> 0);
  private t = 0;
  private hourT = 0;
  private steam: THREE.Points | null = null;
  private steamT = 0;
  private inSauna = false;
  onLoyly: (() => void) | null = null;
  private avantoWater: AvantoWater | null = null;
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
      talking: boolean;
      hidden: boolean;
      name: NameBox;
      shown: number;
      /** metres to the right of their spot, while dancing */
      aside: number;
      sitter: RoomSitter;
      carrier?: { pose: Pose; phase: number; x: number; z: number };
    }
  >();
  private names: NameBox[] = [];
  readonly afterDraw: ((figs: readonly IndoorFigure[]) => void)[] = [];
  coatHook: { label(s: SimState): string; use(s: SimState): void } | null = null;
  dareHook: { label(p: Point): string | null; use(p: Point, s: SimState): boolean; begin(s: SimState): void } | null = null;
  plungeHold = false;
  knotsHook: { label(): string; use(from: { x: number; z: number }): void; fresh(): boolean; talks(): boolean } | null = null;
  meetHook: { label(p: Point, s: SimState): string | null; use(p: Point, s: SimState): boolean } | null = null;
  private figs: IndoorFigure[] = [];
  private remotes: () => Iterable<RemoteLike> = () => [];
  private remoteById: (id: number) => RemoteLike | undefined = () => undefined;
  private selfId: () => number = () => -1;
  private readonly sharedSeat = new SharedSeat();
  private headPos = new THREE.Vector3();
  private roomGeneration = 0;
  private pendingRemoteChat: { id: number; remote: RemoteLike; nick: string; text: string; typed: boolean; room: string; generation: number }[] = [];
  private lastLocal = { x: 0, y: 0, z: 0 };
  private lastLocalHead = new THREE.Vector3();
  readonly bar: BarGames;
  readonly fight: BarFight;
  private clubFx: ClubFx;
  private lampPulse = new LampPulse();
  private musicBar0 = 0;
  private readonly danceClock = new DanceClock();
  private musicIdle = 99;

  constructor(private o: InteriorOptions) {
    this.scene.name = "interiors";
    this.scene.fog = this.fog;
    this.scene.add(this.life.batch.group, this.life.playerBatch.group, this.remoteBatch.group);
    this.remoteBatch.glow.value = 0.08;
    this.fadeEl = document.createElement("div");
    this.fadeEl.className = "screen-fade";
    this.fadeEl.style.cssText = "position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .17s ease;z-index:40";
    o.parent.append(this.fadeEl);
    // Fetched early so the first door does not wait on the network.
    window.setTimeout(this.keepLoading, 4000);
    this.bubbles = new Bubbles();
    this.setupMokki();
    this.setupMeet();
    addBandPoster(o.world, o.outdoor);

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
      },
      seatTaken: (i) => this.life.seatsTaken.has(i),
      basePrompt: (s) => this.bar.prompt(s) ?? this.prompt(s),
      baseStanding: (s) => this.bar.prompt(s) === null && this.standing(s),
      baseKind: (s) => (this.bar.prompt(s) === null ? this.eKind(s) : null),
      busy: () => this.bar.busy,
    });
    this.scene.add(this.fight.group);
    this.life.npcFight = this.fight.npcHook;
    this.life.pFight = this.fight.playerHook;
    this.clubFx = new ClubFx({
      push: (c) => this.o.hooks.push(c),
      toast: (t, k) => this.o.hooks.toast(t, k),
      sells: (item) => this.o.hooks.sells(item),
      startAnim: (k, d) => this.startAnim(k, d),
      sfx: (k) => this.music.sfx(k),
      parent: o.parent,
    });
    this.bar = new BarGames(
      {
        push: (c) => this.o.hooks.push(c),
        life: this.life,
        scene: this.scene,
        layout: (s) => (s.interior ? this.layout(s.interior.id) : null),
        share: () => this.bar.share,
      },
      o.parent,
    );
  }

  connectNet(remotes: () => Iterable<RemoteLike>, remoteById: (id: number) => RemoteLike | undefined, selfId: () => number): void {
    this.remotes = remotes;
    this.remoteById = remoteById;
    this.selfId = selfId;
  }

  private entry(id: string): Entry | null {
    let e = this.entries.get(id);
    if (e) return e;
    const f = this.o.world.features;
    let lay: InteriorLayout | null = null;
    let door: { x: number; z: number; yaw: number } | null = null;
    const v = f.venues.find((q) => q.id === id);
    if (v) {
      const b = f.buildings.find((q) => q.venueId === v.id);
      lay = makeLayout({ id, kind: v.kind, name: v.name, area: b ? polyArea(b.points) : 0, own: venueHasTag(v.id, "playerHotel") });
      door = { x: v.door[0], z: v.door[1], yaw: Math.atan2(-(v.door[0] - v.x), -(v.door[1] - v.z)) };
    } else if (this.rooms.has(id) || this.resolveRoom(id)) {
      const pr = this.rooms.get(id)!;
      lay = pr.layout();
      door = { x: pr.door[0], z: pr.door[1], yaw: pr.yaw };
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

  /** Where a friend in the room is drawn. */
  remoteAt(id: number): { readonly x: number; readonly z: number } | null {
    return this.remotePoses.get(id) ?? null;
  }

  settledSeat(s: SimState, id?: number): Seat | null {
    if (id !== undefined) return this.remotePoses.get(id)?.sitter.settled ?? null;
    const it = s.interior;
    if (!it || it.seat < 0 || this.life.pSettle) return null;
    return this.entry(it.id)?.lay.seats[it.seat] ?? null;
  }

  seatIdle(s: SimState): boolean {
    if (this.busy || !s.interior || s.interior.seat < 0) return false;
    const t = this.target(s);
    return !t || t.kind === "stand";
  }

  remoteTag(id: number): THREE.Sprite | null {
    return this.remotePoses.get(id)?.tag ?? null;
  }

  interiorWorld(id: string): InteriorWorld | null {
    const iw = this.entry(id)?.iw;
    if (iw) return iw;
    let base = this.baseOf.get(id);
    if (base === undefined) {
      const i = id.indexOf(":");
      base = i > 0 ? id.slice(0, i) : "";
      // remote players report these every frame; bounded, since a client may make up any number of ids
      if (this.baseOf.size >= BASE_KEEP) this.baseOf.clear();
      this.baseOf.set(id, base);
    }
    return base ? (this.entry(base)?.iw ?? null) : null;
  }

  layout(id: string): InteriorLayout | null {
    return this.entry(id)?.lay ?? null;
  }

  doorNear(x: number, z: number, max: number): { id: string; name: string; door?: [number, number] } | null {
    const v = this.o.world.venueNear(x, z, max);
    let best: { id: string; name: string; door?: [number, number] } | null = v ? { id: v.id, name: v.name, door: [v.door[0], v.door[1]] } : null;
    let bd = v ? Math.hypot(v.door[0] - x, v.door[1] - z) : max;
    for (const d of this.extra) {
      const dd = Math.hypot(d.door[0] - x, d.door[1] - z);
      if (dd < bd) {
        bd = dd;
        best = { id: d.id, name: d.name, door: [d.door[0], d.door[1]] };
      }
    }
    return best;
  }

  addRoom(r: PrivateRoom): void {
    this.rooms.set(r.id, r);
  }

  roomResolver: ((id: string) => PrivateRoom | null) | null = null;

  removeRoom(id: string): void {
    if (this.cur === id || !this.rooms.delete(id)) return;
    this.entries.delete(id);
    const b = this.built.get(id);
    if (b) {
      b.root.removeFromParent();
      b.dispose();
      this.built.delete(id);
    }
  }

  private resolveRoom(id: string): boolean {
    const r = this.roomResolver?.(id);
    if (!r || r.id !== id) return false;
    this.rooms.set(id, r);
    return true;
  }

  refreshRoom(id: string): void {
    if (!this.rooms.has(id)) return;
    this.entries.delete(id);
    const b = this.built.get(id);
    if (b) {
      b.root.removeFromParent();
      b.dispose();
      this.built.delete(id);
    }
    if (this.cur !== id) return;
    const e = this.entry(id);
    const nb = this.ensureBuilt(id);
    if (!e || !nb) return;
    nb.root.visible = true;
    this.camRoom = new CameraRoom(e.lay, nb);
    this.fight.reset(e.lay, e.col);
  }

  private setupMeet(): void {
    for (const site of MEET_SITES) {
      const m = meetDoor(this.o.world, site);
      if (!m) continue;
      this.extra.push({ id: site.id, name: site.name, kind: "hotel", door: m.door, yaw: m.yaw });
      addRoomDoor(m.door[0], m.door[1]);
      this.o.outdoor.add(meetMarker(this.o.world, m, site));
    }
  }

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
    const { door, yaw } = doorOnWall(best.points, [sp.x, sp.z], (p, r) => this.o.world.collide(p, r));
    const [dx, dz] = door;
    this.extra.push({ id: "mokki", name: "your friend's mökki (cabin party!)", kind: "cabin", door: [dx, dz], yaw });
    addRoomDoor(dx, dz);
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
    const sign = new THREE.Mesh(boardGeometry(1.1, 0.42, 0.12), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.y = 1.2;
    g.add(post, lamp, halo, sign);
    g.position.set(dx + Math.cos(yaw) * 1.2, y, dz - Math.sin(yaw) * 1.2);
    g.rotation.y = yaw + Math.PI;
    g.name = "mokki-marker";
    this.o.outdoor.add(g);
    meshSolidToWalkers(g, (x, z) => this.o.world.heightAt(x, z));
  }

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

  /** a webcam inside this room: it places the camera after the follow camera has, so the picture is the webcam's */
  watchCam: ((camera: THREE.PerspectiveCamera) => void) | null = null;

  requestEnter(id: string): void {
    if (this.busy || this.pending) return;
    const e = this.entry(id);
    if (!e) return;
    this.busy = true;
    this.fadeEl.style.opacity = "1";
    audio.play("door", null, { gain: 0.8 });
    const fade = new Promise<void>((r) => window.setTimeout(r, 180));
    const slow = new Promise<never>((_, no) => window.setTimeout(() => no(new Error("timed out")), 4000));
    void Promise.all([fade, Promise.race([this.loadBuilder(), slow])]).then(
      () => {
        const t0 = performance.now();
        this.ensureBuilt(id);
        if (performance.now() - t0 > 300) console.warn(`interior ${id} build took ${(performance.now() - t0).toFixed(0)} ms`);
        this.pending = { id, t: performance.now() };
        this.o.hooks.push({ type: "enter", venueId: id });
      },
      (err) => {
        console.warn("interior builder failed to load", err);
        this.fadeEl.style.opacity = "0";
        this.busy = false;
        this.o.hooks.toast("The door is frozen shut: the room did not download. Try again, or reload the page.", "bad");
      },
    );
  }

  private buildFn: ((lay: InteriorLayout) => BuiltInterior) | null = null;
  private buildLoad: Promise<void> | null = null;
  private readonly keepLoading = keepTrying(() => this.loadBuilder(), 10_000);

  loadBuilder(): Promise<void> {
    void this.bar.loadGames().catch((err) => console.warn("bar games failed to load", err));
    this.buildLoad ??= import("./build").then(
      (m) => {
        this.buildFn = m.buildInterior;
        if (!this.busy && !this.built.size) void this.warmRooms(m.roomSample);
      },
      (err) => {
        console.warn("the code of the rooms did not load", err);
        this.buildLoad = null;
        throw err;
      },
    );
    return this.buildLoad;
  }

  /** The shaders many rooms share, so the first door does not wait for them. */
  private async warmRooms(roomSample: () => THREE.Group): Promise<void> {
    try {
      const sample = roomSample();
      this.scene.add(sample);
      let built: Promise<void> | undefined;
      try {
        built = this.o.warm?.(this.scene);
      } finally {
        this.scene.remove(sample);
      }
      await built;
    } catch (err) {
      console.warn("the shaders of the rooms were not built ahead", err);
    }
  }

  private ensureBuilt(id: string): BuiltInterior | null {
    let b = this.built.get(id);
    if (b) return b;
    const e = this.entry(id);
    if (!e || !this.buildFn) return null;
    b = this.buildFn(e.lay);
    b.root.visible = false;
    this.scene.add(b.root);
    this.built.set(id, b);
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
    this.scene.background = b.background;
    this.fog.color.set(e.lay.background);
    this.fog.near = 500;
    this.fog.far = 1000;
    this.camRoom = new CameraRoom(e.lay, b);
    this.life.setLayout(e.lay);
    this.syncPlayers(s, e.lay);
    this.life.setHour(hourOfDay(s));
    this.fight.reset(e.lay, e.col);
    this.setupSteam(e.lay);
    this.setupAvantoWater(e.lay);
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
    this.settle.reset();
    this.lastSeat = null;
    this.anim.kind = "";
    this.jukeIdx = -1;
    audio.venueMusicGain = 1;
    this.bandMode = "";
    if (e.lay.music === "arena" && !season().christmasEve)
      this.o.hooks.toast(gigOn(hourOfDay(s)) ? `LIVE TONIGHT: ${BAND_NAME}!` : `Live tonight 21:00–01:00: ${BAND_NAME}.`, "good");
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
    this.anim.kind = "";
    this.inDoorway = false;
    this.roomGeneration++;
    this.bar.abort();
    this.fight.reset(null, null);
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

  private inDoorway = false;
  private readonly settle = new Settle();
  private lastSeat: Seat | null = null;

  private pickedKey = "";

  private goesFirst(p: Point, it: Standing): boolean {
    return !!p.along && it.seat < 0 && !!this.knotsHook?.fresh();
  }

  private pointDist(p: Point, it: Standing): number {
    if (!p.along || !this.goesFirst(p, it)) return Math.hypot(p.x - it.x, p.z - it.z);
    return Math.hypot(Math.max(p.along.x0 - it.x, 0, it.x - p.along.x1), p.z - it.z);
  }

  private pointScore(p: Point, it: Standing, facing: (x: number, z: number) => number): number {
    const d = this.pointDist(p, it);
    return p.along && this.goesFirst(p, it) ? d / p.along.r : (d / p.r) * facing(p.x, p.z);
  }

  private reaches(e: { col: Collider }, p: Point, it: Standing, slack = 0): boolean {
    if (p.along && this.goesFirst(p, it)) return this.pointDist(p, it) <= p.along.r;
    if (p.along?.once) return false;
    return pointReach(p, it.x, it.z, slack) || (p.kind === "exit" && inExitZone(e.col, it.x, it.z));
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

  // how centred they are in your view; target() keeps the shown one while it is still in reach, unless another is clearly better for SWITCH_S
  private focus: { key: string; room: string; t: ITarget; chal: string | null; since: number } | null = null;
  private shownAt = -1;
  private rawTarget(s: SimState): { t: ITarget; key: string; score: number } | null {
    const it = s.interior;
    const e = it ? this.entry(it.id) : null;
    if (!it || !e) return null;
    const fac = (x: number, z: number) => 1 + 0.6 * (1 - aimAt(it.x, it.z, it.yaw, x, z));
    let best: { kind: "point"; p: Point } | { kind: "seat"; i: number; budge?: boolean } | null = null;
    let bs = Infinity;
    for (const p of e.lay.points) {
      if (!this.reaches(e, p, it)) continue;
      if (it.seat >= 0 && p.kind === "exit") continue;
      if (p.kind === "bed" && this.inBed(it, e)) continue;
      const sc = this.pointScore(p, it, fac);
      if (sc < bs) {
        bs = sc;
        best = { kind: "point", p };
      }
    }
    const key = (b: typeof best) => (b === null ? "" : b.kind === "seat" ? `s${b.i}` : `p${e.lay.points.indexOf(b.p)}`);
    if (it.seat >= 0) return best ? { t: best, key: key(best), score: bs } : { t: { kind: "stand" }, key: "stand", score: 0 };
    if (best && this.goesFirst(best.p, it)) return { t: best, key: key(best), score: bs };
    const order = best !== null && (best.p.kind === "bar" || best.p.kind === "counter");
    let bud = -1,
      budS = Infinity,
      freeNear = false;
    const inSauna = inSaunaRoom(e.lay, it.x, it.z);
    e.lay.seats.forEach((st, i) => {
      if (this.life.playerSeats.has(i) || inSaunaRoom(e.lay, st.x, st.z) !== inSauna) return;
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
      if (order && d > 0.6) return; // …unless you're standing right at the stool
      if (d > r) return;
      const sc = (d / r) * 0.5 * (st.pull ?? 1) * fac(st.x, st.z);
      if (sc < bs) {
        bs = sc;
        best = { kind: "seat", i };
      }
    });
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

  /** seated on a bed (hotel room / mökki): its bed point must not hide "stand up" */
  private inBed(it: { seat: number }, e: Entry): boolean {
    return it.seat >= 0 && e.lay.seats[it.seat]?.type === "bed";
  }

  private rescore(s: SimState, t: ITarget): number | null {
    const it = s.interior!;
    const e = this.entry(it.id);
    if (!e) return null;
    const fac = (x: number, z: number) => 1 + 0.6 * (1 - aimAt(it.x, it.z, it.yaw, x, z));
    if (t.kind === "stand") return it.seat >= 0 ? 0 : null;
    if (t.kind === "point") {
      if (!this.reaches(this.entry(it.id)!, t.p, it, SPOT_SLACK) || (it.seat >= 0 && t.p.kind === "exit") || (t.p.kind === "bed" && this.inBed(it, e)))
        return null;
      return this.pointScore(t.p, it, fac);
    }
    if (it.seat >= 0) return null;
    if (t.kind === "seat") {
      const st = e.lay.seats[t.i];
      if (!st || this.life.playerSeats.has(t.i) || (this.life.seatsTaken.has(t.i) && !(t.budge && this.life.canMakeRoom(t.i)))) return null;
      if (inSaunaRoom(e.lay, st.x, st.z) !== inSaunaRoom(e.lay, it.x, it.z)) return null;
      const d = Math.hypot(st.x - it.x, st.z - it.z);
      const r = st.type === "bed" ? 0 : st.y > 0.8 ? 1.7 : 1.1;
      return d > r ? null : (d / r) * 0.5 * (st.pull ?? 1) * fac(st.x, st.z);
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
    const first = raw?.t.kind === "point" && this.goesFirst(raw.t.p, it) && f?.key !== this.pickedKey;
    if (f && f.room === it.id && !first) {
      const cur = raw && raw.key === f.key ? raw.score : this.rescore(s, f.t);
      if (cur !== null) {
        if (!raw || raw.key === f.key) {
          if (raw) f.t = raw.t;
          f.chal = null;
          return f.t;
        }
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
    this.pickedKey = "";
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
      if (this.life.seatsTaken.has(t.i)) return `<b>E</b>: Ask them to shuffle along`;
      return `<b>E</b>: ${st.type === "stool" ? "Sit on the stool" : st.type === "bench" ? "Sit on the bench" : st.type === "sofa" ? "Sink into the sofa" : "Sit down"}`;
    }
    let label = this.pointLabel(t.p, s);
    if (t.p.kind === "jukebox") label += ` (now: ${esc(this.music.currentName || "house playlist")})`;
    if (this.dareHook) label = this.dareHook.label(t.p) ?? label;
    if (this.meetHook) label = this.meetHook.label(t.p, s) ?? label;
    return `<b>E</b>: ${esc(label)}${tail}`;
  }

  occupied(s: SimState): boolean {
    return this.busy || (s.brawl?.downT ?? 0) > 0 || !!s.brawl?.eject;
  }

  /** null when the room has nothing here, so E goes on to the next action. */
  offer(s: SimState): string | null {
    return this.prompt(s) || (this.occupied(s) ? "" : null);
  }

  standing(s: SimState): boolean {
    if (this.busy || !s.interior) return false;
    return this.target(s) ? this.eKind(s) !== null : s.interior.seat >= 0;
  }

  eKind(s: SimState): ActionKind | null {
    const t = this.busy ? null : this.target(s);
    return t?.kind === "point" && t.p.leaves ? "danger" : null;
  }

  private pointLabel(p: Point, s: SimState): string {
    if (p.kind === "bed" && s.clockShared) return "Have a power nap";
    if (p.kind === "coat" && this.coatHook) return this.coatHook.label(s);
    if (p.kind === "knots" && this.knotsHook) return this.knotsHook.label();
    if (p.kind === "band") return stageOffer(gigOn(hourOfDay(s)));
    if (p.kind === "tv") return tvLabelOfTheDay(wx.season) ?? p.label;
    return p.label;
  }

  touchTargets(s: SimState, n = 3): { key: string; label: string; x: number; y: number; z: number; top: boolean; risky?: boolean }[] {
    const it = s.interior;
    const e = it ? this.entry(it.id) : null;
    if (!it || !e || this.busy) return [];
    const out: { key: string; label: string; x: number; y: number; z: number; top: boolean; risky?: boolean; d: number }[] = [];
    const fk = this.focus && this.focus.room === it.id ? this.focus.key : "";
    const y = this.lastLocal.y;
    e.lay.points.forEach((p, i) => {
      const d = this.pointDist(p, it);
      if (!this.reaches(e, p, it) || (it.seat >= 0 && p.kind === "exit")) return;
      out.push({
        key: `p${i}`,
        label: p.kind === "exit" ? "Leave" : (this.dareHook?.label(p) ?? this.pointLabel(p, s)),
        x: p.x,
        y,
        z: p.z,
        top: fk === `p${i}`,
        risky: p.leaves,
        d,
      });
    });
    if (it.seat < 0)
      e.lay.seats.forEach((st, i) => {
        const taken = this.life.seatsTaken.has(i);
        if ((taken && fk !== `s${i}`) || st.type === "bed" || this.life.playerSeats.has(i)) return;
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
          : null;
    if (!t || this.rescore(s, t) === null) return false;
    this.pickedKey = key;
    this.focus = { key, room: it.id, t, chal: null, since: performance.now() / 1000 };
    this.shownAt = performance.now() / 1000;
    return true;
  }

  private pickLine(lines: string[]): string {
    return lines[Math.floor(this.rnd.next() * lines.length) % lines.length];
  }

  private itemsMenu(ids: ItemId[]): MenuEntry[] {
    return ids.map((id) => ({ kind: "item" as const, id, label: ITEMS[id].name, price: ITEMS[id].price }));
  }

  interact(s: SimState): void {
    if (this.busy || !s.interior) return;
    const e = this.entry(s.interior.id)!;
    const lay = e.lay;
    const now = performance.now() / 1000;
    const t =
      this.focus && this.focus.room === s.interior.id && now - this.shownAt < 0.3 && this.rescore(s, this.focus.t) !== null
        ? this.focus.t
        : this.target(s, now);
    const H = this.o.hooks;
    if (!t) return;
    if (t.kind === "stand") return H.push({ type: "sit", seat: -1 });
    if (t.kind === "npc" && t.label === BENCH_BUILDER && this.knotsHook?.talks()) return this.knotsHook.use({ x: s.interior.x, z: s.interior.z });
    if (t.kind === "npc") {
      this.life.heed(t.x, t.z);
      return this.bubbles.say(
        t.say(() => this.rnd.next()),
        new THREE.Vector3(t.x, this.lastLocal.y + 1.9, t.z),
        { who: cap(t.label), worldBubble: true, speaker: t },
      );
    }
    if (t.kind === "seat") {
      this.anim.kind = "";
      if (this.life.seatsTaken.has(t.i)) return this.makeRoom(s, t.i);
      return H.push({ type: "sit", seat: t.i });
    }
    const p = t.p;
    const kind = lay.kind;
    const say = (k: Point["kind"]) => {
      const lines = (k === "tv" && tvLinesOfTheDay(wx.season)) || POINT_LINES[k] || ["..."];
      H.toast(lines[Math.floor(this.rnd.next() * lines.length)], "info");
    };
    if (this.dareHook?.use(p, s) || this.meetHook?.use(p, s)) return;
    if ((p.kind === "bar" || p.kind === "counter") && isTuikku(this.cur ?? "")) {
      const m = tuikkuMenu(p.kind, (n) => Math.floor(this.rnd.next() * n) % n, hourOfDay(s));
      return H.openCounter(lay.name, m.sub, m.items, m.line);
    }
    switch (p.kind) {
      case "exit":
        return this.exit();
      case "bar":
        return this.barMenu(s, lay, kind);
      case "counter":
        return this.counterMenu(s, lay, kind);
      case "fridge":
        return this.fridgeMenu(lay, kind);
      case "minibar":
        return H.openCounter(lay.name, "minibar", this.itemsMenu(["beer", "lonkero", "jager", "water"]), "A tiny fridge. Enormous prices.");
      case "party":
        return H.openCounter(
          lay.name,
          "party table",
          this.itemsMenu(["beer", "lonkero", "kossu", "pontikka", "glogi", "water"]),
          'Teemu: "The beer fund accepts cash, cards and future favours."',
        );
      case "dance":
        this.startAnim("dance", 7);
        return H.push({ type: "act", action: "dance" });
      case "stage":
        this.startAnim("sing", 7);
        audio.play("cheer", null, { gain: 0.6 });
        return H.push({ type: "act", action: "karaoke" });
      case "bed":
        return this.sleepInBed(lay);
      case "kiuas":
        if (kind === "cabin") return H.toast('Teemu: "Sauna\'s almost warm!" He has said this for two hours.', "info");
        this.startAnim("loyly", 1.5);
        this.loyly();
        this.onLoyly?.();
        return H.push({ type: "act", action: "sauna" });
      case "avanto":
        this.startAnim("plunge", 3.5);
        window.setTimeout(() => audio.play("splash", null, { gain: 1 }), 800);
        this.dareHook?.begin(s);
        return H.push({ type: "act", action: "avanto" });
      case "jukebox":
        return this.useJukebox(kind);
      case "toilet":
        H.push({ type: "pee", indoors: true, busy: kind === "bar" || kind === "club" });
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
        if (!gigOn(hourOfDay(s))) return H.toast(season().christmasEve ? NO_GIG : "The stage is empty. Live music 21:00–01:00.", "info");
        H.push({ type: "act", action: "request" });
        if (s.stats.money < SONG_TIP) return;
        return H.toast(`Up next: "${bandNow().next.name}". They had no choice.`, "info");
      }
      case "mosh":
        return this.useMosh(s);
      case "dj": {
        if (lay.concept) H.toast(this.pickLine(CLUB_DJ[lay.concept]), "info");
        else say("dj");
        const pair = lay.concept ? CLUB_DJ_STYLES[lay.concept] : ["eurodance", "techno"];
        const id = this.music.currentId === pair[0] ? pair[1] : pair[0];
        audio.venueMusicGain = 0;
        this.music.play(id, 0.9);
        return;
      }
      case "salmiakki":
        audio.play("gulp", null, { gain: 0.6 });
        return say("salmiakki");
      case "slots":
        return H.push({ type: "act", action: "slots" });
      case "coat":
        if (this.coatHook) return this.coatHook.use(s);
        return say("coat");
      case "knots":
        this.focus = null;
        return this.knotsHook?.use({ x: s.interior.x, z: s.interior.z });
      default:
        if (this.clubFx.interact(p, lay, s)) return;
        return say(p.kind);
    }
  }

  private barMenu(s: SimState, lay: InteriorLayout, kind: InteriorKind): void {
    const H = this.o.hooks;
    const st = lay.style ?? (kind === "club" ? "club" : "apres");
    const copy = lay.concept ? CLUB_COPY[lay.concept] : STYLE_COPY[st];
    const sub = kind === "hotel" ? "lobby bar" : "at the bar";
    return H.openCounter(
      lay.name,
      sub,
      styleMenu(lay.concept ? "club:" + lay.concept : st, hourOfDay(s)).filter((m) => m.kind === "item" || PARTY_ACTS.has(m.id)),
      this.pickLine((!lay.concept && linesOfTheDay(wx.season, hourOfDay(s), st)) || copy.line),
    );
  }

  private counterMenu(s: SimState, lay: InteriorLayout, kind: InteriorKind): void {
    const H = this.o.hooks;
    if (kind === "hotel")
      return H.openCounter(
        lay.name,
        "reception · ski storage",
        [...this.itemsMenu(["coffee", "water", "glogi"]), ...skiHireMenu(s, { xc: true })],
        '"Breakfast is 7–10, the sauna is on floor −1."',
      );
    if (kind === "rental")
      return H.openCounter(
        lay.name,
        "rental counter",
        [...skiHireMenu(s).filter((m) => m.kind === "action"), ...venueMenu("rental")],
        '"Boot size?" The teenager doesn\'t look up.',
      );
    if (kind === "shop") return H.openCounter(lay.name, "checkout", styleMenu("shop"), '"Bag? Points card? Salmiakki?"');
    const st = lay.style ?? (kind === "cafe" ? "cafe" : "lappish");
    const copy = STYLE_COPY[st];
    return H.openCounter(
      lay.name,
      copy.sub,
      styleMenu(st, hourOfDay(s)).filter((m) => m.kind === "item"),
      this.pickLine(linesOfTheDay(wx.season, hourOfDay(s), st) ?? copy.line),
    );
  }

  private fridgeMenu(lay: InteriorLayout, kind: InteriorKind): void {
    const H = this.o.hooks;
    if (kind === "sauna") return H.openCounter(lay.name, "beer cooler (honesty box)", styleMenu("sauna"), 'A sign: "Pay in the box. Veikko counts it."');
    if (lay.style === "fastfood" || lay.style === "kiosk")
      return H.openCounter(
        lay.name,
        "drinks fridge",
        this.itemsMenu(["patteri", "water", "beer", "lonkero", "cider"]),
        'A sticker says: "NO ALCOHOL AFTER 21 — (except, apparently, here)".',
      );
    return H.openCounter(lay.name, "fridges", this.itemsMenu(["beer", "lonkero", "water"]), "The fridge hums the song of its people.");
  }

  private sleepInBed(lay: InteriorLayout): void {
    const H = this.o.hooks;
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

  private useJukebox(kind: InteriorKind): void {
    const H = this.o.hooks;
    this.jukeIdx = (this.jukeIdx + 1) % JUKEBOX.length;
    const id = JUKEBOX[this.jukeIdx];
    audio.venueMusicGain = 0;
    this.music.play(id, kind === "cabin" ? 0.9 : 0.8);
    this.music.sfx("scratch");
    const nowMs = performance.now();
    this.jukeN = nowMs - this.jukeT < 20000 ? this.jukeN + 1 : 1;
    this.jukeT = nowMs;
    if (kind !== "cabin" && this.jukeN >= 4 && this.jukeN % 4 === 0)
      return H.toast(`Now playing “${STYLES[id].name}”. ${JUKE_QUIP[(this.jukeN / 4 - 1) % JUKE_QUIP.length]}`, "info");
    return H.toast(`Now playing “${STYLES[id].name}”.`, "good");
  }

  private useMosh(s: SimState): void {
    const H = this.o.hooks;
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

  private bandFrame(dt: number, s: SimState, e: Entry): void {
    if (e.lay.music !== "arena") {
      this.life.bandPlaying = false;
      this.life.breakS = -1;
      return;
    }
    const gig = gigOn(hourOfDay(s));
    const b = bandNow();
    this.life.bandPlaying = gig && b.playing;
    this.life.breakS = gig && !b.playing ? b.t : -1;
    if (!gig) {
      if (this.bandMode !== "off") {
        if (this.bandMode) {
          this.music.stop();
          if (season().christmasEve) this.bandSay('"It is Christmas Eve! We are going home to our mothers!"');
        }
        this.bandMode = "off";
        audio.venueMusicGain = 1;
      }
      return;
    }
    audio.venueMusicGain = 0;
    if (b.playing) {
      const m = "song:" + b.idx;
      if (this.bandMode !== m) {
        const fresh = this.bandMode === "break";
        this.bandMode = m;
        this.music.play(b.song.style, 1.25);
        if (fresh) this.bandSay(`"This one is called '${b.song.name}'! YKSI, KAKSI, KOLME, NELJÄ!"`);
        this.o.hooks.toast(`♪ "${b.song.name}" by ${BAND_NAME}`, "info");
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

  onPick(e: MenuEntry): void {
    if (this.cur && (e.id === "kippis" || e.id === "metri")) {
      audio.play("kippis", null, { gain: 0.9 });
      audio.play("cheer", null, { delay: 0.5, gain: 0.8 });
    }
    if (!this.cur || e.kind !== "item") return;
    const def = ITEMS[e.id as ItemId];
    if (def && (def.intox ?? 0) > 0 && !SIPS[e.id as ItemId]) this.hasCup = 40;
  }

  private startAnim(kind: string, dur: number): void {
    this.anim.kind = kind;
    this.anim.t = 0;
    this.anim.dur = dur;
  }

  set playerOverlay(fn: ((p: Pose) => void) | null) {
    this.life.pOverlay = fn;
  }

  set playerHand(fn: ((p: Pose, yaw: number, turn: boolean) => void) | null) {
    this.life.pHand = fn;
  }

  get holdsCup(): boolean {
    return this.hasCup > 0;
  }

  get playerAnim(): string {
    return this.anim.kind;
  }

  set playerHold(fn: ((p: Pose) => void) | null) {
    this.life.pHold = fn;
  }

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

  /** `typed`: the words are in the chat log too, so they need no caption. */
  chatBubble(id: number, nick: string, text: string, self: boolean, typed = false): boolean {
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
        caption: !typed,
        speaker: id,
        follow: () => (this.cur === room && this.roomGeneration === roomGeneration ? pos.copy(this.lastLocalHead) : null),
      });
      return true;
    }
    for (const r of this.remotes()) {
      if (r.id !== id || r.muted || !heardIn(r, room)) continue;
      const figure = this.remotePoses.get(id);
      if (!figure || r.cur?.interior !== room) {
        this.pendingRemoteChat.push({ id, remote: r, nick, text, typed, room, generation: roomGeneration });
        if (this.pendingRemoteChat.length > 8) this.pendingRemoteChat.shift();
        continue;
      }
      const pos = figure.tag.position.clone();
      this.bubbles.say(text, pos, {
        who: nick,
        seconds: 5,
        worldBubble: true,
        caption: !typed,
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

  frame(dt: number, s: SimState, rig: CameraRig, clock: number, camera: THREE.PerspectiveCamera): boolean {
    const it = s.interior ?? null;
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
    if (it && this.cur !== it.id && !this.pending && this.entry(it.id)) {
      if (this.buildFn) this.activate(it.id, s, rig);
      else this.keepLoading();
    }
    if (!it && this.cur) this.deactivate(rig, s);
    if (!it || !this.cur) return false;
    const e = this.entry(this.cur)!;
    const b = this.built.get(this.cur)!;
    this.o.outdoorBubbles?.clear();

    this.t += dt;
    const t = this.t;
    if (this.anim.kind) {
      // held in the water (the pose is submerged before 2.6 s), then it plays on out of the hole
      const animBefore = this.anim.t;
      this.anim.t = this.plungeHold && this.anim.kind === "plunge" ? Math.min(this.anim.t + dt, 2.2) : this.anim.t + dt;
      if (this.anim.kind === "plunge" && animBefore < PLUNGE_SPLASH_S && this.anim.t >= PLUNGE_SPLASH_S) this.avantoWater?.splash();
      if (this.anim.t > this.anim.dur) this.anim.kind = "";
    }
    if (this.hasCup > 0) this.hasCup -= dt;
    this.hourT -= dt;
    if (this.hourT <= 0) {
      this.hourT = 0.5;
      this.syncPlayers(s, e.lay);
      this.life.setHour(hourOfDay(s));
    }
    this.bandFrame(dt, s, e);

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
    const seat = it.seat >= 0 ? e.lay.seats[it.seat] : null;
    if (seat) this.lastSeat = seat;
    const near = this.lastSeat;
    const floorY = e.col.floorAt(it.x, it.z);
    if (near?.type === "bed" && seat) this.settle.reset();
    else if (this.settle.step(dt, !!seat, it.x, it.z, it.yaw, SIT_REACH) && near) {
      const { at } = this.settle;
      fp.x = at.x;
      fp.z = at.z;
      fp.yaw = at.yaw;
      fp.y = floorY + (near.y - floorY) * this.settle.k;
    }
    this.life.pSettle = this.settle.active ? this.settle : null;
    this.life.pSettleSeat = near;

    const inDoorway = inExitZone(e.col, it.x, it.z);
    if (inDoorway && !this.inDoorway && it.seat < 0 && !s.brawl?.eject) this.exit();
    this.inDoorway = inDoorway;

    const mBar = audio.musicBar();
    this.musicIdle = mBar !== this.musicBar0 ? 0 : this.musicIdle + dt;
    this.musicBar0 = mBar;
    const live = this.musicIdle < 0.5 && this.music.currentId !== "sauna";
    const calm = calmMotion();
    const songBar = live && Number.isFinite(mBar) && mBar >= 0 ? mBar : (clock * SILENT_BPM) / 240; // never negative / NaN (count-ins)
    const kick = this.lampPulse.level(live ? audio.musicBeat() : Math.max(0, 1 - (((clock * SILENT_BPM) / 60) % 1) * 5), dt);
    const bar = calm ? clock / CALM_BAR_S : songBar;
    const beat = calm ? CALM_PULSE : kick;
    const pace = calm ? CALM_PACE : 1;
    const gig = gigOn(hourOfDay(s));
    for (const a of b.anims) a({ t, lampT: t * pace, dt, x: fp.x, z: fp.z, beat, bar, songBar, gig });
    if (e.lay.concept) this.clubFx.frame(dt, e.lay, b, hourOfDay(s), Math.floor(s.time / 1440));
    const house = e.lay.concept ? 1 - this.clubFx.house * 0.7 : 1;
    const still = e.lay.music === "arena" && !gig;
    lampFrame(b.lights, t, dt, still ? CALM_PULSE : beat, bar, house, still ? 0 : pace);
    this.swingDoors(dt, b, e.lay);
    this.inSauna = inSaunaRoom(e.lay, fp.x, fp.z);
    this.updateSteam(dt);
    this.avantoWater?.update(dt);

    try {
      this.fight.update(dt, s, this.life.activeSpots);
    } catch (err) {
      // a bar-fight bug must not stop the frame (the screen froze: nothing after this point drew)
      if (!this.fightErr) console.error("[barfight]", err);
      this.fightErr = true;
    }
    if (!seat && !this.settle.active) this.life.passBy(fp.x, fp.z);
    for (const rp of this.remotePoses.values()) if (rp.tag.visible) this.life.passBy(rp.x, rp.z);
    const steps = this.danceClock.tick(songBar, dt, (live && audio.musicBpm()) || SILENT_BPM, live ? handsUp(songBar) : 0);
    this.life.update(t, beat, steps, this.danceClock.up);
    const p = s.player;
    const pl = this.o.playerLook?.();
    if (pl) this.life.pLook = pl;
    const bare = undressedAt(e.lay, fp.x, fp.z);
    this.life.pBare = bare;
    this.life.pHidden = !!this.watchCam;
    const hole = e.lay.kind === "sauna" ? e.lay.props.find((q) => q.t === "iceHole") : undefined;
    this.life.pPlungeAt = hole ? { x: hole.x, z: hole.z } : null;
    this.life.updatePlayer(
      fp.x,
      fp.y,
      fp.z,
      fp.yaw,
      p.speed,
      p.walkPhase,
      seat,
      s.stats.intox,
      clock,
      beat,
      steps,
      this.anim.kind,
      this.anim.t,
      this.hasCup > 0 || !!s.carry?.hand,
    );
    this.lastLocal.x = fp.x;
    this.lastLocal.y = this.settle.active ? floorY : seat ? fp.y - seat.y : fp.y;
    this.lastLocal.z = fp.z;
    this.lastLocalHead.copy(this.life.pHead);
    this.updateRemotes(dt, clock, steps, e);
    this.flushRemoteChat();
    if (this.afterDraw.length) {
      const f = this.figs;
      f.length = 0;
      const d = this.life.pDrawn;
      if (!this.life.pHidden && this.life.playerBatch.group.visible)
        f.push({
          id: -1,
          x: d.x,
          y: d.y,
          z: d.z,
          yaw: d.yaw,
          pose: this.life.playerPose,
          look: bare ? bareLook(this.life.pLook) : this.life.pLook,
          flags: 0,
          bare,
        });
      for (const [id, rp] of this.remotePoses)
        if (rp.tag.visible) f.push({ id, x: rp.x, y: rp.y, z: rp.z, yaw: rp.yaw, pose: rp.pose, look: rp.look, flags: rp.flags, bare: !!rp.look.bare });
      for (const draw of this.afterDraw) draw(f);
    }

    if (!seat) rig.follow(fp.yaw, fp.x, fp.z, dt);
    this.placeCamera(dt, rig, camera, e, this.eyeHeight(seat), s.stats.intox, clock);
    this.watchCam?.(camera);
    this.bar.frame(dt, s, camera, rig);
    this.nameRemotes(dt, camera);
    this.life.see(camera, e.col);
    this.remoteBatch.cam.setFromMatrixPosition(camera.matrixWorld);
    this.remoteBatch.liteR2 = fullBodyRange() ** 2;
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
        !heardIn(pending.remote, pending.room)
      ) {
        this.pendingRemoteChat.splice(i, 1);
        i--;
        continue;
      }
      if (!figure || pending.remote.cur?.interior !== pending.room) continue;
      this.pendingRemoteChat.splice(i, 1);
      i--;
      const pos = figure.tag.position.clone();
      this.bubbles.say(pending.text, pos, {
        who: pending.nick,
        seconds: 5,
        worldBubble: true,
        caption: !pending.typed,
        speaker: pending.id,
        follow: () => (this.remotePoses.get(pending.id) === figure && this.roomGeneration === pending.generation ? pos.copy(figure.tag.position) : null),
      });
    }
  }

  private eyeHeight(seat: Seat | null): number {
    if (this.settle.active && this.lastSeat) return this.fp.y + 1.5 - 0.65 * this.settle.k;
    if (!seat) return this.fp.y + 1.5;
    return this.fp.y + (seat.type === "bed" ? 0.6 : 0.85);
  }

  private camRoom: CameraRoom | null = null;

  private cameraIn(e: Entry, x: number, y: number, z: number): boolean {
    return y > e.col.ceilingAt(x, z) - 0.2 || !!this.camRoom?.taken(x, y, z) || this.life.inGuest(x, y, z);
  }

  /** Whether the camera would be in something at `d` metres from the player. */
  private cameraTaken(e: Entry, d: number, sx: number, sy: number, sz: number, ceil: number): boolean {
    const x = this.camTgt.x + sx * d,
      z = this.camTgt.z + sz * d;
    return this.cameraIn(e, x, Math.max(overHead(this.camTgt.y, sy, d, ceil), e.col.floorAt(x, z) + 0.35), z);
  }

  private camDist = 0;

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
    const full = dist;
    let past = 0;
    for (let i = 1; i <= 12; i++) {
      const d = (dist * i) / 12;
      const x = tgt.x + sx * d,
        z = tgt.z + sz * d;
      if (!e.col.open(x, z, 0.16)) {
        dist = Math.max(CAMERA_NEAREST_M, d - dist / 12);
        break;
      }
    }
    if (this.camRoom) dist = this.camRoom.sightTo(tgt.x, tgt.y, tgt.z, sx, sy, sz, dist);
    let clear = false;
    for (let i = 0, d = dist; !clear && i < 14 && d >= CAMERA_NEAREST_M; i++, d -= CAMERA_STEP_M) {
      clear = !this.cameraTaken(e, d, sx, sy, sz, ceil);
      if (clear) dist = d;
    }
    if (!clear) dist = Math.min(dist, CAMERA_NEAREST_M);
    if (!this.snapCam && dist > this.camDist) {
      let d = this.camDist + (dist - this.camDist) * (1 - Math.exp(-CAMERA_BACK_RATE * dt));
      while (d < dist && this.cameraTaken(e, d, sx, sy, sz, ceil)) d += 0.1;
      dist = Math.min(d, dist);
    }
    this.camDist = dist;
    if (dist < full) past = pastHead(dist) * Math.cos(pitch);
    let cx = tgt.x + sx * dist,
      cy = overHead(tgt.y, sy, dist, ceil),
      cz = tgt.z + sz * dist;
    const floor = e.col.floorAt(cx, cz) + 0.35;
    if (cy < floor) cy = floor;
    const dr = swayOn() ? intox / 100 : 0;
    if (dr > 0.15) {
      const a = (dr - 0.15) * 0.4;
      cx += Math.sin(time * 0.9) * a;
      cy += Math.sin(time * 1.3 + 1) * a * 0.3;
      cz += Math.cos(time * 0.7) * a;
    }
    if (this.snapCam) {
      this.camPos.set(cx, cy, cz);
      this.camPast = past;
      this.snapCam = false;
    } else {
      const k = 1 - Math.exp(-(this.camPos.distanceTo(tgt) > Math.max(dist, 1) + 0.1 ? 30 : 14) * dt);
      this.camPos.x += (cx - this.camPos.x) * k;
      this.camPos.y += (cy - this.camPos.y) * k;
      this.camPos.z += (cz - this.camPos.z) * k;
      this.camPast += (past - this.camPast) * k;
    }
    camera.position.copy(this.camPos);
    tgt.x -= Math.sin(rig.yaw) * this.camPast;
    tgt.z -= Math.cos(rig.yaw) * this.camPast;
    camera.lookAt(tgt);
    if (dr > 0.1) camera.rotateZ((Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4) * (dr - 0.1) * 0.25);
  }

  private syncPlayers(s: SimState, lay: InteriorLayout): void {
    const L = this.life;
    L.playerSeats.clear();
    let n = 1;
    if (s.interior && s.interior.seat >= 0) L.playerSeats.add(s.interior.seat);
    const self = this.selfId();
    const seat = s.interior?.seat ?? -1;
    const mine = seat >= 0 && lay.seats[seat]?.type !== "bed" ? seat : -1;
    let friend = -1;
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
      if (bi < 0) continue;
      L.playerSeats.add(bi);
      if (bi === mine && !r.muted && (friend < 0 || r.id < friend)) friend = r.id;
    }
    L.players = n;
    if (this.sharedSeat.givesWay(this.t, self, friend)) this.o.hooks.push({ type: "sit", seat: -1 });
  }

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
      if (was > 0 && d.open === 0) this.music.sfx("door");
      const k = d.open;
      const ease = k * k * (3 - 2 * k);
      d.pivot.rotation.y = (d.pivot.userData.base as number) + (d.full - (d.pivot.userData.base as number)) * ease;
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

  private updateRemotes(dt: number, time: number, steps: number, { lay, col }: Pick<Entry, "lay" | "col">): void {
    const rb = this.remoteBatch;
    rb.begin();
    const hole = lay.kind === "sauna" ? lay.props.find((q) => q.t === "iceHole") : undefined;
    const seen = new Set<number>();
    for (const r of this.remotes()) {
      const c = r.cur;
      if (!c || c.interior !== this.cur) continue;
      seen.add(r.id);
      let aside = 0;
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
          flags: c.flags,
          talking: false,
          hidden: false,
          name: newNameBox(),
          shown: 1,
          aside: 0,
          sitter: new RoomSitter(),
        };
        this.remotePoses.set(r.id, rp);
        this.scene.add(rp.tag);
      }
      const p = rp.pose;
      let y = c.y;
      const drunk = c.intox / 100;
      const idle = c.flags & NF.cup ? 1 : drunk > 0.4 ? 3 : 5;
      const { sitter } = rp;
      if (c.flags & AT_ONCE) sitter.reset();
      const sitting = !(c.flags & (NF.dance | NF.sing)) && sitter.step(dt, (c.flags & NF.seated) !== 0, c, lay.seats, col);
      const spot = sitting ? sitter.at : c;
      const { yaw } = spot;
      if (c.flags & NF.dance) {
        dancePose(p, steps, r.id * 0.37, OWN_DANCES[Math.floor(time / 3) % 3]);
        aside = danceSway() * r.look.scale;
      } else if (c.flags & NF.sing) {
        singPose(p, steps, r.id * 0.37, 0, r.look.bulk);
      } else if (sitting) {
        sitter.pose(p, time, r.id, idle, (c.flags & NF.cup) !== 0, r.look);
        y = sitter.at.y;
      } else if (c.speed > 0.25) {
        rp.phase = (rp.phase + stridePhase(dt * c.speed, c.speed)) % (Math.PI * 200);
        walkPose(p, rp.phase, c.speed);
      } else {
        idlePose(p, time, idle, r.id);
      }
      aside = rp.aside = c.flags & NF.dance ? aside : rp.aside * (1 - POSE_EASE);
      let cx = spot.x + Math.cos(yaw) * aside,
        cz = spot.z - Math.sin(yaw) * aside;
      if (c.flags & NF.plunge) {
        y -= 1.1;
        if (hole && Math.hypot(hole.x - c.x, hole.z - c.z) < 3.5) {
          if (!(rp.flags & NF.plunge)) this.avantoWater?.splash();
          cx = hole.x;
          cz = hole.z;
          y = c.y - 1.25;
        }
      }
      const look = undressedAt(lay, c.x, c.z) ? bareLook(r.look) : r.look;
      drunkOverlay(p, Math.max(0, drunk - 0.2) * 1.2, time, r.id);
      const busy = (c.flags & (NF.seated | NF.dance | NF.sing | NF.sleep | NF.plunge)) !== 0;
      if (!busy && !(c.flags & NF.cup) && weaponFromBits(c.flags).id) carryPose(p);
      if (!busy) remoteEmote(r.id, c.flags, p, 0, (c.flags & NF.cup) !== 0);
      if (!busy) remoteSkiPose(r.id, p, time, look.scale, look.bulk);
      if (!(c.flags & NF.sing)) clearHeld(p);
      if (remoteHands.pose) {
        const g = INDOOR_GATE;
        g.mode = "inside";
        g.speed = c.speed;
        g.down = (c.flags & 32768) !== 0;
        g.fighting = (c.flags & (8192 | 16384)) !== 0;
        g.busy = (c.flags & (NF.dance | NF.sing | NF.sleep | NF.plunge | 32)) !== 0;
        g.yaw = yaw;
        g.turn = !(c.flags & NF.seated) && c.speed <= 0.25;
        g.armed = !!weaponFromBits(c.flags).id;
        g.cup = (c.flags & NF.cup) !== 0;
        remoteHands.pose(r.id, p, g);
      }
      if (c.flags & NF.seated) this.life.remoteGame?.(r.id, p);
      if (c.flags & (32 | 8192 | 16384 | 32768 | 2 | 4 | 64)) this.fight.remoteHook(c.flags, p, time, r.id);
      sitter.ease(p, dt);
      const hidden = this.life.inTheWay?.(c.x, c.z) ?? false;
      if (c.flags & 32) {
        const k = (rp.carrier ??= { pose: newPose(), phase: 0, x: c.x, z: c.z });
        const step = Math.min(0.5, Math.hypot(c.x - k.x, c.z - k.z));
        k.x = c.x;
        k.z = c.z;
        k.phase = (k.phase + stridePhase(step, 2.4)) % (Math.PI * 200);
        if (step > 0.002) walkPose(k.pose, k.phase, 2.4);
        else idlePose(k.pose, time, 2, r.id);
        k.pose.shL = k.pose.shR = 2.6;
        k.pose.elbowL = k.pose.elbowR = 1.2;
        if (!hidden) rb.add(c.x, c.y, c.z, c.yaw + Math.PI, k.pose, (BOUNCER_LOOK ??= toLook([0x1c1f26, 0x15171c, 0x111111, 0x111111, 0x2a2a2a, 3, 0])), 0);
        cx += Math.sin(c.yaw) * 0.25;
        cz += Math.cos(c.yaw) * 0.25;
      } else if (rp.carrier) rp.carrier = undefined;
      if (hidden) rp.tag.position.set(cx, y + 2, cz);
      else rb.add(cx, y, cz, yaw, p, look, 0, rp.tag.position);
      rp.x = cx;
      rp.y = y;
      rp.z = cz;
      rp.yaw = yaw;
      rp.look = look;
      rp.flags = c.flags;
      const h = nameHeight(this.camPos.distanceTo(rp.tag.position), 0.13, 0.045, 0.45);
      rp.tag.scale.set(h * 4, h, 1);
      rp.tag.visible = !hidden && !r.muted;
      rp.hidden = hidden || !!r.muted;
      rp.talking = r.talking ?? false;
    }
    rb.end();
    this.dropRemotes(seen);
    void this.headPos;
  }

  private nameRemotes(dt: number, camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    const view = camera.matrixWorldInverse;
    const projection = camera.projectionMatrix;
    let named = 0;
    for (const rp of this.remotePoses.values()) {
      const { tag, name } = rp;
      const plate = tag.userData.plate as number;
      if (rp.hidden || !placeName(name, tag.position, tag.scale.x, tag.scale.y, plate, PLATE_ROWS, view, projection)) continue;
      name.keep = rp.talking;
      name.rank = nameRank(camera.position.distanceTo(tag.position), name.shown, rp.talking);
      this.names[named++] = name;
    }
    thinNames(this.names, named);
    const k = 1 - Math.exp(-NAME_FADE * dt);
    for (const rp of this.remotePoses.values()) {
      rp.shown += ((rp.name.shown ? 1 : 0) - rp.shown) * k;
      rp.tag.material.opacity = rp.shown;
      rp.tag.visible = !rp.hidden && rp.shown > 0.02;
    }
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

  private setupAvantoWater(lay: InteriorLayout): void {
    this.avantoWater?.dispose();
    this.avantoWater = null;
    const hole = lay.kind === "sauna" ? lay.props.find((q) => q.t === "iceHole") : undefined;
    if (!hole) return;
    const lantern = lay.props.find((q) => q.t === "lantern" && Math.hypot(q.x - hole.x, q.z - hole.z) < 3);
    const lamp = new THREE.Vector3(lantern?.x ?? hole.x + 1.3, 1.2, lantern?.z ?? hole.z - 1);
    this.avantoWater = new AvantoWater(this.scene, hole.x, hole.z, (hole.w ?? 2) / 2, (hole.d ?? 1.4) / 2, lamp);
  }

  private setupSteam(lay: InteriorLayout): void {
    if (this.steam) {
      this.steam.removeFromParent();
      this.steam.geometry.dispose();
      const m = this.steam.material as THREE.PointsMaterial;
      m.map?.dispose();
      m.dispose();
      this.steam = null;
    }
    this.steamT = 0;
    this.steam = makeSteam(lay);
    if (this.steam) this.scene.add(this.steam);
  }
  /** Water on the stove of the room the player is in, thrown by them or by a friend. */
  loyly(): void {
    if (!this.steam) return;
    this.steamT = STEAM_S;
    audio.play("hiss", null, { gain: this.inSauna ? 0.9 : 0.35 });
  }
  puffSteam(seconds: number): void {
    this.steamT = Math.max(this.steamT, Math.min(STEAM_S, seconds));
  }
  private updateSteam(dt: number): void {
    const st = this.steam;
    if (!st) {
      this.fog.near = 500;
      this.fog.far = 1000;
      return;
    }
    this.steamT = Math.max(0, this.steamT - dt);
    const a = Math.min(1, this.steamT / 2);
    (st.material as THREE.PointsMaterial).opacity = 0.55 * a;
    steamFog(this.fog, this.inSauna ? a : 0);
    if (a > 0) driftSteam(st, this.t);
  }

  sendOut(spot: Spot): void {
    if (spot.seat !== undefined) this.life.makeRoom(spot.seat, this.t);
  }

  sayFrom(spot: Spot, who: string, text: string): void {
    this.bubbles.say(text, new THREE.Vector3(spot.x, this.lastLocal.y + 1.9, spot.z), { who, seconds: 3.4, worldBubble: true, speaker: spot });
  }

  get currentId(): string | null {
    return this.cur;
  }
  get npcCount(): number {
    return this.life.count;
  }
  get lifeView(): InteriorLife {
    return this.life;
  }
}

function polyArea(pts: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}
export function doorOnWall(
  pts: [number, number][],
  toward: [number, number],
  collide: (p: THREE.Vector3, r: number) => boolean,
): { door: [number, number]; yaw: number } {
  const c = centroid(pts);
  let ex = c[0],
    ez = c[1],
    el = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      b = pts[(i + 1) % pts.length];
    const mx = (a[0] + b[0]) / 2,
      mz = (a[1] + b[1]) / 2;
    const d = Math.hypot(mx - toward[0], mz - toward[1]);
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
    if (!collide(p, 0.5)) break;
  }
  return { door: [dx, dz], yaw: Math.atan2(-(ox / ol), -(oz / ol)) };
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
  sp.userData.plate = w / cv.width;
  sp.center.set(0.5, 0);
  sp.scale.set(1.6, 0.4, 1);
  sp.renderOrder = 999;
  return sp;
}
