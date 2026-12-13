/**
 * Quests: quest givers standing around Sirkka with a "!" over their heads, who speak their pitch on the prompt line
 * while the choice wheel offers Accept / Not now, a compact tracker under the intoxication bar, and a waypoint that
 * feeds the events beacon / edge arrow / minimap (EventSystem.questTarget). Solo quests: defs.ts.
 * Co-op quests over the multiplayer relay: coop.ts.
 *
 * Saved in an optional `quests` field on SimState (old saves simply lack it).
 *
 * main.ts wiring:
 *   const quests = new QuestSystem({ scene, world, npcs, events, net, hudRoot, mokkiDoor, choice, toast });
 *   (E at a giver / relay hand-off is a context action: src/player/actions.ts, PRIORITY.quest)
 *   quests.tick(state, dt)                           after the sim steps (before toasts are drained)
 *   quests.update(dt, state, camera, hidden)         after events.update (re-adds its map markers)
 */
import * as THREE from "three";
import { MARK, fadeBand, markerCtx, markerMode } from "../ui/markers";
import { day, type SimState } from "../sim";
import type { Choice, ChoiceWheel } from "../ui/choiceWheel";
import { shortLabel } from "../ui/choiceLayout";
import type { NpcSystem } from "../npc";
import type { World } from "../types";
import type { EventSystem } from "../events";
import { Actors, type Act, type Actor } from "../events/actors";
import { eventMarkers } from "../events/markers";
import { doorFront } from "../events/places";
import { livePos, STAR_AWAY } from "../events/rules";
import { audio } from "../audio";
import { PRIORITY, registerAction } from "../player/actions";
import { Coop, type CoopNet } from "./coop";
import {
  GIVERS,
  QUESTS,
  QUEST_BY_ID,
  type GiverId,
  type Pt2,
  type QCtx,
  type QuestDef,
  type QuestExtra,
  type QuestPlaces,
  type QuestRun,
  type Target,
} from "./defs";
import { QuestTracker } from "./ui";
import { spotTaken } from "../world/takenSpots";
import { weather } from "../render/weather";

const NEAREST_OFFERS = 2;

export interface QuestSave {
  v: 1;
  active: QuestRun[];
  done: Record<string, number>;
  total: number;
  focus: number;
}
type S = SimState & { quests?: QuestSave };

export function questsOf(s: SimState): QuestSave {
  const q = (s as S).quests;
  if (q && q.v === 1) return q;
  return ((s as S).quests = { v: 1, active: [], done: {}, total: 0, focus: 0 });
}

export interface ActiveRow {
  id: string;
  /** index in the active list, for track() */
  n: number;
  title: string;
  giver: string;
  step: number;
  steps: number;
  text: string;
  prog: string;
  handIn: boolean;
  tracked: boolean;
  /** where the current step leads, when it has a place */
  target: Target | null;
}
export interface OfferRow {
  id: string;
  title: string;
  giver: string;
  giverId: GiverId;
  /** where the giver stands now */
  x: number;
  z: number;
  pitch: string;
  money: number;
  dist: number;
}
/** The co-op quest you have joined: one at a time, shown after the solo ones. */
export interface CoopRow {
  title: string;
  giver: string;
  step: string;
  prog: string;
  /** the group, "you, Anna" */
  who: string;
  tracked: boolean;
}
export interface QuestLog {
  active: ActiveRow[];
  coop: CoopRow | null;
  offers: OfferRow[];
  done: number;
  total: number;
  max: number;
}

export interface QuestOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  events: EventSystem;
  hudRoot: HTMLElement;
  net?: CoopNet | null;
  mokkiDoor?: () => { x: number; z: number; yaw: number } | null;
  choice: ChoiceWheel;
  toast(text: string, kind?: "info" | "good" | "bad" | "drunk"): void;
}

/** A story layered on the quests (src/legend): which hidden quests it opens, and what the givers say about it. */
export interface QuestStory {
  /** whether a `story` quest is offered to this player now */
  open(s: SimState, def: QuestDef): boolean;
  /** the giver's greeting while they have an offer, in place of their usual hello */
  hello(s: SimState, giver: GiverId): string | null;
  /** a short tag for a quest's entry on the giver's wheel */
  tag(s: SimState, def: QuestDef): string | null;
  /** called once a quest is finished, before it is paid; returns a few words for the quest-complete toast */
  done(s: SimState, def: QuestDef): string;
  /** called when the player talks to a giver; returning true holds the giver's wheel until the story calls `open` */
  greet?(s: SimState, giver: GiverId, open: () => void): boolean;
}

interface GiverSpot {
  id: GiverId;
  x: number;
  z: number;
  yaw: number;
  actor: Actor | null;
  sprite: THREE.Sprite;
  mark: string;
  rx: number;
  rz: number;
}

const MAX_SOLO = 3;
const TALK_R = 3.2;
const GIVER_ROOM = 2;
const TAU = Math.PI * 2;
const yawOf = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

const texCache = new Map<string, THREE.Texture>();
function markTex(mark: string): THREE.Texture {
  let t = texCache.get(mark);
  if (t) return t;
  const css = getComputedStyle(document.documentElement);
  const v = (n: string, fb: string) => css.getPropertyValue(n).trim() || fb;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const col = mark === "?" ? v("--good", "#6fd3a3") : mark === "!" ? v("--sign", "#ff8a78") : v("--paper", "#ffffff");
  g.fillStyle = "rgba(35,42,51,0.55)";
  g.beginPath();
  g.arc(64, 64, 40, 0, TAU);
  g.fill();
  g.strokeStyle = col;
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = col;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const glyph = mark === "👥" ? "+" : mark;
  g.font = `600 54px ${v("--f-display", "system-ui, sans-serif")}`;
  g.fillText(glyph, 64, 68);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(mark, t);
  return t;
}

function makeDeer(): THREE.Group {
  const g = new THREE.Group();
  const brown = new THREE.MeshLambertMaterial({ color: "#6b5847" });
  const pale = new THREE.MeshLambertMaterial({ color: "#e2d8ca" });
  const dark = new THREE.MeshLambertMaterial({ color: "#3a2f27" });
  const ant = new THREE.MeshLambertMaterial({ color: "#8a7458" });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.85, 4, 10), brown);
  body.rotation.x = Math.PI / 2;
  body.position.y = 1.0;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 0.6, 8), pale);
  neck.position.set(0, 1.3, -0.55);
  neck.rotation.x = -0.75;
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.26, 3, 8), dark);
  head.rotation.x = Math.PI / 2 + 0.35;
  head.position.set(0, 1.55, -0.85);
  const legs: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-0.17, -0.42],
    [0.17, -0.42],
    [-0.17, 0.42],
    [0.17, 0.42],
  ]) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.85, 5), dark);
    l.geometry.translate(0, -0.42, 0);
    l.position.set(x, 0.85, z);
    legs.push(l);
  }
  const antlers = new THREE.Group();
  for (const s of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.55, 5), ant);
    beam.geometry.translate(0, 0.27, 0);
    beam.rotation.set(0.5, 0, s * -0.55);
    beam.position.set(s * 0.06, 1.68, -0.78);
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.25, 4), ant);
    tine.geometry.translate(0, 0.12, 0);
    tine.rotation.set(-0.4, 0, s * -0.9);
    tine.position.set(s * 0.2, 1.9, -0.7);
    antlers.add(beam, tine);
  }
  const halter = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 6, 12), new THREE.MeshBasicMaterial({ color: "#ff3b3b" }));
  halter.position.set(0, 1.42, -0.68);
  halter.rotation.x = 0.8;
  g.add(body, neck, head, antlers, halter, ...legs);
  g.userData.legs = legs;
  g.name = "quest-reindeer";
  return g;
}

function makeBoot(): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.MeshLambertMaterial({ color: "#e8402a" });
  const sole = new THREE.MeshLambertMaterial({ color: "#222" });
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.24), shell);
  leg.position.y = 0.2;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.38), shell);
  foot.position.set(0, 0.06, -0.08);
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.4), sole);
  s.position.set(0, 0, -0.08);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 6, 24), new THREE.MeshBasicMaterial({ color: "#ffd21a" }));
  ring.rotation.x = Math.PI / 2;
  g.add(leg, foot, s, ring);
  g.scale.setScalar(1.6);
  g.name = "quest-boot";
  return g;
}

export class QuestSystem {
  readonly places: QuestPlaces;
  readonly coop: Coop;
  /** extra sections features add to the phone's Quests app, as escaped HTML */
  readonly sections: ((s: SimState) => string)[] = [];
  /** set by a story feature that layers arcs over the quests; null while none is on */
  story: QuestStory | null = null;
  /** an action a story asks a giver to play in place of their usual one */
  readonly giverActs = new Map<GiverId, Act>();
  /** extra people a story stands in the world for a moment, drawn like quest extras but facing `yaw` */
  readonly cast: (QuestExtra & { yaw: number })[] = [];
  /** hides the givers' markers and the quest waypoint while a story owns the screen */
  quiet = false;
  private givers: GiverSpot[] = [];
  private actors = new Actors();
  private tracker: QuestTracker;
  private deer: THREE.Group;
  private boot: THREE.Group;
  private plates: DOMRect[] = [];
  private group = new THREE.Group();
  private state: SimState | null = null;
  private ctx: QCtx;
  private v = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private hudT = 0;
  private time = 0;
  private last = {
    x: 0,
    z: 0,
    mode: "",
    today: -1,
    pday: 0,
    plunge: -1,
    contest: false,
    money: 0,
    selfies: -1,
    blackout: false,
    flip: null as number | null,
    init: false,
  };

  constructor(private o: QuestOptions) {
    const w = o.world;
    const f = w.features;
    const sp = (id: string) => f.spawns.find((q) => q.id === id);
    const village = sp("village") ?? f.spawns[0] ?? { x: 0, z: 0 };
    const front = sp("frontslope") ?? village;
    const summit = sp("summit") ?? { x: 554, z: 626 };
    const nearestVenue = (kinds: string[], x: number, z: number, max = 1e9) => {
      let best: (typeof f.venues)[number] | null = null,
        bd = max;
      for (const v of f.venues) {
        if (!kinds.includes(v.kind)) continue;
        const d = d2(v.door[0], v.door[1], x, z);
        if (d < bd) {
          bd = d;
          best = v;
        }
      }
      return best;
    };
    const door = (v: (typeof f.venues)[number] | null) => (v ? { x: v.door[0], z: v.door[1], id: v.id } : null);
    let gond: Pt2 = { x: front.x + 50, z: front.z };
    let gd = 1e9;
    for (const l of f.lifts) {
      if (l.type !== "gondola") continue;
      const d = d2(l.points[0][0], l.points[0][1], front.x, front.z);
      if (d < gd) {
        gd = d;
        gond = { x: l.points[0][0], z: l.points[0][1] };
      }
    }
    const black = new Set<string>();
    let blackTop: Pt2 | null = null,
      bestLen = 0;
    for (const p of f.pistes) {
      if (p.type !== "downhill" || (p.difficulty !== "advanced" && p.difficulty !== "expert")) continue;
      black.add(p.id);
      if (p.area || p.points.length < 2) continue;
      let len = 0;
      for (let i = 1; i < p.points.length; i++) len += d2(p.points[i][0], p.points[i][1], p.points[i - 1][0], p.points[i - 1][1]);
      if (len > bestLen) {
        bestLen = len;
        const a = p.points[0],
          b = p.points[p.points.length - 1];
        const top = w.heightAt(a[0], a[1]) >= w.heightAt(b[0], b[1]) ? a : b;
        blackTop = { x: top[0], z: top[1] };
      }
    }
    const P = o.events.places;
    const bars = f.venues
      .filter((v) => v.kind === "bar")
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((v) => ({ x: v.door[0], z: v.door[1], id: v.id }));
    let gondTop: Pt2 = summit;
    gd = 1e9;
    for (const l of f.lifts) {
      if (l.type !== "gondola") continue;
      const d = d2(l.points[0][0], l.points[0][1], gond.x, gond.z);
      if (d < gd) {
        gd = d;
        const e = l.points[l.points.length - 1];
        gondTop = { x: e[0], z: e[1] };
      }
    }
    const park = f.pistes.find((q) => q.type === "snow_park" && q.points.length);
    const funPark = park
      ? { x: park.points.reduce((a, q) => a + q[0], 0) / park.points.length, z: park.points.reduce((a, q) => a + q[1], 0) / park.points.length }
      : null;
    this.places = {
      bars,
      gondolaTop: gondTop,
      funPark,
      village: { x: village.x, z: village.z },
      gondola: gond,
      summit: { x: summit.x, z: summit.z },
      summitCafe: door(nearestVenue(["cafe", "restaurant"], summit.x, summit.z, 400)),
      shop: door(nearestVenue(["shop"], village.x, village.z)),
      sauna: door(nearestVenue(["sauna"], village.x, village.z)),
      frontBase: { x: front.x, z: front.z },
      areena: P.arena ? { x: P.arena.door[0], z: P.arena.door[1] } : null,
      blackTop,
      blackPistes: black,
    };

    /** Out of buildings and a few metres off roads (snowploughs and taxis bury people standing in the street), and
     * clear of placed things (a kick sled at her feet takes E from the giver). */
    const nearRoad = (x: number, z: number) =>
      w.isOnRoad(x, z) || [0, 1, 2, 3, 4, 5].some((i) => w.isOnRoad(x + Math.cos(i * 1.05) * 3.5, z + Math.sin(i * 1.05) * 3.5));
    const nudge = (x: number, z: number): Pt2 => {
      let fallback: Pt2 | null = null;
      for (let ring = 0; ring < 7; ring++) {
        for (let k = 0; k < (ring ? 8 : 1); k++) {
          const a = (k / 8) * TAU;
          this.v.set(x + Math.cos(a) * ring * 1.5, 0, z + Math.sin(a) * ring * 1.5);
          for (let i = 0; i < 4 && w.collide(this.v, 0.8); i++);
          fallback ??= { x: this.v.x, z: this.v.z };
          if (!nearRoad(this.v.x, this.v.z) && !spotTaken(this.v.x, this.v.z, GIVER_ROOM)) return { x: this.v.x, z: this.v.z };
        }
      }
      return fallback!;
    };
    const atDoor = (v: (typeof f.venues)[number] | null, out: number, side: number, fb: Pt2): { x: number; z: number; yaw: number } => {
      if (!v) return { ...nudge(fb.x, fb.z), yaw: 0 };
      const [fx, fz] = doorFront(v, out);
      const ox = v.door[0] - v.x,
        oz = v.door[1] - v.z;
      const l = Math.hypot(ox, oz) || 1;
      const p = nudge(fx - (oz / l) * side, fz + (ox / l) * side);
      return { ...p, yaw: yawOf(ox, oz) };
    };
    const spots: Record<GiverId, { x: number; z: number; yaw: number }> = {
      bartender: atDoor(nearestVenue(["bar"], front.x, front.z), 3.5, 2.5, front),
      reception: atDoor(nearestVenue(["hotel"], village.x, village.z), 3, 3.5, village),
      tourist: { ...nudge(P.square[0] + 9, P.square[1] - 6), yaw: 0.6 },
      sculptor: { ...nudge(P.square[0] - 10, P.square[1] + 8), yaw: 2.4 },
      herder: { ...nudge(P.field.stand[0] + 4, P.field.stand[1] + 3), yaw: 1 },
      instructor: { ...nudge(front.x + (gond.x - front.x) * 0.4, front.z + (gond.z - front.z) * 0.4 + 4), yaw: yawOf(front.x - gond.x, front.z - gond.z) },
      teemu: { ...nudge(village.x + 30, village.z + 30), yaw: 0 },
      guide: { ...nudge(P.field.stand[0] - 18, P.field.stand[1] - 14), yaw: 2 },
    };
    const md = o.mokkiDoor?.();
    if (md)
      spots.teemu = {
        ...nudge(md.x - Math.sin(md.yaw) * 2.6 + Math.cos(md.yaw) * 1.2, md.z - Math.cos(md.yaw) * 2.6 - Math.sin(md.yaw) * 1.2),
        yaw: md.yaw + Math.PI,
      };
    for (const id of Object.keys(GIVERS) as GiverId[]) {
      const s = spots[id];
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: markTex("!"), depthTest: false, depthWrite: false, transparent: true, fog: false }));
      sprite.renderOrder = 49;
      this.group.add(sprite);
      this.givers.push({ id, x: s.x, z: s.z, yaw: s.yaw, actor: null, sprite, mark: "!", rx: s.x, rz: s.z });
    }
    this.deer = makeDeer();
    this.deer.visible = false;
    this.group.add(this.deer);
    this.boot = makeBoot();
    this.boot.visible = false;
    this.group.add(this.boot);
    this.group.name = "quests";
    o.scene.add(this.group);
    (o.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(this.actors.draw as (c: unknown) => void);
    this.actors.brawl = o.npcs.brawl;
    this.tracker = new QuestTracker(o.hudRoot);
    this.tracker.onClick = () => this.cycle();
    this.tracker.onQuit = () => this.quitFocused();

    const self = this;
    this.ctx = {
      get s() {
        if (!self.state) throw new Error("quest context used before a state is attached");
        return self.state;
      },
      set s(state) {
        self.state = state;
      },
      dt: 0,
      world: w,
      places: this.places,
      giver: (id) => this.giverHome(id),
      drinks: 0,
      moved: 0,
      crashed: false,
      landed: 0,
      plunged: false,
      contestWon: false,
      selfie: false,
      blackout: false,
      celebToday: false,
      celebPos: null,
      nearestBar() {
        const p = self.ctx.s.player;
        const v = nearestVenue(["bar"], p.x, p.z);
        return v ? { x: v.door[0], z: v.door[1] } : null;
      },
      toast: (t, k) => o.toast(t, k),
      sayAt: (x, z, text, who) => this.sayAt(x, z, text, who),
      follow: (r, speed, lost) => this.follow(r, speed, lost),
      aurora: 0,
      free: (x, z) => {
        this.v.set(x, 0, z);
        for (let i = 0; i < 4 && w.collide(this.v, 0.8); i++);
        return { x: this.v.x, z: this.v.z };
      },
    };

    this.coop = new Coop(o.net ?? null, {
      toast: (t, k) => o.toast(t, k),
      reward: (def, extra, bonus, members) => {
        const s = this.state;
        if (!s) return;
        const k = 1 + 0.15 * Math.max(0, members - def.coop!.min);
        this.reward(s, def, Math.round(def.reward.money * k) + bonus, Math.round(def.reward.fun * k) + bonus, extra);
      },
    });
    registerAction({ id: "quest", priority: PRIORITY.quest, label: (s) => this.label(s), run: (s) => this.interact(s) });
    if (location.search.includes("debug")) Object.assign(window, { __leviQuests: this });
  }

  shownMarks(out: Float32Array): number {
    let n = 0;
    for (const g of this.givers) {
      if (!g.sprite.visible || n * 2 + 1 >= out.length) continue;
      out[n * 2] = g.rx;
      out[n * 2 + 1] = g.rz;
      n++;
    }
    return n;
  }

  giverAt(id: GiverId): Pt2 | null {
    return this.givers.some((q) => q.id === id) ? this.giverHome(id) : null;
  }

  private giverHome(id: GiverId): Pt2 {
    const g = this.givers.find((q) => q.id === id)!;
    return { x: g.x, z: g.z };
  }

  private giverNow(id: GiverId, s: SimState): Pt2 {
    const r = questsOf(s).active.find((q) => QUEST_BY_ID.get(q.id)?.escort && QUEST_BY_ID.get(q.id)?.giver === id);
    return r ? { x: r.x, z: r.z } : this.giverHome(id);
  }

  private sayAt(x: number, z: number, text: string, who?: string): void {
    const y = this.o.world.heightAt(x, z) + 2.1;
    this.o.npcs.bubbles.say(text, new THREE.Vector3(x, y, z), { who, seconds: 3 });
  }

  private follow(r: QuestRun, speed: number, lost: string[]): boolean {
    const c = this.ctx;
    const s = c.s;
    const p = s.player;
    const outdoors = !s.interior && (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed");
    const dx = p.x - r.x,
      dz = p.z - r.z;
    const d = Math.hypot(dx, dz);
    r.t -= c.dt;
    if (!outdoors || d > 45) {
      r.k = 1;
      if (r.t <= 0 && d < 200) {
        r.t = 8;
        this.sayAt(r.x, r.z, lost[Math.floor(Math.random() * lost.length)]);
      }
      return false;
    }
    r.k = 0;
    const end = this.trailBase + this.trail.length;
    let cur = Math.max(this.trailBase, this.cursor.get(r) ?? end);
    if (d < 7) cur = end;
    while (cur < end) {
      const t = this.trail[cur - this.trailBase];
      if (d2(t.x, t.z, r.x, r.z) > 1.8) break;
      cur++;
    }
    this.cursor.set(r, cur);
    const tg = cur < end ? this.trail[cur - this.trailBase] : null;
    const tx = tg ? tg.x - r.x : dx,
      tz = tg ? tg.z - r.z : dz;
    const tl = Math.hypot(tx, tz) || 1;
    if (d > 3) {
      const v = Math.min(speed, (d - 3) * 1.6) * c.dt;
      r.x += (tx / tl) * Math.min(v, tg ? tl : v);
      r.z += (tz / tl) * Math.min(v, tg ? tl : v);
    }
    return true;
  }

  private trail: Pt2[] = [];
  private trailBase = 0;
  private cursor = new WeakMap<QuestRun, number>();
  private crumb(s: SimState, jumped: boolean): void {
    const p = s.player;
    if (jumped || s.interior) {
      this.trailBase += this.trail.length;
      this.trail.length = 0;
      return;
    }
    const l = this.trail[this.trail.length - 1];
    if (!l || d2(l.x, l.z, p.x, p.z) > 1.5) this.trail.push({ x: p.x, z: p.z });
    if (this.trail.length > 120) {
      this.trail.shift();
      this.trailBase++;
    }
  }

  tick(s: SimState, dt: number): void {
    this.state = s;
    const q = questsOf(s);
    const c = this.ctx;
    const L = this.last;
    const p = s.player;
    c.s = s;
    c.dt = dt;
    const pday = s.party?.day ?? 0;
    const today = s.party?.today ?? 0;
    const plunge = s.ice?.plungeSeq ?? 0;
    const selfies = ((s as SimState & { happenings?: { done: string[] } }).happenings?.done ?? []).filter((k) => k.endsWith(":selfie")).length;
    const contest = !!s.party?.contest;
    if (!L.init) {
      Object.assign(L, { x: p.x, z: p.z, mode: p.mode, today, pday, plunge, contest, money: s.stats.money, selfies, blackout: !!s.blackout, init: true });
    }
    c.drinks = pday !== L.pday ? today : Math.max(0, today - L.today);
    const mv = d2(p.x, p.z, L.x, L.z);
    c.moved = mv < 30 ? mv : 0;
    this.crumb(s, mv >= 30);
    c.crashed = p.mode === "crashed" && L.mode !== "crashed";
    c.landed = 0;
    if (p.trick) L.flip = p.trick.flip;
    else if (L.flip !== null) {
      if ((p.mode === "ski" || p.mode === "walk") && p.grounded) c.landed = L.flip > TAU * 0.75 ? 1 : L.flip < -TAU * 0.75 ? -1 : 0;
      L.flip = null;
    }
    c.plunged = plunge > L.plunge || s.events.some((e) => /avanto|ice hole/i.test(e.text));
    c.contestWon = L.contest && !contest && s.stats.money > L.money + 30;
    c.selfie = selfies > L.selfies;
    c.blackout = !!s.blackout && !L.blackout;
    c.aurora = weather.aurora;
    const h = this.o.events.rules.around(s.time).find((e) => e.kind === "celeb" && e.end > s.time && Math.floor(e.start / 1440) === Math.floor(s.time / 1440));
    c.celebToday = !!h;
    c.celebPos = null;
    if (h && s.time >= h.start && s.time < h.end) {
      const pos = livePos(this.o.events.places, h, s.time);
      const at = this.o.events.rules.starAt(h, pos);
      if (at !== STAR_AWAY) c.celebPos = { x: pos[0], z: pos[1] };
    }
    Object.assign(L, { x: p.x, z: p.z, mode: p.mode, today, pday, plunge, contest, money: s.stats.money, selfies, blackout: !!s.blackout });

    for (const r of [...q.active]) {
      const def = QUEST_BY_ID.get(r.id);
      if (!def) {
        q.active.splice(q.active.indexOf(r), 1);
        continue;
      }
      if (r.t > 0 && !def.escort && !def.deer) r.t = Math.max(0, r.t - dt);
      const res = def.tick?.(r, c);
      if (def.escort || def.deer) {
        this.v.set(r.x, 0, r.z);
        this.o.world.collide(this.v, 0.5);
        r.x = this.v.x;
        r.z = this.v.z;
      }
      if (res === "done") this.complete(s, r, def);
      else if (res === "fail") {
        q.active.splice(q.active.indexOf(r), 1);
        this.o.toast(`✗ Quest failed: ${def.title}`, "bad");
      }
    }
    this.coop.tick(s, c);
  }

  private reward(s: SimState, def: QuestDef, money: number, fun: number, extra: string): void {
    const q = questsOf(s);
    s.stats.money += money;
    s.stats.fun += fun;
    q.total++;
    q.done[def.id] = day(s);
    const story = this.story?.done(s, def) ?? "";
    this.o.toast(`✅ Quest complete: ${def.title}! ${def.done}${extra} +€${money}, +${fun} fun${story}`, "good");
    audio.play("jingle", null, { bus: "ui", gain: 0.7 });
    this.tracker.flash();
    const solo = QUESTS.filter((d) => !d.coop && !d.story);
    const soloDone = solo.filter((d) => q.done[d.id]).length;
    const coopDone = QUESTS.filter((d) => d.coop && q.done[d.id]).length;
    if (q.total === 1) this.o.toast("★ Odd-job hero: first quest done. Word gets around in a village this small.", "good");
    if (def.coop && coopDone === 1) this.o.toast("★ Better together: first co-op quest done!", "good");
    if (!def.coop && soloDone === solo.length && !q.done["__all"]) {
      q.done["__all"] = day(s);
      s.stats.fun += 50;
      this.o.toast(`★ Honorary Sirkka local: you've helped every single person in the village. +50 fun`, "good");
    }
  }

  private complete(s: SimState, r: QuestRun, def: QuestDef): void {
    const q = questsOf(s);
    const i = q.active.indexOf(r);
    if (i >= 0) q.active.splice(i, 1);
    const repeat = q.done[def.id] !== undefined;
    const k = repeat ? 0.5 : 1;
    this.reward(s, def, Math.round(def.reward.money * k), Math.round(def.reward.fun * k), repeat ? " (repeat: half pay)" : "");
    if (q.focus >= q.active.length) q.focus = 0;
  }

  /** The nearest giver with a quest to hand in, else with an offer. */
  nearestGiver(s: SimState): { id: string; name: string; x: number; z: number; ready: boolean } | null {
    const p = s.player;
    let best: { g: GiverSpot; ready: boolean; d: number } | null = null;
    for (const g of this.givers) {
      const ready = !!this.turnInReady(s, g.id);
      if (!ready && !QUESTS.some((d) => d.giver === g.id && !d.coop && this.available(s, d))) continue;
      const at = this.giverNow(g.id, s);
      const d = d2(at.x, at.z, p.x, p.z) - (ready ? 1e12 : 0);
      if (!best || d < best.d) best = { g, ready, d };
    }
    if (!best) return null;
    const at = this.giverNow(best.g.id, s);
    return { id: `quest:${best.g.id}`, name: GIVERS[best.g.id].name, x: at.x, z: at.z, ready: best.ready };
  }

  private nearGiver(s: SimState): GiverSpot | null {
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski")) return null;
    let best: GiverSpot | null = null,
      bd = TALK_R;
    for (const g of this.givers) {
      const at = this.giverNow(g.id, s);
      const d = d2(at.x, at.z, p.x, p.z);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  private turnInReady(s: SimState, giver: GiverId): QuestRun | null {
    for (const r of questsOf(s).active) {
      const def = QUEST_BY_ID.get(r.id);
      if (def && def.giver === giver && def.turnIn !== undefined && r.step === def.turnIn) return r;
    }
    return null;
  }

  private available(s: SimState, def: QuestDef): boolean {
    const q = questsOf(s);
    if (def.story && !this.story?.open(s, def)) return false;
    if (def.coop) return true;
    if (q.active.some((r) => r.id === def.id)) return false;
    return q.done[def.id] === undefined || q.done[def.id] < day(s);
  }

  label(s: SimState): string | null {
    const t = this.coop.passTarget(s);
    if (t) return `Pass the baton to ${escapeText(t.nick)} 🏃`;
    const g = this.nearGiver(s);
    if (!g) return null;
    const gv = GIVERS[g.id];
    return `Talk to ${escapeText(gv.label)}${this.turnInReady(s, g.id) ? " · hand in quest" : ""}`;
  }

  interact(s: SimState): boolean {
    if (this.o.choice.isOpen) return false;
    if (this.coop.passTarget(s)) return this.coop.pass(s);
    const g = this.nearGiver(s);
    if (!g) return false;
    this.state = s;
    this.ctx.s = s;
    const r = this.turnInReady(s, g.id);
    if (r) {
      const def = QUEST_BY_ID.get(r.id)!;
      const line = def.onTurnIn?.(r, this.ctx) ?? "";
      const at = this.giverNow(g.id, s);
      if (line) this.sayAt(at.x, at.z, line, GIVERS[g.id].name);
      this.complete(s, r, def);
      return true;
    }
    if (this.story?.greet?.(s, g.id, () => this.openMain(this.state ?? s, g.id))) return true;
    this.openMain(s, g.id);
    return true;
  }

  private openMain(s: SimState, id: GiverId): void {
    const gv = GIVERS[id];
    const q = questsOf(s);
    const entries: Choice[] = [];
    for (const grp of this.coop.joinable(id)) {
      const host = grp.nicks.get(grp.host) ?? "someone";
      entries.push({
        id: `join:${grp.key}`,
        label: shortLabel(`Join ${host}`),
        full: `Join ${host}'s '${grp.def.title}'`,
        sub: `co-op · ${grp.members.length}/${grp.def.coop!.min}+`,
      });
    }
    const mine = this.coop.mine();
    for (const def of QUESTS) {
      if (def.giver !== id) continue;
      if (def.coop) {
        if (def.story && !this.story?.open(s, def)) continue;
        if (mine?.qid === def.id)
          entries.push({ id: `leave:${def.id}`, label: "Leave the co-op", full: `Leave co-op: ${def.title}`, sub: shortLabel(def.title) });
        else if (!this.coop.joinable(id).some((g) => g.qid === def.id))
          entries.push({ id: `ask:${def.id}`, label: shortLabel(def.title), full: def.title, sub: this.tagged(s, def, `co-op · ${def.coop.min}+ players`) });
        continue;
      }
      if (q.active.some((r) => r.id === def.id))
        entries.push({ id: `drop:${def.id}`, label: "Give up", full: `Give up: ${def.title}`, sub: shortLabel(def.title) });
      else if (this.available(s, def)) {
        const repeat = q.done[def.id] !== undefined;
        const money = Math.round(def.reward.money * (repeat ? 0.5 : 1));
        entries.push({
          id: `ask:${def.id}`,
          label: shortLabel(def.title),
          full: def.title,
          sub: this.tagged(s, def, `reward €${money}${repeat ? " · again" : ""}`),
        });
      }
    }
    entries.push({ id: "bye", label: "Bye!" });
    const offers = entries.some((e) => e.id.startsWith("ask:") || e.id.startsWith("join:"));
    const hello = (offers && this.story?.hello(s, id)) || gv.hello[Math.floor(Math.random() * gv.hello.length)];
    this.o.choice.open({
      title: gv.label,
      key: `quests:${id}`,
      line: `${gv.name}: ${offers ? hello : gv.idle}`,
      idle: offers ? "Quests" : "…",
      choices: entries,
      onPick: (e) => this.pick(e.id),
    });
    audio.play("jingle", null, { bus: "ui", gain: 0.3 });
  }

  private tagged(s: SimState, def: QuestDef, sub: string): string {
    const tag = this.story?.tag(s, def);
    return tag ? `${tag} · ${sub}` : sub;
  }

  private openOffer(s: SimState, def: QuestDef, say?: string): void {
    const gv = GIVERS[def.giver];
    const repeat = questsOf(s).done[def.id] !== undefined;
    const money = Math.round(def.reward.money * (def.coop || !repeat ? 1 : 0.5));
    const reward = `€${money} + ${def.reward.fun} fun`;
    const entries: Choice[] = [
      def.coop
        ? { id: `start:${def.id}`, label: "Start it", full: `Start it (needs ${def.coop.min}+ players online)`, sub: reward }
        : { id: `take:${def.id}`, label: "Accept", sub: reward },
      { id: `back:${def.giver}`, label: "Not now" },
    ];
    this.o.choice.open({
      title: def.title,
      key: `quest:${def.id}`,
      line: `${gv.name}: ${say ?? def.pitch}`,
      idle: gv.name,
      choices: entries,
      onPick: (e) => this.pick(e.id),
      onBack: () => this.openMain(s, def.giver),
    });
  }

  private pick(id: string): void {
    const s = this.state;
    if (!s) return;
    const [op, arg] = id.split(/:(.*)/s);
    const q = questsOf(s);
    switch (op) {
      case "bye":
        this.o.choice.close();
        return;
      case "back":
        this.openMain(s, arg as GiverId);
        return;
      case "ask": {
        const def = QUEST_BY_ID.get(arg);
        if (def) this.openOffer(s, def);
        return;
      }
      case "take": {
        const def = QUEST_BY_ID.get(arg);
        if (!def) return;
        const why = def.blocked?.(this.ctx);
        if (why) return this.openOffer(s, def, why);
        if (q.active.length >= MAX_SOLO)
          return this.openOffer(s, def, `"You already have ${MAX_SOLO} quests going. Finish one, or give one up with its giver."`);
        const r: QuestRun = { id: def.id, step: 0, n: 0, t: 0, x: 0, z: 0, k: 0, a: 0, b: 0, day: day(s) };
        this.ctx.s = s;
        def.start?.(r, this.ctx);
        q.active.push(r);
        q.focus = q.active.length - 1;
        this.o.choice.close();
        this.o.toast(`📜 New quest: ${def.title}. ${def.steps[0]}.`, "good");
        this.tracker.flash();
        return;
      }
      case "drop":
        this.o.choice.close();
        this.drop(arg);
        return;
      case "start": {
        const def = QUEST_BY_ID.get(arg);
        this.o.choice.close();
        if (!def) return;
        if (!this.coop.online) return this.o.toast("Co-op quests need other players online. (Connect from the title screen; T to chat.)", "bad");
        if (this.coop.mine()) return this.o.toast("You're already in a co-op quest. Leave it first (talk to its giver).", "bad");
        this.coop.start(def);
        return;
      }
      case "join": {
        const g = this.coop.groups.get(arg);
        this.o.choice.close();
        if (!g) return this.o.toast("That group just finished or broke up.", "info");
        if (this.coop.mine()) return this.o.toast("You're already in a co-op quest. Leave it first.", "bad");
        this.coop.join(g);
        return;
      }
      case "leave":
        this.o.choice.close();
        this.coop.leave();
        return;
    }
  }

  /** Gives up a solo quest, as the giver's "drop" choice does. */
  drop(id: string): void {
    const s = this.state;
    const def = QUEST_BY_ID.get(id);
    if (!s || !def) return;
    const q = questsOf(s);
    const i = q.active.findIndex((r) => r.id === id);
    if (i < 0) return;
    q.active.splice(i, 1);
    if (q.focus >= q.active.length) q.focus = 0;
    this.hudT = 1;
    this.o.toast(`Quest dropped: ${def.title}. ${GIVERS[def.giver].name} pretends not to mind.`, "info");
  }

  /** Leaves the co-op quest you have joined, as the giver's "leave" choice does. */
  leaveCoop(): void {
    if (!this.coop.mine()) return;
    this.coop.leave();
    const s = this.state;
    if (s) {
      const q = questsOf(s);
      if (q.focus >= q.active.length) q.focus = 0;
    }
    this.hudT = 1;
  }

  /** Makes the n-th active quest the tracked one (the HUD tracker and waypoint follow it). */
  track(n: number): void {
    const s = this.state;
    if (!s) return;
    const q = questsOf(s);
    // the co-op quest sits right after the solo ones in the tracker's order (views())
    if (n >= 0 && n < q.active.length + (this.coop.mine() ? 1 : 0)) q.focus = n;
    this.hudT = 1;
  }

  /** What the phone's Quests app shows: the active quests, what the givers offer now, and how many are done. */
  log(s: SimState): QuestLog {
    const q = questsOf(s);
    const c = this.ctx;
    c.s = s;
    const from = s.player;
    const near = (id: GiverId): number => {
      const at = this.giverNow(id, s);
      return Math.round(d2(at.x, at.z, from.x, from.z) / 10) * 10;
    };
    const active: ActiveRow[] = [];
    q.active.forEach((r, i) => {
      const def = QUEST_BY_ID.get(r.id);
      if (!def) return;
      active.push({
        id: def.id,
        n: i,
        title: def.title,
        giver: GIVERS[def.giver].name,
        step: Math.min(r.step, def.steps.length - 1) + 1,
        steps: def.steps.length,
        text: def.steps[Math.min(r.step, def.steps.length - 1)],
        prog: def.progress?.(r, c) ?? "",
        handIn: def.turnIn !== undefined && r.step === def.turnIn,
        tracked: i === q.focus,
        target: def.target?.(r, c) ?? null,
      });
    });
    const g = this.coop.mine();
    const line = g ? this.coop.lines(c) : null;
    const coop: CoopRow | null =
      g && line
        ? { title: line.title, giver: GIVERS[g.def.giver].name, step: line.step, prog: line.prog, who: line.who, tracked: q.focus === q.active.length }
        : null;
    const offers: OfferRow[] = [];
    for (const def of QUESTS) {
      if (def.coop || !this.available(s, def)) continue;
      const at = this.giverNow(def.giver, s);
      offers.push({
        id: def.id,
        title: def.title,
        giver: GIVERS[def.giver].name,
        giverId: def.giver,
        x: at.x,
        z: at.z,
        pitch: def.pitch,
        money: def.reward.money,
        dist: near(def.giver),
      });
    }
    offers.sort((a, b) => a.dist - b.dist);
    return {
      active,
      coop,
      offers,
      done: QUESTS.filter((d) => !d.coop && q.done[d.id] !== undefined).length,
      total: QUESTS.filter((d) => !d.coop).length,
      max: MAX_SOLO,
    };
  }

  private views(s: SimState): { title: string; step: string; prog: string; who: string; target: Target | null }[] {
    const out: { title: string; step: string; prog: string; who: string; target: Target | null }[] = [];
    const c = this.ctx;
    c.s = s;
    for (const r of questsOf(s).active) {
      const def = QUEST_BY_ID.get(r.id);
      if (!def) continue;
      out.push({
        title: def.title,
        step: def.steps[Math.min(r.step, def.steps.length - 1)],
        prog: def.progress?.(r, c) ?? "",
        who: "",
        target: def.target?.(r, c) ?? null,
      });
    }
    const co = this.coop.lines(c);
    if (co) out.push(co);
    return out;
  }

  private quitArm: { title: string; t: number } | null = null;

  quitFocused(): void {
    const s = this.state;
    if (!s) return;
    const q = questsOf(s);
    const views = this.views(s);
    const v = views[q.focus];
    if (!v) return;
    const now = performance.now();
    if (!this.quitArm || this.quitArm.title !== v.title || now - this.quitArm.t > 4000) {
      this.quitArm = { title: v.title, t: now };
      this.o.toast(`Quit "${v.title}"? Press Backspace (or ✖ quit) again.`, "info");
      return;
    }
    this.quitArm = null;
    const solo = q.active[q.focus];
    if (solo && q.focus < q.active.length) {
      q.active.splice(q.focus, 1);
      if (q.focus >= q.active.length) q.focus = 0;
      this.o.toast(`Quest dropped: ${v.title}.`, "info");
    } else {
      this.coop.leave();
      q.focus = 0;
    }
    this.hudT = 1;
  }

  private cycle(): void {
    const s = this.state;
    if (!s) return;
    const q = questsOf(s);
    const n = this.views(s).length;
    q.focus = n ? (q.focus + 1) % n : 0;
    this.hudT = 1;
  }

  update(dt: number, s: SimState, camera: THREE.Camera, hidden: boolean): void {
    this.state = s;
    this.time += dt;
    const q = questsOf(s);
    camera.getWorldPosition(this.camPos);
    const cam = this.camPos;
    const w = this.o.world;
    const indoors = !!s.interior;
    const views = this.views(s);
    if (q.focus >= views.length) q.focus = 0;
    const focus = views[q.focus] ?? null;
    this.o.events.questTarget =
      focus?.target && !hidden && !this.quiet
        ? { key: `quest:${focus.title}`, x: focus.target.x, z: focus.target.z, label: focus.target.label, icon: focus.target.icon }
        : null;

    this.actors.begin();
    const p = s.player;
    const mine = this.coop.mine();
    const offers = this.givers
      .filter((g) => QUESTS.some((d) => d.giver === g.id && !d.coop && this.available(s, d)))
      .sort((a, b) => d2(p.x, p.z, a.rx, a.rz) - d2(p.x, p.z, b.rx, b.rz))
      .slice(0, NEAREST_OFFERS)
      .map((g) => g.id);
    for (const g of this.givers) {
      const at = this.giverNow(g.id, s);
      const moving = d2(at.x, at.z, g.rx, g.rz);
      const spd = dt > 0 ? moving / dt : 0;
      const mx = at.x - g.rx,
        mz = at.z - g.rz;
      if (moving > 25) {
        g.rx = at.x;
        g.rz = at.z;
      } else {
        g.rx += mx * Math.min(1, dt * 10);
        g.rz += mz * Math.min(1, dt * 10);
      }
      const dp = d2(p.x, p.z, g.rx, g.rz);
      const dc = d2(cam.x, cam.z, g.rx, g.rz);
      const gy = w.heightAt(g.rx, g.rz);
      if (dc < 260) {
        const a = this.actors.get(
          `quest:${g.id}`,
          GIVERS[g.id].outfit,
          g.id === "tourist" ? "tourist" : g.id === "instructor" ? "instructor" : g.id === "bartender" ? "bartender" : "local",
          (l) => {
            if (g.id === "guide") l.hatType = 1;
            if (g.id === "herder") l.hatType = 2;
          },
        );
        g.actor = a;
        const yaw = spd > 0.4 ? yawOf(mx, mz) : dp < 10 ? yawOf(p.x - g.rx, p.z - g.rz) : g.yaw;
        const act =
          this.giverActs.get(g.id) ?? (spd > 0.4 ? "walk" : g.id === "sculptor" ? "shovel" : g.id === "tourist" && !mine ? "phone" : dp < 6 ? "wave" : "idle");
        this.actors.set(a, g.rx, gy, g.rz, yaw, act, spd);
      } else g.actor = null;
      let mark = "";
      if (this.turnInReady(s, g.id)) mark = "?";
      else if (this.coop.joinable(g.id).length) mark = "👥";
      else if (offers.includes(g.id)) mark = "!";
      const mkm = markerMode();
      const ga = mkm === "all" ? 1 : mkm === "off" ? 0 : fadeBand(dc, MARK.giverNear, MARK.giverFar);
      const show = !!mark && !indoors && !hidden && !this.quiet && !markerCtx.hide && dc < 300 && ga > 0.01;
      g.sprite.visible = show;
      g.sprite.material.opacity = ga;
      g.sprite.material.depthTest = mkm !== "all";
      if (show) {
        if (g.mark !== mark) {
          g.mark = mark;
          g.sprite.material.map = markTex(mark);
          g.sprite.material.needsUpdate = true;
        }
        const sc = Math.max(0.45, Math.min(1.8, dc * 0.012));
        g.sprite.scale.set(sc, sc, 1);
        g.sprite.position.set(g.rx, gy + 2.25 + sc * 0.5, g.rz);
        // never sit on top of a HUD plate
        if (this.plates.length) {
          this.v.copy(g.sprite.position).project(camera);
          const x = (this.v.x * 0.5 + 0.5) * innerWidth,
            y = (-this.v.y * 0.5 + 0.5) * innerHeight;
          if (this.plates.some((r) => x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12)) g.sprite.visible = false;
        }
      }
      if (mark && !hidden)
        eventMarkers.push({
          x: g.rx,
          z: g.rz,
          icon: mark === "?" ? "❔" : mark === "👥" ? "👥" : "❗",
          label: GIVERS[g.id].label,
          active: mark !== "!",
          kind: "quest",
        });
    }
    if (!indoors) {
      this.ctx.s = s;
      for (const r of q.active) {
        const def = QUEST_BY_ID.get(r.id);
        for (const e of def?.extras?.(r, this.ctx) ?? []) {
          if (d2(cam.x, cam.z, e.x, e.z) > 260) continue;
          const a = this.actors.get(`quest-x:${e.key}`, e.outfit, e.role);
          this.actors.set(a, e.x, w.heightAt(e.x, e.z), e.z, yawOf(p.x - e.x, p.z - e.z), e.act, 0);
        }
      }
      for (const e of this.cast) {
        const a = this.actors.get(`quest-c:${e.key}`, e.outfit, e.role);
        this.actors.set(a, e.x, w.heightAt(e.x, e.z), e.z, e.yaw, e.act, 0);
      }
    }
    this.actors.end();

    let bootAt: Pt2 | null = null;
    for (const r of q.active) bootAt ??= QUEST_BY_ID.get(r.id)?.boot?.(r) ?? null;
    this.boot.visible = !!bootAt && !indoors;
    if (bootAt) {
      this.boot.position.set(bootAt.x, w.heightAt(bootAt.x, bootAt.z) + 0.12 + Math.abs(Math.sin(this.time * 2)) * 0.05, bootAt.z);
      this.boot.rotation.set(0.3, this.time * 0.8, 0.5);
    }

    const deerRun = q.active.find((r) => QUEST_BY_ID.get(r.id)?.deer);
    this.deer.visible = !!deerRun && !indoors;
    if (deerRun) {
      const dg = this.deer;
      const dx = deerRun.x - dg.position.x,
        dz = deerRun.z - dg.position.z;
      const m = Math.hypot(dx, dz);
      if (m > 0.02 && m < 25) dg.rotation.y = yawOf(dx, dz);
      dg.position.set(deerRun.x, w.heightAt(deerRun.x, deerRun.z), deerRun.z);
      const legs = dg.userData.legs as THREE.Mesh[];
      const sw = m > 0.02 ? Math.sin(this.time * 14) * 0.5 : 0;
      legs.forEach((l, i) => (l.rotation.x = (i % 2 === (i < 2 ? 0 : 1) ? 1 : -1) * sw));
    }

    this.hudT += dt;
    if (this.hudT > 0.25 || dt === 0) {
      this.hudT = 0;
      this.plates = [...this.o.hudRoot.querySelectorAll(".hud-tl, .hud-tr, .hud-bl, .hud-money, .hud-fun")]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const doneN = QUESTS.filter((d) => q.done[d.id] !== undefined).length;
      this.tracker.set(
        focus && !hidden
          ? {
              header: `📜 Quest ${q.focus + 1}/${views.length} · ${doneN}/${QUESTS.length} done${views.length > 1 ? " · click: next" : ""}`,
              title: focus.title,
              step: focus.step,
              prog: focus.prog,
              who: focus.who,
            }
          : null,
      );
      const tl = this.o.hudRoot.querySelector(".hud-tl") as HTMLElement | null;
      const ev = this.o.hudRoot.querySelector(".ev-panel:not(.ev-mirror)") as HTMLElement | null;
      if (tl && ev) {
        const top = Math.max(150, tl.offsetTop + tl.offsetHeight + 8);
        const want = `${top}px`;
        if (ev.style.top !== want) ev.style.top = want;
      }
    }
  }
}

function escapeText(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
