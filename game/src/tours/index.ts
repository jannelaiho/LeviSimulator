/**
 * (tours) Day trips from the safari base west of Sirkka: husky safari, guided snowmobile safari, reindeer sleigh
 * ride + farm, aurora hunt. This file is the glue: booking (village kiosk, phone app, or pay on the spot), the
 * waypoint to a booked tour, the free shuttle, the tours themselves (the sims live in husky.ts / convoy.ts),
 * rewards, scores, and the hooks main.ts calls:
 *
 *   steer(state, input)   before step(): takes the input while you stand on a sled / sit in a sleigh
 *   tick(state, dt)       after step(): runs the active tour, pins the player to the sled
 *   pose(root, pos)       before avatar.update(): the avatar's height on the sled (no sinking into the snow)
 *   update(...)           every frame: props, animals, guides, waypoint, sounds
 *
 * Everything is gated by TOURS_ENABLED (src/flags.ts) at the call sites. The player stays in mode "walk"
 * on the dog sled, in the sleigh and on the cargo sled (position pinned every tick, like the reindeer derby); on
 * the snowmobile safari they drive a normal sim vehicle. Other players see the pose through two wire-only emote
 * ids (pose.ts) and the view draws the sled / team / sleigh under them.
 */
import * as THREE from "three";
import type { Command, SimInput, SimState } from "../sim";
import { hourOfDay } from "../sim";
import { spotTaken, takeSpot } from "../world/takenSpots";
import type { Choice, ChoiceWheel } from "../ui/choiceWheel";
import { shortLabel } from "../ui/choiceLayout";
import type { VehicleState } from "../sim/driveTypes";
import { driveOf } from "../sim/vehicle";
import { crash } from "../sim/physics";
import type { loadWorld } from "../world";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { EventSystem } from "../events";
import type { Pose } from "../npc/rig";
import { registerAction, PRIORITY, currentViewYaw } from "../player/actions";
import { emoteToBits } from "../player/emotes";
import { reportScore } from "../scores/report";
import { weather } from "../render/weather";
import { audio } from "../audio";
import { TOUCH } from "../ui/device";
import {
  AURORA_GUIDE,
  AURORA_LINES,
  COMPANY,
  COMPANY_SHORT,
  COMPANY_SLOGAN,
  GUIDE,
  GUIDE_BREAK,
  GUIDE_BRIEF,
  GUIDE_CLOSE,
  GUIDE_GO,
  GUIDE_KILL,
  GUIDE_OFF,
  GUIDE_OVERTAKE,
  GUIDE_SLOW,
  HERDER,
  HERDER_END,
  HERDER_LINES,
  HERDER_STOP,
  hoursText,
  MUSHER,
  MUSHER_BRIEF,
  MUSHER_LINES_OFF,
  TOUR_IDS,
  TOURS,
  type TourId,
} from "./defs";
import { book, bookBlock, fmtLap, isOpen, priceOf, remember, toursOf, MEMORIES } from "./state";
import { tourSites, type TourSites } from "./sites";
import { pathAt, pathNear, type PathHit, type PathPt } from "./path";
import { FINISH_BEFORE, newHuskyRun, remount, stepHusky, type HuskyInput, type HuskyRun } from "./husky";
import { newConvoy, playerSlot, resumeConvoy, stepConvoy, type ConvoyRun } from "./convoy";
import { benchPose, mushPose, TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE } from "./pose";
import { REKI, SLED, SLEIGH } from "./models";
import { ToursView } from "./view";
import { AURORA_SEND_S, CONVOY_SEND_S, encodeConvoy, TourRemotes, TOURS_QID } from "./remote";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";

type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

export interface ToursOptions {
  scene: THREE.Scene;
  world: GameWorld;
  npcs: NpcSystem;
  net: Net;
  events: EventSystem;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null };
  camera: THREE.Camera;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** the last photo taken with the phone camera (data URL) */
  lastShot: () => string | null;
  closePhone: () => void;
  choice: ChoiceWheel;
}

export const TOUR_SLED_NAME = "Overpromise rental snowmobile";
export const HERD = ["Raili", "Pertti", "Sirpa", "Urho", "Lumi"];
/** radius of the paddock fence (m) and how far inside it the herd keeps */
export const PADDOCK_R = 12.5;

export interface Deer {
  x: number;
  z: number;
  yaw: number;
  v: number;
  phase: number;
  /** 0..1 head down (eating) */
  graze: number;
  tx: number;
  tz: number;
  t: number;
  fed: boolean;
  /** seconds still spooked (trotting away from a running visitor) */
  spook: number;
  eatT: number;
  /** (ride) a visitor is riding it (src/player/reindeerRide.ts): not stepped, not drawn here */
  ridden?: boolean;
  /** (ride) left outside the fence after a ride: walks home through the gate (east) */
  out?: boolean;
}

export interface HuskyAct {
  kind: "husky";
  run: HuskyRun;
  dist: number;
  /** seconds since the run began (control hint) */
  age: number;
}
export interface SafariAct {
  kind: "safari";
  run: ConvoyRun;
  vehId: number;
  /** the result is in; waiting for the player to be off the sled */
  over: boolean;
  age: number;
}
export interface SleighAct {
  kind: "reindeer";
  phase: "ride" | "farm";
  s: number;
  v: number;
  /** lichen stop: seconds left (0 = not stopped), done once */
  stopT: number;
  stopped: boolean;
  lineT: number;
  line: number;
  /** farm: handfuls of lichen in the pocket, feeding clock (-1 = not started), juice taken, seconds on the farm */
  lichen: number;
  feedT: number;
  fedAll: boolean;
  juice: boolean;
  farmT: number;
  x: number;
  z: number;
  yaw: number;
}
export interface AuroraAct {
  kind: "aurora";
  /** sled: riding out · bus: in the minibus · watch: at the shore */
  phase: "sled" | "bus" | "watch";
  sled: boolean;
  s: number;
  v: number;
  t: number;
  lineT: number;
  /** best photo score so far, photos taken, the strongest aurora seen while waiting */
  best: number;
  shots: number;
  seen: number;
  lastShot: string | null;
  x: number;
  z: number;
  yaw: number;
}
export type TourAct = HuskyAct | SafariAct | SleighAct | AuroraAct;

const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const H: PathHit = { s: 0, d: 0, u: 0 };
const V = new THREE.Vector3();
/** Room the booking kiosk keeps from other solids (m). */
const DESK_CLEAR_M = 3.2;
/** The kiosk's own footprint, as a circle round its 2.8 x 2.2 m body (m). */
const DESK_BODY_M = 1.8;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
/** the short name of a trip memory for a toast (the phone app shows the whole line) */
const tag = (m: string | null) => (m ?? "").split(":")[0];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class ToursGlue {
  readonly sites: TourSites;
  readonly view: ToursView;
  active: TourAct | null = null;
  /** the paddock herd */
  readonly herd: Deer[] = [];
  /** booking kiosk in the village (null = no free spot found) */
  desk: { x: number; z: number; yaw: number } | null = null;
  /** where a finished / killed safari left the rental snowmobile (drawn parked until you walk away) */
  leftSled: { x: number; z: number; yaw: number } | null = null;
  /** debug / tests: results of finished tours, newest last */
  readonly log: { id: TourId; board: string; value: number | null; detail: string }[] = [];
  /** other players' tours as far as they are not implied by the player's own position (src/tours/remote.ts) */
  readonly remotes = new TourRemotes();
  /** what we last told the room: tour code (0 = nothing), seconds until the next message */
  private sentCode = 0;
  private sendT = 0;
  private inp: HuskyInput = { steer: 0, brake: false, kick: false, run: false, go: false };
  private goEdge = false;
  private wasFwd = false;
  private barkT = 2;
  private bellT = 0;
  private cleanT = 0;
  private lastGuide = "";

  constructor(private o: ToursOptions) {
    const w = o.world;
    this.sites = tourSites(w.features);
    this.desk = this.placeDesk();
    // what is placed after the kiosk keeps the room it was given
    if (this.desk) takeSpot(this.desk.x, this.desk.z, DESK_CLEAR_M);
    if (this.desk) {
      // the kiosk's hatch faces its local -z; its front wall is 1 m from the centre, 2.6 m wide
      const fx = -Math.sin(this.desk.yaw),
        fz = -Math.cos(this.desk.yaw);
      this.deskSpots.push(
        interactionSpots.add(
          makeSpot({
            kind: "kiosk",
            ref: "tours",
            name: COMPANY_SHORT,
            room: "",
            x: this.desk.x + fx * 1.0,
            z: this.desk.z + fz * 1.0,
            nx: fx,
            nz: fz,
            half: 1.3,
            depth: COUNTER_REACH_M,
            back: COUNTER_LEAN_M,
            aim: ANY_FACING,
          }),
        ),
      );
    }
    const pd = this.sites.reindeer.paddock;
    for (let i = 0; i < HERD.length; i++) {
      const a = (i / HERD.length) * Math.PI * 2 + 0.6;
      const r = 3 + (i % 3) * 2.2;
      this.herd.push({
        x: pd.x + Math.cos(a) * r,
        z: pd.z + Math.sin(a) * r,
        yaw: a * 2,
        v: 0,
        phase: i * 1.7,
        graze: 0,
        tx: 0,
        tz: 0,
        t: i * 1.3,
        fed: false,
        spook: 0,
        eatT: 0,
      });
    }
    this.view = new ToursView({ scene: o.scene, world: w, npcs: o.npcs, net: o.net, sites: this.sites, desk: this.desk, glue: this });
    this.registerActions();

    // ---- other players' convoys / aurora watchers arrive over the quest relay
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === TOURS_QID) {
        if (id !== o.net.selfId) this.remotes.receive(id, op, data);
      } else prevQ?.(id, nick, op, qid, data);
    };
    // ---- other players see the pose (wire-only emote ids), the avatar wears it locally
    const prevBits = o.net.emoteBits;
    o.net.emoteBits = () => {
      const id = this.wireEmote(o.getState());
      return id ? emoteToBits(id) : (prevBits?.() ?? 0);
    };
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const a = this.active;
      if (a && mode === "walk") {
        if (a.kind === "husky" && a.run.phase !== "off") {
          const r = a.run;
          return mushPose(t, { lean: r.lean, brake: r.phase === "ready" ? 0.6 : r.brake, kick: r.kickPh, running: r.running, speed: r.v, dist: a.dist, time });
        }
        if (a.kind === "reindeer" && a.phase === "ride") return benchPose(t, time, 0.4, SLEIGH.guestY, 0);
        if (a.kind === "aurora" && a.phase === "sled") return benchPose(t, time, 0.4, REKI.seatY + 0.14, 0);
      }
      return prevEm?.(t, mode, time) ?? null;
    };
  }

  /** the wire emote for the current ride (0 = none) */
  private wireEmote(s: SimState): number {
    const a = this.active;
    if (!a || s.player.mode !== "walk" || s.interior) return 0;
    if (a.kind === "husky") return a.run.phase !== "off" ? TOUR_MUSH_EMOTE : 0;
    if (a.kind === "reindeer") return a.phase === "ride" ? TOUR_SEAT_EMOTE : 0;
    if (a.kind === "aurora") return a.phase === "sled" ? TOUR_SEAT_EMOTE : 0;
    return 0;
  }

  /** True while the player is pinned to a sled / sleigh (no walking, no jumping). */
  get riding(): boolean {
    const a = this.active;
    if (!a) return false;
    if (a.kind === "husky") return a.run.phase !== "off";
    if (a.kind === "reindeer") return a.phase === "ride";
    if (a.kind === "aurora") return a.phase === "sled";
    return false;
  }

  // ================================================================ booking

  /** A free, flat spot for the kiosk near the village square (deterministic: the same on every client). */
  private placeDesk(): { x: number; z: number; yaw: number } | null {
    const w = this.o.world;
    const pl = w.placement;
    const [sx, sz] = w.stats.square;
    let best: { x: number; z: number; c: number } | null = null;
    for (let r = 16; r <= 60; r += 4) {
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2 + r * 0.13;
        const x = sx + Math.cos(a) * r,
          z = sz + Math.sin(a) * r;
        if (pl && (pl.nearBuilding(x, z, 4.5) || pl.roadEdge(x, z) < 3.5 || pl.occHit(x, z, 3.4) || pl.obstacleNear(x, z, DESK_CLEAR_M))) continue;
        if (w.isOnRoad(x, z) || w.pisteAt(x, z)) continue;
        // not on the season's decorations or the huts, nor in front of a door or a counter (the fireworks stand's)
        if (spotTaken(x, z, DESK_BODY_M) || w.keepClear.hit(x, z, DESK_BODY_M)) continue;
        V.set(x, 0, z);
        if (w.collide(V, 2.6)) continue;
        const h = w.heightAt(x, z);
        const slope = Math.max(
          Math.abs(w.heightAt(x + 2, z) - h),
          Math.abs(w.heightAt(x - 2, z) - h),
          Math.abs(w.heightAt(x, z + 2) - h),
          Math.abs(w.heightAt(x, z - 2) - h),
        );
        if (slope > 0.45) continue;
        const c = Math.abs(r - 24) + slope * 20 + (pl ? Math.max(0, 9 - pl.roadEdge(x, z)) * 0.5 : 0);
        if (!best || c < best.c) best = { x, z, c };
      }
      if (best && r >= 32) break;
    }
    if (!best) return null;
    // the hatch faces the square
    const yaw = Math.atan2(-(sx - best.x), -(sz - best.z));
    pl?.addBox(best.x, best.z, 1.4, 1.1, yaw);
    return { x: best.x, z: best.z, yaw };
  }

  /** Where a booked tour starts (the spot the player has to walk to). */
  startOf(id: TourId): { x: number; z: number } {
    const t = this.sites;
    if (id === "husky") return pathAt(t.husky.loop, 0, { x: 0, z: 0, tx: 0, tz: 0 });
    if (id === "safari") {
      const [x, z] = playerSlot(t.safari.loop, 0);
      return { x, z };
    }
    if (id === "reindeer") return pathAt(t.reindeer.loop, 0, { x: 0, z: 0, tx: 0, tz: 0 });
    return { x: t.aurora.start.x, z: t.aurora.start.z };
  }

  private deskMenu(s: SimState, say?: string): void {
    const t = toursOf(s);
    const choices: Choice[] = [];
    const money = s.stats.money;
    for (const id of TOUR_IDS) {
      const d = TOURS[id];
      const open = isOpen(s, id);
      const held = t.booked?.id === id;
      const when = open ? hoursText(d) : `closed, runs ${hoursText(d)}`;
      const tour = (cid: string, label: string, full: string, sled: boolean, booked: boolean) => {
        const price = priceOf(id, sled);
        choices.push({ id: cid, label, full, sub: booked ? "booked" : `€${price} · ${when}`, price, disabled: !booked && money < price });
      };
      if (id === "aurora") {
        tour("tour:aurora", "Aurora by minibus", `${d.name} by minibus`, false, held && !t.booked?.sled);
        tour("tour:aurora:sled", "Aurora by sled", `${d.name} by snowmobile sled`, true, held && !!t.booked?.sled);
      } else tour(`tour:${id}`, shortLabel(d.name), d.name, false, held);
    }
    if (t.booked) {
      const bus = t.booked.id === "aurora" && !t.booked.sled;
      choices.push({
        id: "tour:shuttle",
        label: bus ? "Minibus now" : "Shuttle now",
        full: bus ? "Minibus to the lake shore now" : "Shuttle to the safari base",
        sub: "included",
      });
      choices.push({
        id: "tour:refund",
        label: "Cancel it",
        full: `Cancel the ${TOURS[t.booked.id].name.toLowerCase()}`,
        sub: `refund €${Math.floor(t.booked.paid * 0.8)}`,
      });
    }
    const line = t.booked
      ? `"You hold a ticket for the ${TOURS[t.booked.id].name.toLowerCase()}. The shuttle is included. So is the weather."`
      : `"Welcome to ${COMPANY}. ${COMPANY_SLOGAN.replace(/"/g, "")}"`;
    this.o.choice.open({
      title: COMPANY,
      key: "tours:desk",
      idle: "Tours desk",
      line: say ?? line,
      choices,
      wallet: true,
      onPick: (c) => this.deskPick(c.id),
    });
  }

  private deskPick(cid: string): void {
    const s = this.o.getState();
    if (cid === "tour:shuttle") {
      this.shuttleToTour(s);
      return;
    }
    if (cid === "tour:refund") {
      const t = toursOf(s);
      if (t.booked) {
        s.stats.money += Math.floor(t.booked.paid * 0.8);
        s.venueLine = `"Refunded, minus the handling fee. We handled it very carefully."`;
        t.booked = null;
      }
      return;
    }
    const m = /^tour:(husky|safari|reindeer|aurora)(:sled)?$/.exec(cid);
    if (!m) return;
    const id = m[1] as TourId,
      sled = !!m[2];
    const why = bookBlock(s, id, sled);
    // the desk answers on the prompt line and stays open
    if (why) return this.deskMenu(s, `"${why}"`);
    this.buy(s, id, sled);
  }

  /** Pay for a tour (kiosk, phone, or on the spot). One toast. */
  buy(s: SimState, id: TourId, sled = false): boolean {
    if (!book(s, id, sled)) {
      const why = bookBlock(s, id, sled);
      if (why) this.o.toast(why, "bad");
      return false;
    }
    audio.play("cash", null, { bus: "ui", gain: 0.5 });
    const far = Math.hypot(this.startOf(id).x - s.player.x, this.startOf(id).z - s.player.z) > 200;
    this.o.toast(`Booked: ${TOURS[id].name}, €${priceOf(id, sled)}.${far ? " Free shuttle: phone → Safaris." : ""}`, "good");
    return true;
  }

  // ================================================================ shuttle (a free taxi ride)

  private driveIn(s: SimState, name: string, x: number, z: number): boolean {
    const d = driveOf(s);
    const p = s.player;
    const w = this.o.world;
    if (d.current >= 0 || d.ride || d.taxi?.phase === "riding" || (p.mode !== "walk" && p.mode !== "ski") || s.interior || s.blackout) return false;
    let best: [number, number] | null = null,
      bestScore = -1;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const dist of [70, 50, 34]) {
        const sx = x + Math.cos(a) * dist,
          sz = z + Math.sin(a) * dist;
        let clear = true;
        for (let k = 0; k <= dist - 6 && clear; k += 3) {
          V.set(sx + ((x - sx) * k) / dist, 0, sz + ((z - sz) * k) / dist);
          if (w.collide(V, 1.3)) clear = false;
        }
        if (!clear) continue;
        const score = dist + (w.isOnRoad(sx, sz) ? 60 : 0) + (w.isOnRoad((sx + x) / 2, (sz + z) / 2) ? 30 : 0);
        if (score > bestScore) (bestScore = score), (best = [sx, sz]);
        break;
      }
    }
    const at = best ?? [x + 20, z];
    d.taxi = { phase: "riding", arrive: true, x: at[0], z: at[1], yaw: Math.atan2(-(x - at[0]), -(z - at[1])), speed: 11, t: 0, dest: { name, x, z }, fee: 0 };
    if (p.mode === "ski") p.mode = "walk";
    p.mode = "drive";
    d.current = -1;
    p.x = at[0];
    p.z = at[1];
    p.y = w.heightAt(at[0], at[1]);
    p.vx = p.vy = p.vz = 0;
    return true;
  }

  /** The included transfer: to the base (or, for the aurora minibus, straight to the lake shore: that starts the tour). */
  shuttleToTour(s: SimState): boolean {
    const t = toursOf(s);
    const b = t.booked;
    if (!b || this.active) return false;
    if (b.id === "aurora" && !b.sled) return this.startAurora(s, false);
    const e = this.sites.entrance;
    if (Math.hypot(e.x - s.player.x, e.z - s.player.z) < 150) return (this.o.toast("You are at the safari base. Follow the signs.", "info"), false);
    if (!this.driveIn(s, "the safari base", e.x, e.z)) return (this.o.toast("The shuttle picks you up on foot, outdoors.", "info"), false);
    return true;
  }

  shuttleHome(s: SimState): boolean {
    const t = toursOf(s);
    if (!t.rideHome || this.active) return false;
    const dk = this.desk ?? { x: this.o.world.stats.square[0], z: this.o.world.stats.square[1], yaw: 0 };
    const x = dk.x - Math.sin(dk.yaw) * 7,
      z = dk.z - Math.cos(dk.yaw) * 7;
    if (Math.hypot(x - s.player.x, z - s.player.z) < 250) return ((t.rideHome = false), false);
    if (!this.driveIn(s, "the village square", x, z)) return (this.o.toast("The shuttle picks you up on foot, outdoors.", "info"), false);
    t.rideHome = false;
    return true;
  }

  // ================================================================ context actions

  private deskSpots: InteractionSpot[] = [];
  private deskReach = new SpotReach(() => this.deskSpots);
  /** at the kiosk's hatch, in front of it */
  private atDesk(s: SimState): boolean {
    const p = s.player;
    return !s.interior && p.mode === "walk" && !!this.deskReach.pick(p.x, p.z, p.yaw, currentViewYaw());
  }

  private near(s: SimState, x: number, z: number, r: number): boolean {
    const p = s.player;
    return !s.interior && p.mode === "walk" && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r;
  }

  /** Label for "start this tour here" (also sells the ticket on the spot). null = not here / not now. */
  private startLabel(s: SimState, id: TourId): string | null {
    if (this.active) return null;
    const b = toursOf(s).booked;
    const d = TOURS[id];
    if (id === "safari" && (b?.id === id || !b) && isOpen(s, id) && this.remotes.startBusy())
      return `${d.name}: ${GUIDE} is busy with another group. One moment.`;
    if (b?.id === id) return isOpen(s, id) ? `Start the ${d.name.toLowerCase()}` : `${d.name}: closed until ${String(d.from).padStart(2, "0")}:00`;
    if (b) return null;
    const sled = id === "aurora";
    return isOpen(s, id) ? `${d.name} · €${priceOf(id, sled)}` : `${d.name}: runs ${hoursText(d)}`;
  }

  private startHere(s: SimState, id: TourId): void {
    const t = toursOf(s);
    if (this.active) return;
    if (!isOpen(s, id)) return;
    if (id === "safari" && this.remotes.startBusy()) return; // one group on the start line at a time
    if (t.booked?.id !== id) {
      if (t.booked || !this.buy(s, id, id === "aurora")) return;
    }
    if (id === "husky") this.startHusky(s);
    else if (id === "safari") this.startSafari(s);
    else if (id === "reindeer") this.startSleigh(s);
    else this.startAurora(s, toursOf(s).booked?.sled !== false);
  }

  private registerActions(): void {
    const t = this.sites;
    const gs = () => this.o.getState();
    // ---- the kiosk in the village
    registerAction({
      id: "tours:desk",
      priority: PRIORITY.door + 20,
      focus: "static",
      label: (s) => (this.atDesk(s) ? `${COMPANY_SHORT}: book a tour` : null),
      at: (s) => (this.atDesk(s) ? this.deskSpots[0] : null),
      run: (s) => this.deskMenu(s),
    });
    // ---- starts (and tickets on the spot)
    const starts: [TourId, () => { x: number; z: number }, number][] = [
      ["husky", () => this.startOf("husky"), 4.5],
      ["safari", () => this.startOf("safari"), 5],
      ["reindeer", () => this.startOf("reindeer"), 4.5],
      ["aurora", () => this.startOf("aurora"), 4.5],
    ];
    for (const [id, at, r] of starts) {
      const pos = at();
      registerAction({
        id: `tours:start:${id}`,
        priority: PRIORITY.event,
        focus: "static",
        label: (s) => (this.near(s, pos.x, pos.z, r) ? this.startLabel(s, id) : null),
        run: (s) => this.startHere(s, id),
      });
    }
    // ---- husky: hike / back on / give up
    registerAction({
      id: "tours:husky",
      priority: PRIORITY.seat,
      label: (s) => {
        const a = this.active;
        if (a?.kind !== "husky" || s.player.mode !== "walk") return null;
        const r = a.run;
        if (r.phase === "ready") return "Hike! (pull the snow hook)";
        if (r.phase === "off")
          return this.near(s, r.x + Math.sin(r.yaw) * 0.6, r.z + Math.cos(r.yaw) * 0.6, 3.2) && r.v < 3.2 ? "Step back onto the runners" : null;
        if (r.phase === "run" && r.v < 0.8) return "Give up the lap";
        return null;
      },
      run: () => {
        const a = this.active;
        if (a?.kind !== "husky") return;
        const r = a.run;
        if (r.phase === "ready") this.goEdge = true;
        else if (r.phase === "off") remount(r);
        else if (r.phase === "run" && r.v < 0.8) this.endHusky(gs(), false, "You hand the team back. Kaisa says nothing. The dogs say plenty.");
      },
    });
    // the control hint for the first seconds on the runners (keyboard; touch gets one toast)
    registerAction({
      id: "tours:husky:hint",
      key: "Q",
      priority: PRIORITY.drive,
      raw: true,
      label: () => {
        const a = this.active;
        if (TOUCH || a?.kind !== "husky" || a.run.phase === "off" || a.run.phase === "finish" || a.age > 22) return null;
        return "<b>A</b>/<b>D</b> lean · <b>S</b> brake · <b>W</b> kick · <b>Shift</b> run behind";
      },
      run: () => {},
    });
    // ---- safari: the sausage at the lean-to
    registerAction({
      id: "tours:makkara",
      priority: PRIORITY.event,
      focus: "static",
      label: (s) => {
        const a = this.active;
        return a?.kind === "safari" && a.run.phase === "break" && !a.run.ate && this.near(s, t.safari.fire[0], t.safari.fire[1], 3.6)
          ? "Grill a sausage"
          : null;
      },
      run: (s) => {
        const a = this.active;
        if (a?.kind !== "safari") return;
        a.run.ate = true;
        s.stats.fun += 10;
        s.stats.warmth = clamp(s.stats.warmth + 30, 0, 100);
        audio.play("fireCrackle", { x: t.safari.fire[0], y: s.player.y + 0.4, z: t.safari.fire[1] }, { gain: 0.8 });
        const m = remember(s, "makkara");
        this.guideSay(`Good. Mustard is included. ${GUIDE_GO}`);
        if (m) this.o.toast(`Trip memory: ${m}`, "good");
      },
    });
    // ---- reindeer farm: lichen, feeding, the kota
    registerAction({
      id: "tours:lichen",
      priority: PRIORITY.event,
      focus: "static",
      label: (s) => {
        const a = this.active;
        return a?.kind === "reindeer" && a.phase === "farm" && !a.fedAll && a.lichen === 0 && this.near(s, t.reindeer.feed.x, t.reindeer.feed.z, 2.6)
          ? "Take lichen for the herd"
          : null;
      },
      run: () => {
        const a = this.active;
        if (a?.kind !== "reindeer") return;
        a.lichen = this.herd.filter((d) => !d.fed).length;
        if (a.feedT < 0) a.feedT = 0;
      },
    });
    registerAction({
      id: "tours:feed",
      priority: PRIORITY.event + 5,
      focus: "mobile",
      label: (s) => {
        const a = this.active;
        if (a?.kind !== "reindeer" || a.phase !== "farm" || a.lichen <= 0) return null;
        const i = this.deerNear(s);
        return i >= 0 ? `Feed ${HERD[i]}` : null;
      },
      aim: () => 1,
      run: (s) => {
        const a = this.active;
        if (a?.kind !== "reindeer") return;
        const i = this.deerNear(s);
        if (i < 0) return;
        const d = this.herd[i];
        d.fed = true;
        d.eatT = 6;
        a.lichen--;
        s.stats.fun += 3;
        if (this.herd.every((q) => q.fed)) this.fedAll(s, a);
      },
    });
    registerAction({
      id: "tours:kota",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => {
        const a = this.active;
        const k = t.reindeer.kota;
        return a?.kind === "reindeer" && a.phase === "farm" && !a.juice && this.near(s, k.x - Math.sin(k.yaw) * 2.9, k.z - Math.cos(k.yaw) * 2.9, 2.4)
          ? "Hot juice by the fire"
          : null;
      },
      run: (s) => {
        const a = this.active;
        if (a?.kind !== "reindeer") return;
        a.juice = true;
        s.stats.warmth = 100;
        s.stats.fun += 8;
        audio.play("gulp", null, { bus: "ui", gain: 0.6 });
        const m = remember(s, "kota");
        this.o.toast(`Hot blackcurrant juice by the fire. Your toes report back for duty.${m ? ` Memory: ${tag(m)}.` : ""}`, "good");
      },
    });
    // ---- aurora: call it a night
    registerAction({
      id: "tours:aurora:end",
      priority: PRIORITY.event,
      focus: "static",
      label: (s) => {
        const a = this.active;
        const sp = t.aurora.spot;
        return a?.kind === "aurora" && a.phase === "watch" && a.t > 8 && this.near(s, sp.x + 1.4, sp.z, 2.8)
          ? a.best > 0
            ? `Call it a night (best photo ${a.best}/100)`
            : "Call it a night"
          : null;
      },
      run: (s) => {
        const a = this.active;
        if (a?.kind === "aurora") this.endAurora(s, a);
      },
    });
    // ---- the ride back
    registerAction({
      id: "tours:home",
      priority: PRIORITY.talk - 10,
      focus: "static",
      label: (s) => {
        if (this.active || !toursOf(s).rideHome) return null;
        const e = t.entrance,
          sp = t.aurora.spot;
        return this.near(s, e.x, e.z, 5) || this.near(s, sp.x + 1.4, sp.z, 3) ? "Shuttle back to the village (included)" : null;
      },
      run: (s) => void this.shuttleHome(s),
    });
  }

  private deerNear(s: SimState): number {
    const p = s.player;
    if (p.mode !== "walk" || s.interior) return -1;
    let best = -1,
      bd = 2.3 * 2.3;
    for (let i = 0; i < this.herd.length; i++) {
      const d = this.herd[i];
      if (d.fed) continue;
      const q = (d.x - p.x) ** 2 + (d.z - p.z) ** 2;
      if (q < bd) (bd = q), (best = i);
    }
    return best;
  }

  // ================================================================ input

  /** Before step(): on a sled the keys drive the sled, not the legs. */
  steer(s: SimState, input: SimInput): void {
    const a = this.active;
    if (!a || s.player.mode !== "walk" || !this.riding) {
      this.wasFwd = false;
      return;
    }
    if (a.kind === "husky") {
      const fwd = input.forward > 0.35;
      this.inp.steer = clamp(input.right * (TOUCH ? 1.6 : 1), -1, 1); // touch: a full lean well before the rim of the stick
      this.inp.brake = input.forward < -0.35 || !!input.handbrake;
      this.inp.kick = fwd;
      this.inp.run = input.run && !this.inp.brake && (!TOUCH || input.forward > 0.6); // touch: only a hard push forward is "run"
      this.inp.go = this.goEdge || (fwd && !this.wasFwd);
      this.goEdge = false;
      this.wasFwd = fwd;
    }
    input.forward = 0;
    input.right = 0;
    input.run = false;
    input.jump = false;
    input.jumpHeld = false;
  }

  // ================================================================ sim tick

  /** After step(): the active tour. */
  tick(s: SimState, dt: number): void {
    const a = this.active;
    this.cleanT -= dt;
    if (!a) {
      if (this.cleanT <= 0) (this.cleanT = 2), this.cleanup(s);
      return;
    }
    if (s.blackout) return this.abort(s, "You wake up later. The tour did not wait.");
    if (a.kind === "husky") this.tickHusky(s, a, dt);
    else if (a.kind === "safari") this.tickSafari(s, a, dt);
    else if (a.kind === "reindeer") this.tickSleigh(s, a, dt);
    else this.tickAurora(s, a, dt);
  }

  /** A tour snowmobile left over from a reload mid-safari: take it back. */
  private cleanup(s: SimState): void {
    const d = driveOf(s);
    const i = d.vehicles.findIndex((v) => v.name === TOUR_SLED_NAME);
    if (i < 0) return;
    if (d.current === d.vehicles[i].id) {
      d.vehicles[i].speed = d.vehicles[i].vx = d.vehicles[i].vz = 0;
      this.o.commands.push({ type: "drive", cmd: { a: "exit" } });
      return;
    }
    d.vehicles.splice(i, 1);
  }

  private abort(s: SimState, why: string): void {
    const a = this.active;
    if (!a) return;
    if (a.kind === "safari") this.dropSled(s, a);
    this.active = null;
    toursOf(s).rideHome = true;
    this.o.toast(why, "bad");
  }

  private pin(s: SimState, x: number, z: number, yaw: number): void {
    const p = s.player;
    p.x = x;
    p.z = z;
    p.y = this.o.world.heightAt(x, z);
    p.yaw = yaw;
    p.vx = p.vy = p.vz = 0;
    p.speed = 0;
    p.grounded = true;
  }

  private finish(s: SimState, id: TourId, value: number | null, detail: string, better: (a: number, b: number) => boolean): boolean {
    const t = toursOf(s);
    t.done[id] = (t.done[id] ?? 0) + 1;
    t.rideHome = true;
    let pb = false;
    if (value !== null) {
      const old = t.best[id];
      pb = old === undefined || better(value, old);
      if (pb) t.best[id] = value;
      reportScore(TOURS[id].board, value, detail);
    }
    this.log.push({ id, board: TOURS[id].board, value, detail });
    return pb;
  }

  // ---------------------------------------------------------------- husky

  private startHusky(s: SimState): void {
    toursOf(s).booked = null;
    const run = newHuskyRun(this.sites.husky.loop);
    this.active = { kind: "husky", run, dist: 0, age: 0 };
    this.wasFwd = true; // W held while pressing E must not release the hook at once
    this.pin(s, run.x + Math.sin(run.yaw) * SLED.footZ, run.z + Math.cos(run.yaw) * SLED.footZ, run.yaw);
    this.say(MUSHER, MUSHER_BRIEF, this.view.musherAt());
    if (TOUCH) this.o.toast("Stick: left / right lean, back brake, forward kick, hard forward run behind.", "info");
    this.barkT = 0;
  }

  private tickHusky(s: SimState, a: HuskyAct, dt: number): void {
    const r = a.run;
    const p = s.player;
    const w = this.o.world;
    a.age += dt;
    if (r.phase !== "off" && p.mode !== "walk") {
      // knocked over / arrested / anything else: that counts as falling off
      r.phase = "off";
      r.falls++;
      r.offT = 0;
      r.stopS = Math.min(this.sites.husky.loop.len - 0.1, r.s + 30);
    }
    const inp = r.phase === "off" ? IDLE : this.inp;
    stepHusky(r, inp, this.sites.husky.loop, (x, z) => w.heightAt(x, z), dt, Math.random());
    this.inp.go = false;
    a.dist += r.v * dt;
    for (const ev of r.ev) {
      if (ev === "start") {
        audio.play("dogBark", { x: r.x, y: p.y + 0.5, z: r.z }, { gain: 0.9, ref: 8 });
      } else if (ev === "fall") {
        const fx = -Math.sin(r.yaw),
          fz = -Math.cos(r.yaw);
        const side = r.why === "tip" ? Math.sign(r.roll || 1) * -1.5 : 0;
        p.vx = fx * r.v * 0.55 + Math.cos(r.yaw) * side;
        p.vz = fz * r.v * 0.55 - Math.sin(r.yaw) * side;
        p.speed = Math.hypot(p.vx, p.vz);
        crash(s);
        s.stats.fun += 4;
        if (r.falls === 1) {
          const m = remember(s, "musherFall");
          this.o.toast(`${pick(MUSHER_LINES_OFF)}${m ? ` Memory: ${tag(m)}.` : ""}`, "info");
        }
      } else if (ev === "tangle") {
        this.o.toast("The sled ran into the dogs. Tangle. Brake on the downhills.", "bad");
        audio.play("dogBark", { x: r.x, y: p.y + 0.5, z: r.z }, { gain: 0.8, ref: 8, pitch: 1.2 });
      } else if (ev === "tired") {
        this.o.toast(
          TOUCH ? "The team is out of breath. Help them on the hills: stick forward." : "The team is out of breath. Help on the hills: W kick, Shift run.",
          "info",
        );
      } else if (ev === "kick" && r.v < 6) audio.play("step", { x: p.x, y: p.y, z: p.z }, { gain: 0.5 });
      else if (ev === "finish") audio.play("cheer", { x: r.x, y: p.y + 1, z: r.z }, { gain: 0.35, ref: 12 });
    }
    if (r.phase === "off") {
      if (r.offT > 150 || Math.hypot(p.x - r.x, p.z - r.z) > 220)
        this.endHusky(s, false, "The dogs went home without you. Kaisa has seen worse. Not much worse.");
      return;
    }
    const back = r.running ? 1.75 : SLED.footZ;
    this.pin(s, r.x + Math.sin(r.yaw) * back, r.z + Math.cos(r.yaw) * back, r.yaw);
    if (r.phase === "finish" && r.v < 0.05 && r.s >= this.sites.husky.loop.len - 2) this.endHusky(s, true);
  }

  private endHusky(s: SimState, done: boolean, why?: string): void {
    const a = this.active;
    if (a?.kind !== "husky") return;
    const r = a.run;
    this.active = null;
    if (!done) {
      toursOf(s).rideHome = true;
      if (why) this.o.toast(why, "info");
      return;
    }
    this.finish(s, "husky", r.time, r.falls ? `${r.falls} fall${r.falls > 1 ? "s" : ""}` : "clean run", (x, y) => x < y);
    s.stats.fun += 25 + (r.falls ? 0 : 10);
    const mem = [remember(s, "musher"), r.time < 110 ? remember(s, "musherFast") : null].filter(Boolean);
    this.o.toast(
      `Husky loop: ${fmtLap(r.time)}${r.falls ? `, ${r.falls} fall${r.falls > 1 ? "s" : ""}` : ", clean run"}.${mem.length ? ` Memory: ${mem.map(tag).join(", ")}.` : ""}`,
      "good",
    );
    // step off to the side of the sled
    const p = s.player;
    V.set(p.x - Math.cos(r.yaw) * 1.1, 0, p.z + Math.sin(r.yaw) * 1.1);
    this.pin(s, V.x, V.z, r.yaw);
  }

  // ---------------------------------------------------------------- snowmobile safari

  private startSafari(s: SimState): void {
    const d = driveOf(s);
    const p = s.player;
    const w = this.o.world;
    if (d.current >= 0 || d.ride) return;
    toursOf(s).booked = null;
    for (let i = d.vehicles.length - 1; i >= 0; i--) if (d.vehicles[i].name === TOUR_SLED_NAME) d.vehicles.splice(i, 1);
    const loop = this.sites.safari.loop;
    const [x, z, yaw] = playerSlot(loop, 0);
    const v: VehicleState = {
      id: d.nextId++,
      kind: "snowmobile",
      name: TOUR_SLED_NAME,
      color: "#d9a400",
      x,
      y: w.heightAt(x, z),
      z,
      yaw,
      vx: 0,
      vz: 0,
      steer: 0,
      speed: 0,
      damage: 0,
      propId: -1,
      stuckT: 0,
      braking: false,
      drift: 0,
      stolen: false,
      snow: 0,
      screen: 0,
      frost: 0,
      buried: false,
      entered: true,
    };
    d.vehicles.push(v);
    this.leftSled = null;
    // stand next to it, then swing a leg over (the sim's own enter command)
    this.pin(s, x - Math.cos(yaw) * 1.0, z + Math.sin(yaw) * 1.0, yaw);
    this.o.commands.push({ type: "drive", cmd: { a: "enterOwn", id: v.id } });
    this.active = { kind: "safari", run: newConvoy(loop, 0), vehId: v.id, over: false, age: 0 };
    this.guideSay(GUIDE_BRIEF);
    void p;
  }

  private guideSay(text: string): void {
    const a = this.active;
    const g = a?.kind === "safari" ? a.run.guide : null;
    const at = this.view.guideAt();
    this.say(GUIDE, text, at ?? (g ? { x: g.x, z: g.z } : null), 90);
  }

  private pickGuide(lines: string[]): string {
    let l = pick(lines);
    if (l === this.lastGuide && lines.length > 1) l = lines[(lines.indexOf(l) + 1) % lines.length];
    this.lastGuide = l;
    return l;
  }

  private tickSafari(s: SimState, a: SafariAct, dt: number): void {
    const d = driveOf(s);
    const p = s.player;
    const r = a.run;
    const t = this.sites.safari;
    a.age += dt;
    const v = d.vehicles.find((q) => q.id === a.vehId) ?? null;
    if (a.over) {
      // result is in: off the sled, then it goes back to the fleet
      if (p.mode !== "drive" || d.current !== a.vehId) {
        this.dropSled(s, a);
        this.active = null;
      } else if (v && Math.abs(v.speed) < 4) this.o.commands.push({ type: "drive", cmd: { a: "exit" } });
      return;
    }
    if (!v) return this.abort(s, "Your rental snowmobile is gone. So is the deposit. Tour over.");
    const mounted = p.mode === "drive" && d.current === a.vehId;
    if ((v.damage >= 100 || (v.flip && v.flip.rest)) && r.phase !== "killed") {
      r.phase = "killed";
      r.ev.length = 0;
      this.killed(s, a, v, `You bent the rental. ${GUIDE} looks at it for a long time. "Insurance says no." Tour over.`);
      return;
    }
    stepConvoy(r, { x: mounted ? v.x : p.x, z: mounted ? v.z : p.z, speed: mounted ? Math.abs(v.speed) : 0, mounted }, t.loop, t.stopS, t.loop.len, dt);
    for (const ev of r.ev) {
      if (ev === "go") this.guideSay("Follow me. Slowly. This is not a race. It is never a race.");
      else if (ev === "overtake") this.guideSay(this.pickGuide(GUIDE_OVERTAKE));
      else if (ev === "off") this.guideSay(this.pickGuide(GUIDE_OFF));
      else if (ev === "slow") this.guideSay(this.pickGuide(GUIDE_SLOW));
      else if (ev === "close" || ev === "bump") this.guideSay(ev === "bump" ? "That was my sled. I felt that." : GUIDE_CLOSE[0]);
      else if (ev === "break") this.guideSay(GUIDE_BREAK);
      else if (ev === "resume") {
        if (!r.ate) this.guideSay("No sausage? More for me. Helmets on, same order back.");
      } else if (ev === "kill") this.killed(s, a, v, GUIDE_KILL);
      else if (ev === "finish") this.endSafari(s, a, v);
    }
    if (r.phase === "break" && mounted && (r.ate || r.breakT > 35)) resumeConvoy(r);
  }

  private dropSled(s: SimState, a: SafariAct): void {
    const d = driveOf(s);
    const i = d.vehicles.findIndex((q) => q.id === a.vehId);
    if (i < 0) return;
    const v = d.vehicles[i];
    if (d.current === v.id) return; // still sitting on it (cleanup() takes it later)
    this.leftSled = { x: v.x, z: v.z, yaw: v.yaw };
    d.vehicles.splice(i, 1);
  }

  private killed(s: SimState, a: SafariAct, v: VehicleState, text: string): void {
    v.speed = v.vx = v.vz = 0;
    a.over = true;
    s.stats.fun += 6;
    toursOf(s).rideHome = true;
    const m = remember(s, "killswitch");
    this.o.toast(`${text}${m ? ` Memory: ${tag(m)}.` : ""}`, "bad");
    this.log.push({ id: "safari", board: TOURS.safari.board, value: null, detail: "killed" });
  }

  private endSafari(s: SimState, a: SafariAct, v: VehicleState): void {
    const r = a.run;
    v.speed = v.vx = v.vz = 0;
    a.over = true;
    const detail = `${r.overtakes} overtake${r.overtakes === 1 ? "" : "s"}, ${r.offs} off the trail`;
    this.finish(s, "safari", r.score, detail, (x, y) => x > y);
    s.stats.fun += 20 + Math.round(r.score / 5);
    const mem = [r.overtakes + r.offs === 0 ? remember(s, "convoy") : null, r.score >= 90 ? remember(s, "convoyStar") : null].filter(Boolean);
    const verdict =
      r.score >= 90
        ? `"A duckling. Finally."`
        : r.score >= 60
          ? `"Acceptable. Mostly behind me."`
          : r.score >= 30
            ? `"You were on the tour. Technically."`
            : `"I have guided reindeer with more discipline."`;
    this.o.toast(`Convoy score ${r.score}/100. ${GUIDE}: ${verdict}${mem.length ? ` Memory: ${mem.map(tag).join(", ")}.` : ""}`, "good");
  }

  // ---------------------------------------------------------------- reindeer sleigh + farm

  private startSleigh(s: SimState): void {
    toursOf(s).booked = null;
    for (const d of this.herd) d.fed = false;
    const a: SleighAct = {
      kind: "reindeer",
      phase: "ride",
      s: 0,
      v: 0,
      stopT: 0,
      stopped: false,
      lineT: 3.5,
      line: Math.floor(Math.random() * HERDER_LINES.length),
      lichen: 0,
      feedT: -1,
      fedAll: false,
      juice: false,
      farmT: 0,
      x: 0,
      z: 0,
      yaw: 0,
    };
    this.active = a;
    this.placeSleigh(a);
    this.pinSeat(s, a.x, a.z, a.yaw, SLEIGH.guestZ);
    if (TOUCH) this.o.toast("Sit back. Drag to look around; the phone camera works from the sleigh.", "info");
  }

  private placeSleigh(a: SleighAct): void {
    pathAt(this.sites.reindeer.loop, a.s, P);
    a.x = P.x;
    a.z = P.z;
    a.yaw = Math.atan2(-P.tx, -P.tz);
  }

  private pinSeat(s: SimState, x: number, z: number, yaw: number, back: number): void {
    this.pin(s, x + Math.sin(yaw) * back, z + Math.cos(yaw) * back, yaw);
  }

  private tickSleigh(s: SimState, a: SleighAct, dt: number): void {
    const p = s.player;
    const loop = this.sites.reindeer.loop;
    if (a.phase === "ride") {
      if (p.mode !== "walk") {
        a.phase = "farm"; // knocked out of the sleigh: the ride is over, the farm is still yours
        return;
      }
      const left = loop.len - 0.3 - a.s;
      let want = left <= 0 ? 0 : Math.min(2.8, Math.sqrt(2 * 0.5 * left) + 0.1);
      // one stop on the way: lichen under the snow
      if (!a.stopped && a.s > loop.len * 0.55) {
        a.stopped = true;
        a.stopT = 6.5;
        this.say(HERDER, pick(HERDER_STOP), this.view.herderAt(a), 30);
      }
      if (a.stopT > 0) {
        want = 0;
        if (a.v < 0.05) a.stopT -= dt;
      }
      a.v += clamp(want - a.v, -1.6 * dt, 0.9 * dt);
      a.s += a.v * dt;
      this.placeSleigh(a);
      this.pinSeat(s, a.x, a.z, a.yaw, SLEIGH.guestZ);
      s.stats.warmth = clamp(s.stats.warmth + 0.6 * dt, 0, 100); // under the hide
      a.lineT -= dt;
      if (a.lineT <= 0 && a.stopT <= 0 && left > 18) {
        a.lineT = 11;
        this.say(HERDER, HERDER_LINES[a.line++ % HERDER_LINES.length], this.view.herderAt(a), 30);
      }
      this.bellT -= dt * Math.min(1, a.v);
      if (this.bellT <= 0 && a.v > 0.5) {
        this.bellT = 0.85;
        audio.play(
          "jingle",
          { x: a.x - Math.sin(a.yaw) * 2.6, y: p.y + 1, z: a.z - Math.cos(a.yaw) * 2.6 },
          { gain: 0.22, ref: 5, pitch: 1.25 + Math.random() * 0.15 },
        );
      }
      if (left <= 0.05 && a.v < 0.12) {
        a.phase = "farm";
        a.v = 0;
        this.finish(s, "reindeer", null, "ride", () => false);
        this.log.pop(); // the farm round is the scored part; the ride is logged with it
        s.stats.fun += 20;
        const m = remember(s, "sleigh");
        this.say(HERDER, HERDER_END, this.view.herderAt(a), 30);
        if (m) this.o.toast(`Trip memory: ${m}`, "good");
        // out on the right-hand side
        this.pin(s, a.x + Math.sin(a.yaw) * SLEIGH.guestZ + Math.cos(a.yaw) * 1.15, a.z + Math.cos(a.yaw) * SLEIGH.guestZ - Math.sin(a.yaw) * 1.15, a.yaw);
      }
      return;
    }
    // ---- the farm: lichen round on the clock, juice in the kota
    a.farmT += dt;
    if (a.feedT >= 0 && !a.fedAll) a.feedT += dt;
    const pd = this.sites.reindeer.paddock;
    const far = Math.hypot(p.x - pd.x, p.z - pd.z) > 120;
    if (far || a.farmT > 420 || (a.fedAll && a.juice)) {
      if (!a.fedAll) this.log.push({ id: "reindeer", board: TOURS.reindeer.board, value: null, detail: "ride only" });
      this.active = null;
    }
  }

  private fedAll(s: SimState, a: SleighAct): void {
    a.fedAll = true;
    const time = Math.round(a.feedT * 10) / 10;
    const t = toursOf(s);
    const old = t.best.reindeer;
    const pb = old === undefined || time < old;
    if (pb) t.best.reindeer = time;
    reportScore(TOURS.reindeer.board, time, "whole herd fed");
    this.log.push({ id: "reindeer", board: TOURS.reindeer.board, value: time, detail: "whole herd fed" });
    s.stats.fun += 12;
    const m = remember(s, "lichen");
    this.o.toast(`Whole herd fed in ${time.toFixed(1)} s.${m ? ` Memory: ${tag(m)}.` : ""}`, "good");
  }

  // ---------------------------------------------------------------- aurora hunt

  private startAurora(s: SimState, sled: boolean): boolean {
    const t = this.sites.aurora;
    const a: AuroraAct = {
      kind: "aurora",
      phase: sled ? "sled" : "bus",
      sled,
      s: 0,
      v: 0,
      t: 0,
      lineT: 6,
      best: 0,
      shots: 0,
      seen: 0,
      lastShot: this.o.lastShot(),
      x: 0,
      z: 0,
      yaw: 0,
    };
    if (sled) {
      this.placeReki(a);
      this.pinSeat(s, a.x, a.z, a.yaw, REKI.seatZ);
      this.say(AURORA_GUIDE, "Sit down, hold on. If you fall off, shout. I will not hear it.", { x: a.x, z: a.z }, 30);
    } else if (!this.driveIn(s, "the lake shore", t.drop[0], t.drop[1])) {
      this.o.toast("The minibus picks you up on foot, outdoors.", "info");
      return false;
    }
    toursOf(s).booked = null;
    this.active = a;
    return true;
  }

  /** the cargo sled's place on the route: the snowmobile leads by the drawbar, so the sled starts a little in */
  private placeReki(a: AuroraAct): void {
    pathAt(this.sites.aurora.route, a.s, P);
    a.x = P.x;
    a.z = P.z;
    a.yaw = Math.atan2(-P.tx, -P.tz);
  }

  private tickAurora(s: SimState, a: AuroraAct, dt: number): void {
    const p = s.player;
    const t = this.sites.aurora;
    if (a.phase === "sled") {
      if (p.mode !== "walk") return this.abort(s, "You came off the sled. Aila did not hear it. Tour over.");
      const end = t.route.len - REKI.hitch - 2.5;
      const left = end - a.s;
      const want = left <= 0 ? 0 : Math.min(7.5, Math.sqrt(2 * 1.2 * left) + 0.1);
      a.v += clamp(want - a.v, -3 * dt, 1.6 * dt);
      a.s += a.v * dt;
      this.placeReki(a);
      this.pinSeat(s, a.x, a.z, a.yaw, REKI.seatZ);
      if (left <= 0.05 && a.v < 0.15) {
        a.phase = "watch";
        a.t = 0;
        this.pin(s, a.x + Math.cos(a.yaw) * 1.3, a.z - Math.sin(a.yaw) * 1.3, a.yaw);
      }
      return;
    }
    if (a.phase === "bus") {
      if (p.mode === "walk") {
        a.phase = "watch";
        a.t = 0;
      } else if (p.mode !== "drive") return this.abort(s, "You left the minibus. The aurora hunt went on without you.");
      return;
    }
    // ---- watching the sky
    a.t += dt;
    a.seen = Math.max(a.seen, weather.aurora);
    a.lineT -= dt;
    const near = Math.hypot(p.x - t.spot.x, p.z - t.spot.z);
    if (a.lineT <= 0 && near < 40) {
      a.lineT = 15;
      const h = hourOfDay(s);
      const dusk = h > 7.6 && h < 16.4;
      const set = dusk
        ? [AURORA_LINES.dusk]
        : weather.aurora > 0.3
          ? AURORA_LINES.show
          : weather.cloud > 0.55
            ? AURORA_LINES.cloud
            : weather.activity < 0.25
              ? AURORA_LINES.quiet
              : weather.aurora > 0.08
                ? AURORA_LINES.faint
                : AURORA_LINES.wait;
      this.say(AURORA_GUIDE, pick(set), this.view.ailaAt(), 40);
    }
    if (near > 170 || a.t > 540) this.endAurora(s, a);
  }

  /** Every frame while watching: a new phone photo is judged on the spot. */
  private judgeShot(s: SimState, a: AuroraAct): void {
    const shot = this.o.lastShot();
    if (shot === a.lastShot) return;
    a.lastShot = shot;
    if (!shot || a.phase !== "watch") return;
    // how much of the northern sky the lens saw: looking north (-z) and upwards
    this.o.camera.getWorldDirection(V);
    const north = clamp(-V.z / Math.max(0.2, Math.hypot(V.x, V.z)), 0, 1);
    const up = clamp((V.y + 0.1) / 0.45, 0, 1);
    const framing = north * (0.45 + 0.55 * up);
    const aur = clamp(weather.aurora * 1.25, 0, 1);
    const score = Math.round(100 * Math.pow(aur, 0.7) * (0.3 + 0.7 * framing));
    a.shots++;
    if (score >= 8) {
      const first = a.best === 0;
      if (score > a.best) a.best = score;
      s.stats.fun += first ? 12 : 2;
      this.say(
        AURORA_GUIDE,
        score >= 70
          ? "That one goes on the office wall."
          : score >= 35
            ? "Green. Recognisably green. Good."
            : "Something is there. The camera is being polite.",
        this.view.ailaAt(),
        40,
      );
    } else {
      this.say(
        AURORA_GUIDE,
        weather.aurora > 0.15 ? "The aurora is north. That way. Behind the phone." : "A very good photo of the dark.",
        this.view.ailaAt(),
        40,
      );
    }
  }

  private endAurora(s: SimState, a: AuroraAct): void {
    this.active = null;
    if (a.best > 0) {
      this.finish(s, "aurora", a.best, `${a.shots} photo${a.shots === 1 ? "" : "s"}`, (x, y) => x > y);
      s.stats.fun += 18 + Math.round(a.best / 5);
      const m = remember(s, "aurora");
      this.o.toast(`Aurora hunt: best photo ${a.best}/100.${m ? ` Memory: ${tag(m)}.` : ""}`, "good");
    } else {
      this.finish(s, "aurora", null, a.seen > 0.3 ? "no photo" : "bust", () => false);
      s.stats.fun += 8;
      s.stats.warmth = clamp(s.stats.warmth + 25, 0, 100);
      const m = remember(s, "auroraBust");
      this.o.toast(
        `${a.seen > 0.3 ? "It was right there and you took no photo. You get hot juice." : AURORA_LINES.bust}${m ? ` Memory: ${tag(m)}.` : ""}`,
        "info",
      );
    }
  }

  // ================================================================ frame

  private say(who: string, text: string, at: { x: number; z: number } | null, range = 26): void {
    if (!at) return;
    V.set(at.x, this.o.world.heightAt(at.x, at.z) + 2, at.z);
    this.o.npcs.bubbles.say(text, V.clone(), { who, seconds: Math.min(6, 2.4 + text.length * 0.045), range, prio: 2 });
  }

  /** Before avatar.update(): stand on the runners / sit on the bench at the sled's height, not sunk into the snow. */
  pose(root: THREE.Object3D, pos: THREE.Vector3): void {
    if (!this.riding) return;
    const a = this.active!;
    const g = this.o.world.heightAt(pos.x, pos.z);
    if (a.kind === "husky") root.position.y = g + (a.run.running ? 0 : SLED.footY);
    else root.position.y = g;
  }

  /** Every frame. pos = the interpolated player position main.ts draws the avatar at. */
  update(dt: number, s: SimState, pos: THREE.Vector3, camera: THREE.Camera, off: boolean): void {
    const a = this.active;
    const p = s.player;
    const t = this.sites;
    // ---- the waypoint: only for a booked tour that has not started, and for a team that left without you
    let target: { x: number; z: number; label: string; icon: string } | null = null;
    const b = toursOf(s).booked;
    if (!off) {
      if (!a && b) {
        const at = this.startOf(b.id);
        target = { x: at.x, z: at.z, label: TOURS[b.id].startLabel, icon: "🛷" };
      } else if (a?.kind === "husky" && a.run.phase === "off" && p.mode === "walk") target = { x: a.run.x, z: a.run.z, label: "Your dog team", icon: "🐕" };
      else if (a?.kind === "safari" && a.run.phase === "break" && !a.run.ate && p.mode === "walk")
        target = { x: t.safari.fire[0], z: t.safari.fire[1], label: "Sausage break", icon: "🔥" };
    }
    (this.o.events as unknown as { tourTarget?: typeof target }).tourTarget = target;
    this.syncRoom(dt);
    this.remotes.update(dt, t.safari.loop, t.safari.stopS, t.safari.loop.len, (id) => this.o.net.remotes.map.has(id));

    if (!off && dt > 0) {
      if (a?.kind === "aurora") this.judgeShot(s, a);
      this.updateHerd(dt, s, a);
      this.sounds(dt, s, a);
      if (this.leftSled && Math.hypot(p.x - this.leftSled.x, p.z - this.leftSled.z) > 90) this.leftSled = null;
    }
    this.view.update(dt, s, pos, camera, off);
  }

  /**
   * Tell the room what cannot be seen from our own position: where the convoy's NPC sleds are, and that we are at
   * the shore on an aurora hunt (so the guide is there for everybody). Format in src/tours/remote.ts.
   */
  private syncRoom(dt: number): void {
    const a = this.active;
    let code = 0,
      data: number[] | null = null,
      every = CONVOY_SEND_S;
    if (a?.kind === "safari") {
      data = encodeConvoy(a.run);
      code = data[0];
    } else if (a?.kind === "aurora" && a.phase === "watch") {
      code = 40;
      data = [40, a.sled ? 1 : 0];
      every = AURORA_SEND_S;
    }
    this.sendT -= dt;
    if (!data) {
      if (this.sentCode) this.o.net.sendQuest("leave", TOURS_QID, [this.sentCode]);
      this.sentCode = 0;
      return;
    }
    if (code !== this.sentCode || this.sendT <= 0) {
      if (this.o.net.sendQuest("prog", TOURS_QID, data)) {
        this.sentCode = code;
        this.sendT = every;
      } else this.sendT = 1;
    }
  }

  private sounds(dt: number, s: SimState, a: TourAct | null): void {
    const p = s.player;
    const y = this.sites.husky.yard;
    const d = Math.hypot(p.x - y.x, p.z - y.z);
    if (d > 140 || s.interior) return;
    // the yard: frantic while a team waits on the hook, the odd bark otherwise; running dogs are silent
    const hype = a?.kind === "husky" && a.run.phase === "ready";
    this.barkT -= dt;
    if (this.barkT > 0) return;
    this.barkT = hype ? 0.25 + Math.random() * 0.45 : d < 40 ? 2.5 + Math.random() * 5 : 7 + Math.random() * 9;
    if (a?.kind === "husky" && a.run.phase === "run" && d > 50) return;
    const ang = Math.random() * 6.28,
      r = Math.random() * 8;
    const src =
      hype && Math.random() < 0.5
        ? { x: a.run.x - Math.sin(a.run.yaw) * 5, z: a.run.z - Math.cos(a.run.yaw) * 5 }
        : { x: y.x + Math.cos(ang) * r, z: y.z + Math.sin(ang) * r };
    const howl = Math.random() < (hype ? 0.12 : 0.08);
    audio.play(
      howl ? "dogHowl" : "dogBark",
      { x: src.x, y: p.y + 0.4, z: src.z },
      { gain: howl ? 0.5 : hype ? 0.75 : 0.5, ref: howl ? 20 : 9, pitch: 0.85 + Math.random() * 0.4, reverb: 0.2 },
    );
  }

  /** (ride) A paddock reindeer left outside after a ride: to the gate (east side), then in. False once it is home. */
  private walkHome(d: Deer, dt: number): boolean {
    const pd = this.sites.reindeer.paddock;
    const r = Math.hypot(d.x - pd.x, d.z - pd.z);
    if (r < PADDOCK_R - 2.5) {
      d.out = false;
      return false;
    }
    // outside: to a point 3 m out from the gate; at the gate: straight in
    const gx = pd.x + PADDOCK_R + 3,
      gz = pd.z;
    const atGate = Math.hypot(d.x - gx, d.z - gz) < 2.5 || (r < PADDOCK_R + 1 && d.x > pd.x + PADDOCK_R - 3);
    const tx = atGate ? pd.x + 4 : gx,
      tz = atGate ? pd.z : gz;
    let da = Math.atan2(-(tx - d.x), -(tz - d.z)) - d.yaw;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    d.yaw += da * Math.min(1, dt * 2.5);
    d.v += ((r > 40 ? 2.6 : 1.2) - d.v) * Math.min(1, dt * 2);
    const P = new THREE.Vector3(d.x - Math.sin(d.yaw) * d.v * dt, 0, d.z - Math.cos(d.yaw) * d.v * dt);
    if (this.o.world.collide(P, 0.45)) d.yaw += dt * 1.2; // round the fence / whatever is in the way
    if (Number.isFinite(P.x + P.z)) (d.x = P.x), (d.z = P.z);
    d.phase += d.v * dt * 4.2;
    d.graze = Math.max(0, d.graze - dt);
    d.spook = 0;
    return true;
  }

  /** The paddock herd: wander, come for lichen, shy away from anyone running at them. */
  private updateHerd(dt: number, s: SimState, a: TourAct | null): void {
    const p = s.player;
    const pd = this.sites.reindeer.paddock;
    if (Math.hypot(p.x - pd.x, p.z - pd.z) > 160 && !this.herd.some((d) => d.out)) return; // (ride) a reindeer let out still walks home
    const lichen = a?.kind === "reindeer" && a.phase === "farm" ? a.lichen : 0;
    const pv = Math.hypot(p.vx, p.vz);
    const R = PADDOCK_R - 2.2;
    for (const d of this.herd) {
      if (d.ridden) continue; // (ride) under a rider (src/player/reindeerRide.ts)
      if (d.out && this.walkHome(d, dt)) continue; // (ride) let out of the paddock: home through the gate
      d.t -= dt;
      const dx = p.x - d.x,
        dz = p.z - d.z;
      const pdist = Math.hypot(dx, dz);
      let speed = 0;
      let tx = d.tx,
        tz = d.tz;
      if (d.eatT > 0) {
        d.eatT -= dt;
        d.graze += (1 - d.graze) * Math.min(1, dt * 3);
        d.v += (0 - d.v) * Math.min(1, dt * 4);
        continue;
      }
      if (pv > 3.3 && pdist < 7 && p.mode === "walk") d.spook = 3.5;
      if (d.spook > 0) {
        d.spook -= dt;
        // away from the runner, but inside the fence
        tx = d.x - (dx / (pdist || 1)) * 6;
        tz = d.z - (dz / (pdist || 1)) * 6;
        speed = 3.4;
      } else if (lichen > 0 && !d.fed && pdist < 16) {
        tx = p.x;
        tz = p.z;
        speed = pdist > 1.7 ? 1.25 : 0;
      } else {
        if (d.t <= 0) {
          d.t = 4 + Math.random() * 9;
          const ang = Math.random() * 6.28,
            r = Math.sqrt(Math.random()) * R;
          d.tx = pd.x + Math.cos(ang) * r;
          d.tz = pd.z + Math.sin(ang) * r;
          tx = d.tx;
          tz = d.tz;
        }
        speed = Math.hypot(tx - d.x, tz - d.z) > 0.6 ? 0.75 : 0;
      }
      // keep the target inside the fence
      const tr = Math.hypot(tx - pd.x, tz - pd.z);
      if (tr > R) (tx = pd.x + ((tx - pd.x) / tr) * R), (tz = pd.z + ((tz - pd.z) / tr) * R);
      const ex = tx - d.x,
        ez = tz - d.z,
        el = Math.hypot(ex, ez);
      if (el < 0.4) speed = 0;
      if (el > 0.05) {
        let da = Math.atan2(-ex, -ez) - d.yaw;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        d.yaw += da * Math.min(1, dt * (speed > 2 ? 5 : 2.2));
      }
      d.v += (speed - d.v) * Math.min(1, dt * 2.5);
      d.x -= Math.sin(d.yaw) * d.v * dt;
      d.z -= Math.cos(d.yaw) * d.v * dt;
      const rr = Math.hypot(d.x - pd.x, d.z - pd.z);
      if (rr > R + 0.6) (d.x = pd.x + ((d.x - pd.x) / rr) * (R + 0.6)), (d.z = pd.z + ((d.z - pd.z) / rr) * (R + 0.6));
      d.phase += d.v * dt * 4.2;
      // idle animals graze now and then
      const wantGraze = d.v < 0.1 && d.spook <= 0 && !(lichen > 0 && !d.fed && pdist < 6) && Math.sin(d.t * 0.7 + d.phase * 0.1) > 0.2 ? 1 : 0;
      d.graze += (wantGraze - d.graze) * Math.min(1, dt * 1.5);
    }
  }

  // ================================================================ phone app

  phoneApp(): { name: string; sub: string; color: string; title: string; foot: string; render: (body: HTMLElement, full: boolean) => void } {
    let key = "";
    const app = {
      name: "Safaris",
      sub: "tours · shuttle",
      color: "#20382c",
      title: COMPANY_SHORT,
      foot: COMPANY_SLOGAN,
      render: (body: HTMLElement, full: boolean): void => {
        const s = this.o.getState();
        const t = toursOf(s);
        const a = this.active;
        const k = `${t.booked?.id ?? ""}:${t.booked?.sled ?? ""}:${a?.kind ?? ""}:${t.rideHome ? 1 : 0}:${Math.floor(hourOfDay(s))}:${Math.round(s.stats.money)}:${t.memories.length}`;
        if (!full && k === key) return;
        key = k;
        let html = "";
        if (a) html += `<div class="ph-card hi">On tour: <b>${esc(TOURS[a.kind].name)}</b>. Phones away, mittens on.</div>`;
        else if (t.booked) {
          const d = TOURS[t.booked.id];
          const at = this.startOf(t.booked.id);
          const dist = Math.hypot(at.x - s.player.x, at.z - s.player.z);
          const bus = t.booked.id === "aurora" && !t.booked.sled;
          html += `<div class="ph-card hi">Ticket: <b>${esc(d.name)}</b>${bus ? " by minibus" : t.booked.id === "aurora" ? " by sled" : ""} · ${hoursText(d)}<br>${bus ? "The minibus leaves when you say so." : `Start: ${dist < 1000 ? `${Math.round(dist)} m` : `${(dist / 1000).toFixed(1)} km`} away, at the safari base.`}</div>`;
          html += `<button class="ph-row" data-a="go"><span>🚐</span><span class="n">${bus ? "Minibus to the lake shore" : "Shuttle to the safari base"}</span><span class="m">included</span></button>`;
          html += `<button class="ph-row" data-a="refund"><span>✕</span><span class="n">Cancel the ticket</span><span class="m">refund €${Math.floor(t.booked.paid * 0.8)}</span></button>`;
        } else
          html += `<div class="ph-card">Book here, at the kiosk by the square, or pay on the spot at the safari base west of Sirkka. You have <b>€${Math.round(s.stats.money)}</b>.</div>`;
        if (!a && t.rideHome)
          html += `<button class="ph-row" data-a="home"><span>🚐</span><span class="n">Shuttle back to the village</span><span class="m">included</span></button>`;
        html += `<div class="ph-sec">Tours</div>`;
        const opts: { id: TourId; sled: boolean }[] = [];
        for (const id of TOUR_IDS) for (const sled of id === "aurora" ? [false, true] : [false]) opts.push({ id, sled });
        opts.forEach((o, i) => {
          const d = TOURS[o.id];
          const why = a ? "On a tour already." : bookBlock(s, o.id, o.sled);
          const best = t.best[o.id];
          const bt =
            best === undefined
              ? ""
              : o.id === "husky"
                ? ` · best ${fmtLap(best)}`
                : o.id === "reindeer"
                  ? ` · best ${best.toFixed(1)} s`
                  : ` · best ${best}/100`;
          const nm = o.id === "aurora" ? `${d.name}, ${o.sled ? "snowmobile sled" : "minibus"}` : d.name;
          html += `<button class="ph-row" data-i="${i}" ${why ? `disabled title="${esc(why)}"` : ""}><span></span><span class="n">${esc(nm)}<br><small style="opacity:.75">${hoursText(d)}${isOpen(s, o.id) ? "" : " · closed now"}${o.sled ? "" : esc(bt)}</small></span><span class="m">€${priceOf(o.id, o.sled)}</span></button>`;
        });
        if (t.memories.length) {
          html += `<div class="ph-sec">Trip memories · ${t.memories.length}/${Object.keys(MEMORIES).length}</div>`;
          html += `<div class="ph-card">${t.memories.map((m) => esc(MEMORIES[m] ?? m)).join("<br>")}</div>`;
        }
        body.innerHTML = html;
        body.querySelectorAll<HTMLButtonElement>("button[data-i]").forEach((btn) => {
          btn.onclick = () => {
            const o = opts[Number(btn.dataset.i)];
            if (o && this.buy(this.o.getState(), o.id, o.sled)) app.render(body, true);
          };
        });
        const on = (sel: string, fn: () => void) => {
          const el = body.querySelector<HTMLButtonElement>(sel);
          if (el) el.onclick = fn;
        };
        on("button[data-a=go]", () => {
          this.o.closePhone();
          this.shuttleToTour(this.o.getState());
        });
        on("button[data-a=home]", () => {
          this.o.closePhone();
          this.shuttleHome(this.o.getState());
        });
        on("button[data-a=refund]", () => {
          const st = this.o.getState();
          const tt = toursOf(st);
          if (tt.booked) (st.stats.money += Math.floor(tt.booked.paid * 0.8)), (tt.booked = null);
          app.render(body, true);
        });
      },
    };
    return app;
  }
}

const IDLE: HuskyInput = { steer: 0, brake: false, kick: false, run: false, go: false };
/** the timed part of the husky loop ends this far before the start line */
export const HUSKY_FINISH_BEFORE = FINISH_BEFORE;
void pathNear;
void H;
