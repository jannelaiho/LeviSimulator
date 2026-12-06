/**
 * Interaction marks: a small quiet sign over the places near the player where E does something (a counter, a
 * machine, a lift gate, a game, a board, a door), so they are easy to find. Purely local and purely visual; it
 * never decides what E does. Hidden while anything covers the game or the player moves fast.
 */
import * as THREE from "three";
import type { SimState } from "../sim";
import { heatSources, type HeatKind } from "../world/heat";
import { liftClosedReason } from "../weather/runtime";
import type { LiftData } from "../types";
import type { InteriorSystem } from "../interiors";
import type { PointKind } from "../interiors/layout";
import { markerCtx, markerMode } from "../ui/markers";
import { interactionPoints, type InteractionPoint, type PointSources } from "./points";
import { MARKS, selectMarks, type MarkPick, type MarkView as SelView } from "./select";
import { MarkView, cellOf } from "./view";

/** metres above the ground (outdoors) or the floor (indoors) the mark floats: just over a head */
const HEIGHT_OUT = 2.4;
const HEIGHT_IN = 2.05;
/** indoors: the camera trails the player by about this much (m), at about this height over the floor */
const ROOM_EYE_BACK = 1.7;
const ROOM_EYE_UP = 1.9;
/** selection runs this often (s); the fade runs every frame */
const PICK_S = 0.1;
/** sources are checked for new points this often (s): fires and yard boards register as the world streams in */
const REBUILD_S = 2;
/** lift closures (blizzard, early season) are read this often (s) */
const LIFTS_S = 2;
/** fade rate (1/s) */
const FADE = 7;
/**
 * Faster than this (m/s) the marks would be noise, whatever carries you: skis, a reindeer or a tour sled (those
 * keep mode "walk" and set the speed), or a sprint (7.8 m/s). A walk is 3 m/s. At the wheel nothing is usable.
 */
const FAST = 5.5;
const FAST_CAR = 3;
/** with this much cash an ATM is no help (drawn dimmer) */
const CASH_ENOUGH = 60;
/** a vending machine's cheapest can, about */
const VEND_MIN = 2;
/** indoor points that are a counter someone serves at */
const SERVED: ReadonlySet<PointKind> = new Set<PointKind>(["bar", "counter", "coat", "bell"]);
const FIRE_KINDS: ReadonlySet<HeatKind> = new Set<HeatKind>(["basket", "firepit", "laavu", "kota", "grill"]);

/** how a point decides whether it is usable now */
const enum Use {
  Always,
  Feet,
  Atm,
  Vend,
  Molkky,
  Ice,
  Lift,
  Fire,
}

export interface MarkSources {
  world: {
    heightAt(x: number, z: number): number;
    features: { venues: PointSources["venues"]; lifts: readonly LiftData[] };
  };
  interiors: InteriorSystem;
  /** the systems other features own; each may be missing (flag off, not built yet) */
  sources(): Omit<PointSources, "venues" | "lifts" | "fires">;
  minigames(): { molkky: { active: boolean }; ice: { active: boolean } } | null;
  /** x, z pairs of the quest marks showing now; returns how many */
  questMarks(out: Float32Array): number;
  /** a menu, the phone, a wheel or a board covers the game */
  covered(): boolean;
}

interface Slot {
  /** point index, -1 = free */
  i: number;
  shown: number;
  target: number;
  glyph: number;
}

const _dir = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _view: SelView = { px: 0, pz: 0, cx: 0, cz: 0, fx: 0, fz: 1 };

export class Marks {
  readonly view: MarkView;
  private pts: InteractionPoint[] = [];
  private ys = new Float32Array(0);
  private use = new Uint8Array(0);
  /** lift index per point (lift points only) */
  private liftOf = new Int16Array(0);
  private liftClosed: boolean[] = [];
  private room = "";
  private roomPts: InteractionPoint[] = [];
  private roomYs = new Float32Array(0);
  private picks: MarkPick[] = [];
  private slots: Slot[] = [];
  private quest = new Float32Array(32);
  private questN = 0;
  private pickT = 0;
  private buildT = REBUILD_S;
  private liftT = 0;
  private builtFrom = "";
  private s: SimState | null = null;
  private parent: THREE.Object3D | null = null;
  /** the last reason the marks are hidden ("" = showing), for tests */
  hiddenBy = "";

  constructor(
    private o: MarkSources,
    private outdoor: THREE.Scene,
  ) {
    this.view = new MarkView(MARKS.max + 2);
    for (let k = 0; k < MARKS.max; k++) this.picks.push({ i: -1, alpha: 0, glyph: 0, dist: 0 });
    for (let k = 0; k < MARKS.max + 2; k++) this.slots.push({ i: -1, shown: 0, target: 0, glyph: 0 });
  }

  private levelOf = (i: number): number => {
    const s = this.s!;
    if (this.room) return 1;
    const p = s.player;
    const skis = p.mode === "ski" ? MARKS.dim : 1;
    switch (this.use[i]) {
      case Use.Feet:
        return skis;
      case Use.Atm:
        return s.stats.money >= CASH_ENOUGH ? MARKS.dim : skis;
      case Use.Vend:
        return s.stats.money < VEND_MIN ? MARKS.dim : skis;
      case Use.Molkky:
        return this.o.minigames()?.molkky.active ? 0 : skis;
      case Use.Ice:
        return this.o.minigames()?.ice.active ? 0 : skis;
      case Use.Lift:
        return this.liftClosed[this.liftOf[i]] ? 0 : 1;
      case Use.Fire:
        return (s.things?.logs ?? 0) > 0 ? skis : 0;
      default:
        return 1;
    }
  };

  private rebuild(): void {
    const src = this.o.sources();
    const fires: { id: string; x: number; z: number }[] = [];
    for (const h of heatSources()) if (FIRE_KINDS.has(h.kind)) fires.push(h);
    const sig = `${src.machines?.length}:${src.boards?.length}:${src.huts?.length}:${!!src.toursDesk}:${src.games?.length}:${!!src.stand}:${fires.length}`;
    if (sig === this.builtFrom) return;
    this.builtFrom = sig;
    const f = this.o.world.features;
    const pts = interactionPoints({ ...src, venues: f.venues, lifts: f.lifts, fires });
    const n = pts.length;
    this.ys = new Float32Array(n);
    this.use = new Uint8Array(n);
    this.liftOf = new Int16Array(n);
    pts.forEach((p, i) => {
      this.ys[i] = this.o.world.heightAt(p.x, p.z) + HEIGHT_OUT;
      const id = p.id;
      this.use[i] =
        p.kind === "cash"
          ? Use.Atm
          : id.startsWith("things:vend")
            ? Use.Vend
            : id === "game:molkky"
              ? Use.Molkky
              : id === "game:ice"
                ? Use.Ice
                : p.kind === "lift"
                  ? Use.Lift
                  : p.kind === "fire"
                    ? Use.Fire
                    : p.kind === "info"
                      ? Use.Feet
                      : Use.Always;
      if (p.kind === "lift") this.liftOf[i] = f.lifts.findIndex((l) => `lift:${l.id}` === id);
    });
    const old = this.pts;
    this.pts = pts;
    // a fire or a board streaming in must not make the marks already showing blink: keep those whose point survives
    if (this.room) return;
    for (const sl of this.slots) {
      if (sl.i < 0) continue;
      const id = old[sl.i].id;
      sl.i = pts.findIndex((q) => q.id === id);
      if (sl.i < 0) sl.shown = 0;
    }
  }

  private enterRoom(id: string): void {
    this.room = id;
    this.roomPts = [];
    for (const sl of this.slots) (sl.i = -1), (sl.shown = 0);
    const lay = id ? this.o.interiors.layout(id) : null;
    const iw = id ? this.o.interiors.interiorWorld(id) : null;
    if (!lay || !iw) return;
    lay.points.forEach((p, k) => {
      if (SERVED.has(p.kind)) this.roomPts.push({ id: `room:${id}:${k}`, kind: "buy", x: p.x, z: p.z, yaw: 0, ax: p.x, az: p.z, reach: p.r });
    });
    this.roomYs = new Float32Array(this.roomPts.length);
    this.roomPts.forEach((p, i) => (this.roomYs[i] = iw.floorAt(p.x, p.z) + HEIGHT_IN));
  }

  /** why nothing shows right now, or "" */
  private hideReason(s: SimState, active: boolean): string {
    if (!active) return "inactive";
    if (markerMode() === "off") return "setting";
    if (markerCtx.hide || this.o.covered()) return "menu";
    if (s.blackout) return "blackout";
    const p = s.player;
    if (p.mode === "lift" || p.mode === "crashed") return "riding";
    if (Math.abs(p.speed) > (p.mode === "drive" ? FAST_CAR : FAST)) return "fast";
    return "";
  }

  update(dt: number, s: SimState, camera: THREE.PerspectiveCamera, active: boolean): void {
    this.s = s;
    const roomId = s.interior?.id ?? "";
    if (roomId !== this.room) this.enterRoom(roomId);
    const scene = roomId ? this.o.interiors.scene : this.outdoor;
    if (this.parent !== scene) {
      scene.add(this.view.mesh);
      this.parent = scene;
    }
    this.buildT += dt;
    if (this.buildT >= REBUILD_S) {
      this.buildT = 0;
      this.rebuild();
    }
    this.liftT -= dt;
    if (this.liftT <= 0) {
      this.liftT = LIFTS_S;
      const lifts = this.o.world.features.lifts;
      this.liftClosed.length = lifts.length;
      for (let k = 0; k < lifts.length; k++) this.liftClosed[k] = liftClosedReason(lifts[k]) !== null;
    }
    this.hiddenBy = this.hideReason(s, active);
    if (this.hiddenBy) {
      for (const sl of this.slots) (sl.i = -1), (sl.shown = 0), (sl.target = 0);
      this.view.begin();
      this.view.end();
      return;
    }
    const pts = roomId ? this.roomPts : this.pts;
    const ys = roomId ? this.roomYs : this.ys;
    this.pickT -= dt;
    if (this.pickT <= 0) {
      this.pickT = PICK_S;
      const me = s.interior ?? s.player;
      _view.px = me.x;
      _view.pz = me.z;
      this.viewFrom(s, camera);
      _view.cx = _eye.x;
      _view.cz = _eye.z;
      _view.fx = _dir.x;
      _view.fz = _dir.z;
      this.questN = roomId ? 0 : this.o.questMarks(this.quest);
      const n = selectMarks(pts, _view, this.levelOf, this.quest, this.questN, this.picks);
      this.assign(n);
    }
    const k = Math.min(1, dt * FADE);
    this.view.setScreen(camera.fov, innerHeight);
    this.viewFrom(s, camera);
    this.view.begin();
    for (const sl of this.slots) {
      if (sl.i < 0) continue;
      sl.shown += (sl.target - sl.shown) * k;
      if (sl.target === 0 && sl.shown < 0.01) {
        sl.i = -1;
        continue;
      }
      const p = pts[sl.i];
      const y = ys[sl.i];
      const d = Math.hypot(p.x - _eye.x, y - _eye.y, p.z - _eye.z);
      const kind = p.kind === "lift" && !s.stats.hasLiftPass ? "ticket" : p.kind;
      this.view.add(p.x, y, p.z, d, sl.shown, cellOf(kind), sl.glyph);
    }
    this.view.end();
  }

  /**
   * Where the camera is and looks (horizontal, unit length) into _eye / _dir. Indoors the room places the camera
   * after the feature hooks ran, so the camera still stands outside at that point: use the player's eye instead.
   */
  private viewFrom(s: SimState, camera: THREE.Camera): void {
    const it = s.interior;
    if (it) {
      const sy = Math.sin(it.yaw),
        cy = Math.cos(it.yaw);
      _eye.set(it.x + sy * ROOM_EYE_BACK, it.y + ROOM_EYE_UP, it.z + cy * ROOM_EYE_BACK);
      _dir.set(-sy, 0, -cy);
      return;
    }
    _eye.copy(camera.position);
    camera.getWorldDirection(_dir);
    const l = Math.hypot(_dir.x, _dir.z) || 1;
    _dir.set(_dir.x / l, 0, _dir.z / l);
  }

  /** hand the picks to display slots: a mark keeps its slot while it stays picked, the rest fade out */
  private assign(n: number): void {
    for (const sl of this.slots) sl.target = 0;
    for (let k = 0; k < n; k++) {
      const pk = this.picks[k];
      let free: Slot | null = null;
      let mine: Slot | null = null;
      for (const sl of this.slots) {
        if (sl.i === pk.i) {
          mine = sl;
          break;
        }
        // a slot already given to a pick this round is not free
        if (sl.i >= 0 && sl.target > 0) continue;
        if (!free || (free.i >= 0 && (sl.i < 0 || sl.shown < free.shown))) free = sl;
      }
      const sl = mine ?? free!;
      if (!mine) {
        sl.i = pk.i;
        sl.shown = 0;
      }
      sl.target = pk.alpha;
      sl.glyph = pk.glyph;
    }
  }

  /** debug / tests: the marks drawn now */
  list(): { id: string; kind: string; alpha: number; target: number; x: number; z: number }[] {
    const pts = this.room ? this.roomPts : this.pts;
    if (this.hiddenBy) return [];
    return this.slots
      .filter((sl) => sl.i >= 0 && sl.shown >= 0.01)
      .map((sl) => ({ id: pts[sl.i].id, kind: pts[sl.i].kind, alpha: +sl.shown.toFixed(3), target: +sl.target.toFixed(3), x: pts[sl.i].x, z: pts[sl.i].z }));
  }

  /** debug / tests: every point known here */
  points(): readonly InteractionPoint[] {
    return this.room ? this.roomPts : this.pts;
  }

  dispose(): void {
    this.view.dispose();
  }
}
