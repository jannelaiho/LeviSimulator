/**
 * (ride) Riding a reindeer. Walk up to one of the roadside herds (src/npc/reindeer.ts) and press E (touch: the
 * action button). Whether it lets you on depends on the animal and on you: the herder's herd is used to people,
 * a wild-ish one may bolt or let you on just to buck you off; running up to it, being drunk or a jumpy animal
 * (limping after a car, just bolted) all make it worse.
 *
 * On its back the keys ask, the reindeer decides: W walk on / trot, Shift (touch: stick right forward) gallop,
 * A / D turn (it turns slowly, slower still at the gallop), S whoa / back up, Q pat it (calms it), E get off
 * (at speed that is a jump). It won't climb anything steep, picks its way down steep slopes, tires at the gallop
 * and slows to a trot / walk until it has its breath back, stops to graze when left alone, collides with the world
 * like the herd does, and now and then decides it has had enough and bucks: hang on or get thrown (the normal fall,
 * src/sim/fall.ts, after a real flight through the air). Riding into something solid at speed throws you too.
 *
 * Glue like the tours (src/tours/index.ts): the player stays in mode "walk" and is pinned to the reindeer every
 * tick, steer() takes the keys before step(), tick() runs the animal after it, frame() draws it under the rider,
 * the avatar wears the astride pose through the emote hook. The ridden animal is taken out of its herd meanwhile
 * (no one can shoot or crash into it twice) and handed back where the ride ends.
 *
 * Multiplayer: no new message and no worker change. In mode "walk" WireState.vcol is free, so it carries the
 * reindeer's size / tint / bucking (protocol.ts mountToWire); speed / steer / yaw are the animal's. Other clients
 * draw a reindeer under the rider with the same gait (remotes.ts remoteMount) and, when the ride ends (dismount,
 * bucked off), let it run off riderless for a few seconds. Old clients see a fast runner.
 *
 * Four herds to ride (MountSource): the roadside herds (wild-ish, or the herder's tame one), the forest herder's
 * herd (src/npc/forestLife.ts; tame, but he shouts and it is heat), and the safari farm's paddock herd
 * (src/tours; very tame). Ride a paddock reindeer out of the paddock (through the gate, or jump the fence at a
 * canter) and Antti charges you for an "unofficial tour"; the further from the farm, the harder it pulls for home,
 * and once you are off it walks back in through the gate by itself. The sleigh reindeer of a running safari is not
 * in the herd, so it can't be ridden.
 *
 * The animal looks where it goes: unless you force it on at the gallop it slows and swerves round what is ahead
 * (props, fences, buildings, trunks), jumps a snowbank or the paddock fence at a canter, and only slams into
 * something (and throws you) when you gallop it straight at it. `smart = false` = the old dumb animal (tests).
 *
 * Anything else that takes the player (a car, a punch, the police, a teleport, a minigame, a conga, the ice, a
 * lift, a door) ends the ride cleanly: the reindeer goes back to its herd, the rider lands on their feet beside it
 * (or on the ground, knocked down) and nothing stays pinned.
 *
 * Touch (src/ui/touch.ts can use it): `mounted`, `setGait(0..3 | null)` (stand / walk / trot / gallop held without
 * the stick; null = the stick decides), `gaitState()`.
 *
 * Behind RIDE_ENABLED (src/flags.ts) at the call sites in main.ts.
 */
import * as THREE from "three";
import type { Command, SimInput, SimState } from "../sim";
import { crash } from "../sim/physics";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { Look, Pose } from "../npc/rig";
import { reindeerTint } from "../npc/reindeer";
import type { ToursGlue } from "../tours";
import { HERD, PADDOCK_R } from "../tours";
import { HERDER } from "../tours/defs";
import { wantedOf } from "../sim/wanted";
import { forestRegistry } from "../world/trees";
import { reportScore } from "../scores/report";
import { rideNow } from "./rideNow";
import { animalMove, NAV } from "../npc/animalNav";
import { OUT as WALL, wallsOf } from "../npc/walls";
import { mountFromWire, mountToWire } from "../net/protocol";
import { remoteMount } from "../net/remotes";
import { registerAction, PRIORITY, aimAt } from "./actions";
import { advanceGait, astridePose, DeerFigure, jumpHeight, jumpTime, newGait, saddleH, type DeerGait } from "./reindeerRidePose"; // (deerhit) jumpHeight / jumpTime
import { TOUCH } from "../ui/device";
import { audio } from "../audio";

export const WALK_V = 1.6;
export const TROT_V = 4.5;
export const GALLOP_V = 11;
/** how close you must be to try (m) */
const REACH = 2.6;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

const MOUNT_OK = [
  "You swing a leg over. The reindeer accepts this, for now.",
  "You're on a reindeer. Your ancestors are either proud or confused.",
  "Up you go. It smells of lichen and mild disapproval.",
];
const MOUNT_HERD = "The herder's reindeer lets you on like it's done this before. The herder has not agreed to any of this.";
const BOLT = [
  "The reindeer has other plans. They do not include you.",
  "You reach for it. It leaves, briskly, with a snort that sounds a lot like Finnish swearing.",
  "It sidesteps, looks you up and down, and trots off. Rejected by a reindeer.",
];
const RODEO = ["It lets you on. Something about the ears says this is a trap.", "You're on! The reindeer goes very still. Too still."];
const HANG_ON = ["You hang on. Barely. Yee-haw.", "It bucks, you cling to its neck like a koala. Still on!", "Rodeo survived. Your spine files a complaint."];
const THROWN = [
  "The reindeer bucks and you leave it, upwards.",
  "Launched. The reindeer watches you land and looks smug.",
  "You and the reindeer part ways, mid-air.",
];
const SLAM = ["The reindeer stops dead. You don't.", "It saw the obstacle. It assumed you had too."];
const NOPE = ["*nope*", "*snort*", "*stares at the slope*"];
const PAT = ["*content snort*", "*ear flick*", "*chews*"];
const SHORT = ["*stops short*", "*snort*", "*side-steps*"];
const HOMESICK = ["*looks back at the farm*", "*pulls for home*", "*sighs, homesick*"];
const FOREST_SHOUT = ["Hei! Se on minun poro!", "Oi! That's my reindeer!", "Perkele, bring her back!"];
const GAIT_V = [0, WALK_V, TROT_V, GALLOP_V];

/** where a mountable reindeer comes from (each herd has its own take / release) */
type Kind = "wild" | "herder" | "forest" | "paddock";
interface Cand {
  kind: Kind;
  ref: object;
  x: number;
  z: number;
  yaw: number;
  v: number;
  scale: number;
  tint: number;
  spooked: boolean;
  name: string;
}

interface Ride {
  ref: object;
  kind: Kind;
  name: string;
  ds: number;
  tint: number;
  herded: boolean;
  x: number;
  z: number;
  yaw: number;
  /** forward speed m/s (negative = backing up) */
  v: number;
  yawRate: number;
  /** 0..1 breath */
  stam: number;
  /** 0..1 how fed up it is (raises the buck chance) */
  temper: number;
  /** > 0 bucking, seconds left; scheduled buck in buckAt seconds (rodeo mount), -1 = none */
  buckT: number;
  buckAt: number;
  /** a mount it only allowed to buck you off */
  rodeo: boolean;
  /** seconds riding, metres ridden, seconds without input */
  t: number;
  dist: number;
  idle: number;
  nopeT: number;
  gait: DeerGait;
  fig: DeerFigure;
  heat: boolean;
  /** jumping (s into the jump), -1 = not; from where to where */
  hop: number;
  hopLen: number;
  /** (deerhit) what the hop is (its own fence / bank hop, or the rider's jump), its top height (m), landing recovery (s) */
  hopKind: "fence" | "bank" | "jump";
  hopH: number;
  landT: number;
  /** paddock reindeer: out of the paddock (Antti has charged you), shouts given, seconds pulling for home */
  out: boolean;
  outFar: boolean;
  homeT: number;
  /** last position the rider was pinned to (anything else moving the player ends the ride) */
  px: number;
  pz: number;
  /** hoof print stride accumulator (m) */
  prints: number;
}

interface Remote {
  fig: DeerFigure;
  gait: DeerGait;
  seen: number;
  /** last wire position: direction of travel (backing up), hoof prints */
  px: number;
  pz: number;
  dir: number;
  prints: number;
  /** riderless, running off after the ride ended */
  loose: { x: number; z: number; yaw: number; v: number; t: number } | null;
}

export interface RideOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  net: Net;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null; root: THREE.Object3D };
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** something else has the player (a tour sled, a conga line, a shot ski…): no mounting */
  busy: () => boolean;
  /** the safari farm (its paddock herd is rideable); null without tours */
  tours?: ToursGlue | null;
  /** a hoof print in the snow (src/fx/tracks.ts paw) */
  print?: (x: number, z: number, fx: number, fz: number, size: number) => void;
}

const POS = new THREE.Vector3();
const V = new THREE.Vector3();
let tqx = 0,
  tqz = 0,
  tqr = 0,
  tqHit = false;
const trunkCb = (tx: number, tz: number, tr: number): void => {
  if (!tqHit && Math.hypot(tqx - tx, tqz - tz) < tr + tqr) tqHit = true;
};

export class ReindeerRide {
  ride: Ride | null = null;
  /** thrown off: flying (after step(): the sim's fall waits until we land) */
  private air: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number } | null = null;
  private inp = { fwd: 0, turn: 0, gallop: false, jump: false }; // (deerhit) jump: Space / JUMP pressed (one pulse)
  private remotes = new Map<number, Remote>();
  private told = false;
  private camK = 0;
  private time = 0;
  /** tests: no random bucks (forceBuck() still works) */
  calm = false;
  /** the animal looks ahead (slows / swerves / jumps); false = the first version (runs into things) */
  smart = true;
  /** tests (village throw count): a slam is counted and the animal stops instead of throwing the rider */
  dryRun = false;
  /** touch: a gait held without the stick (0 stand … 3 gallop), null = the stick decides */
  touchGait: number | null = null;
  /** counters for tests */
  readonly stats = {
    mounts: 0,
    bolts: 0,
    rodeos: 0,
    bucks: 0,
    throws: 0,
    slams: 0,
    rides: 0,
    lastDist: 0,
    stops: 0,
    swerves: 0,
    hops: 0,
    jumps: 0,
    badLandings: 0,
    hits: 0,
    escapes: 0,
    ends: {} as Record<string, number>,
  };

  constructor(private o: RideOptions) {
    this.registerActions();
    o.net.mountBits = () => {
      const r = this.ride;
      if (!r || o.getState().player.mode !== "walk") return 0;
      return mountToWire(r.ds, r.tint, r.buckT > 0, r.gait.graze > 0.5, r.hop >= 0);
    };
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const r = this.ride;
      if (r && mode === "walk") {
        const look = (o.avatar as unknown as { look?: Look }).look;
        const root = o.avatar.root.position;
        return astridePose(t, {
          sc: look?.scale ?? 1,
          bulk: look?.bulk ?? 1,
          ds: r.ds,
          x: root.x,
          y: root.y,
          z: root.z,
          yaw: o.getState().player.yaw,
          fig: r.fig,
          gait: r.gait,
          time,
          seed: 0.3,
        });
      }
      return prevEm?.(t, mode, time) ?? null;
    };
    remoteMount.pose = (id, s, on, tp, look, y, time, dt) => this.remotePose(id, s, on, tp, look, y, time, dt);
  }

  get riding(): boolean {
    return !!this.ride;
  }

  /** touch / UI: on a reindeer right now */
  get mounted(): boolean {
    return !!this.ride;
  }

  /** touch: hold a gait without the stick (0 stand, 1 walk, 2 trot, 3 gallop); null = back to the stick */
  setGait(g: number | null): void {
    this.touchGait = g === null || !Number.isFinite(g) ? null : clamp(Math.round(g), 0, 3);
  }

  /** touch / HUD: what the reindeer is doing */
  gaitState(): { mounted: boolean; v: number; gait: "stand" | "walk" | "trot" | "gallop" | "back"; stam: number; held: number | null; bucking: boolean } {
    const r = this.ride;
    const v = r ? r.v : 0;
    const a = Math.abs(v);
    const gait = !r || a < 0.3 ? "stand" : v < 0 ? "back" : a < 2.6 ? "walk" : a < 7 ? "trot" : "gallop";
    return { mounted: !!r, v, gait, stam: r ? r.stam : 1, held: this.touchGait, bucking: !!r && r.buckT > 0 };
  }

  private get deer() {
    return this.o.npcs.rideDeer;
  }

  // ================================================================ herds (mount sources)

  /** the nearest reindeer in reach from any herd */
  private find(x: number, z: number): Cand | null {
    let best: Cand | null = null,
      bd = REACH;
    const m = this.deer.mountable(x, z, REACH);
    if (m) {
      bd = Math.hypot(m.x - x, m.z - z);
      best = { kind: m.herded ? "herder" : "wild", ref: m.ref, x: m.x, z: m.z, yaw: m.yaw, v: m.v, scale: m.scale, tint: m.tint, spooked: m.spooked, name: "" };
    }
    const f = this.o.npcs.forest?.rideMountable?.(x, z, REACH);
    if (f && Math.hypot(f.x - x, f.z - z) < bd) {
      bd = Math.hypot(f.x - x, f.z - z);
      best = { kind: "forest", ref: f.ref, x: f.x, z: f.z, yaw: f.yaw, v: f.v, scale: f.scale, tint: f.tint, spooked: false, name: "" };
    }
    const t = this.o.tours;
    if (t) {
      t.herd.forEach((d, i) => {
        if (d.ridden || d.eatT > 0 || d.out) return;
        const dd = Math.hypot(d.x - x, d.z - z);
        if (dd >= bd) return;
        bd = dd;
        best = {
          kind: "paddock",
          ref: d,
          x: d.x,
          z: d.z,
          yaw: d.yaw,
          v: d.v,
          scale: 0.96 + ((i + 1) % 3) * 0.04,
          tint: i % 5,
          spooked: d.spook > 0,
          name: HERD[i] ?? "",
        };
      });
    }
    return best;
  }

  private take(c: Cand): boolean {
    if (c.kind === "forest") return this.o.npcs.forest.rideTake(c.ref);
    if (c.kind === "paddock") {
      const d = c.ref as ToursGlue["herd"][number];
      if (d.ridden) return false;
      d.ridden = true;
      return true;
    }
    return this.deer.take(c.ref);
  }

  private release(r: Ride, spook: number): void {
    const v = Math.max(0, r.v);
    if (r.kind === "forest") {
      // back to the herder's herd, or (he has gone home) one of the roads' herds where the ride ended
      if (!this.o.npcs.forest.rideRelease(r.ref, r.x, r.z, r.yaw, v)) this.deer.adopt(r.x, r.z, r.yaw, r.ds, r.tint, spook);
      return;
    }
    if (r.kind === "paddock") {
      const d = r.ref as ToursGlue["herd"][number];
      const pd = this.o.tours!.sites.reindeer.paddock;
      d.x = r.x;
      d.z = r.z;
      d.yaw = r.yaw;
      d.v = v;
      d.tx = r.x;
      d.tz = r.z;
      d.spook = 0;
      d.eatT = 0;
      d.ridden = false;
      d.out = Math.hypot(r.x - pd.x, r.z - pd.z) > PADDOCK_R - 2.5; // walks home through the gate (src/tours walkHome)
      return;
    }
    this.deer.release(r.ref, r.x, r.z, r.yaw, v, spook);
  }

  private spookCand(c: Cand, secs: number): void {
    if (c.kind === "wild" || c.kind === "herder") this.deer.spook(c.ref, secs);
    else if (c.kind === "paddock") (c.ref as ToursGlue["herd"][number]).spook = secs;
    else this.say(pick(["*snort*", "*steps away*"]), c.x, c.z, 2.1 * c.scale);
  }

  // ================================================================ actions

  private target(s: SimState): Cand | null {
    const p = s.player;
    if (this.ride || this.air || p.mode !== "walk" || s.interior || s.blackout || p.pee || p.bench || (s.brawl?.downT ?? 0) > 0 || this.o.busy()) return null;
    if (wantedOf(s).bust) return null;
    return this.find(p.x, p.z);
  }

  private registerActions(): void {
    registerAction({
      id: "ride:mount",
      priority: PRIORITY.vehicle - 30,
      focus: "mobile",
      label: (s) => {
        const m = this.target(s);
        if (!m) return null;
        return m.kind === "paddock" ? `Ride ${m.name || "the farm reindeer"}` : m.kind === "wild" ? "Try to ride the reindeer" : "Ride the herder's reindeer";
      },
      aim: (s) => {
        const m = this.target(s);
        return m ? aimAt(s.player.x, s.player.z, s.player.yaw, m.x, m.z) : 0;
      },
      at: (s) => {
        // (touch3) world tag over the reindeer
        const m = this.target(s);
        return m ? { x: m.x, z: m.z } : null;
      },
      run: (s) => {
        const m = this.target(s);
        if (!m) return false;
        this.tryMount(s, m);
      },
    });
    registerAction({
      id: "ride:off",
      priority: PRIORITY.seat + 5,
      label: (s) =>
        this.ride && s.player.mode === "walk" ? (Math.abs(this.ride.v) > 3 || this.ride.buckT > 0 ? "Jump off the reindeer" : "Get off the reindeer") : null,
      run: (s) => {
        if (!this.ride) return false;
        this.dismount(s);
      },
    });
    // Q while riding: pat it (and never "skis on" in the saddle)
    registerAction({
      id: "ride:pat",
      key: "Q",
      priority: PRIORITY.skis + 20,
      label: (s) => (this.ride && s.player.mode === "walk" ? "Pat the reindeer" : null),
      run: () => {
        const r = this.ride;
        if (!r) return false;
        r.temper = Math.max(0, r.temper - 0.35);
        if (Math.random() < 0.6) this.say(pick(PAT), r.x, r.z, 2.2 * r.ds);
      },
    });
  }

  private say(text: string, x: number, z: number, h: number): void {
    V.set(x, this.o.world.heightAt(x, z) + h, z);
    this.o.npcs.bubbles.say(text, V.clone(), { small: true, seconds: 2 });
  }

  private tryMount(s: SimState, m: Cand): void {
    const p = s.player;
    const drunk = clamp(s.stats.intox / 100, 0, 1);
    const pv = Math.max(p.speed, Math.hypot(p.vx, p.vz));
    const base = m.kind === "paddock" ? 0.97 : m.kind === "herder" ? 0.88 : m.kind === "forest" ? 0.8 : 0.52;
    const chance = clamp(
      base - Math.max(0, pv - 3.3) * 0.06 - drunk * (m.kind === "paddock" ? 0.2 : 0.45) - (m.spooked ? 0.3 : 0) - (m.v > 1.5 ? 0.12 : 0),
      0.04,
      0.98,
    );
    const r = Math.random();
    if (r < chance) return this.mount(s, m, false);
    if (r < chance + (1 - chance) * 0.55) {
      this.stats.bolts++;
      this.spookCand(m, 3.5 + Math.random() * 2);
      s.stats.fun += 1;
      this.o.toast(pick(BOLT), "info");
      return;
    }
    this.mount(s, m, true);
  }

  private mount(s: SimState, m: Cand, rodeo: boolean): void {
    if (!this.take(m)) return;
    const p = s.player;
    const fig = new DeerFigure(m.scale, reindeerTint(m.tint));
    this.o.scene.add(fig.group);
    const tame = m.kind !== "wild";
    this.ride = {
      ref: m.ref,
      kind: m.kind,
      name: m.name,
      ds: m.scale,
      tint: m.tint,
      herded: tame,
      x: m.x,
      z: m.z,
      yaw: m.yaw,
      v: 0,
      yawRate: 0,
      stam: 1,
      temper: rodeo ? 0.6 : tame ? 0 : 0.15,
      buckT: 0,
      buckAt: rodeo ? 0.5 + Math.random() * 1.2 : -1,
      rodeo,
      t: 0,
      dist: 0,
      idle: 0,
      nopeT: 0,
      gait: newGait(),
      fig,
      heat: false,
      hop: -1,
      hopLen: 0.55,
      hopKind: "fence",
      hopH: 0.5,
      landT: 0, // (deerhit)

      out: false,
      outFar: false,
      homeT: 0,
      px: m.x,
      pz: m.z,
      prints: 0,
    };
    this.touchGait = null;
    rideNow.me = true;
    this.stats.mounts++;
    if (rodeo) this.stats.rodeos++;
    p.yaw = m.yaw;
    this.pin(s);
    s.stats.fun += 3;
    this.o.toast(
      rodeo
        ? pick(RODEO)
        : m.kind === "paddock"
          ? `${m.name || "The farm reindeer"} lets you on without even looking up. ${HERDER} looks up, though.`
          : m.kind === "forest"
            ? "The herder's reindeer lets you on. Somewhere behind the trees a snowmobile stops."
            : m.kind === "herder"
              ? MOUNT_HERD
              : pick(MOUNT_OK),
      "good",
    );
    if (s.stats.hasSkis && !rodeo) this.o.toast("Your skis ride across your lap. Nobody has ever looked this Lappish.", "info");
    if (!this.told) {
      this.told = true;
      this.o.toast(
        TOUCH
          ? "Stick forward: walk on / trot, all the way: gallop. Left / right: turn (slowly, it has opinions). Back: whoa. E: get off."
          : "W: walk on / trot · Shift: gallop · A / D: turn (it has opinions) · S: whoa · Q: pat it · E: get off.",
        "info",
      );
    }
    if (m.kind === "herder" || m.kind === "forest") {
      // riding off on somebody's reindeer: a small, comedic bit of heat (as punching one)
      this.ride.heat = true;
      this.o.commands.push({ type: "crime", cmd: { a: "heat", amount: 6, reason: "borrowing a herder's reindeer" } });
      const h = m.kind === "forest" ? this.o.npcs.forest.rideHerder?.() : null;
      if (h) this.shout("Herder", pick(FOREST_SHOUT), h.x, h.z);
    }
    if (m.kind === "paddock")
      this.shout(
        HERDER,
        pick([`${m.name} doesn't do tours. Inside the fence, please.`, "Ride her round the paddock if you must. Round. The. Paddock."]),
        this.farmVoice().x,
        this.farmVoice().z,
      );
  }

  /** a shouted line in a speech bubble with a name */
  private shout(who: string, text: string, x: number, z: number): void {
    V.set(x, this.o.world.heightAt(x, z) + 2, z);
    this.o.npcs.bubbles.say(text, V.clone(), { who, seconds: Math.min(6, 2.4 + text.length * 0.045), range: 40, prio: 2 });
  }

  /** where Antti shouts from (the kota by the paddock) */
  private farmVoice(): { x: number; z: number } {
    const k = this.o.tours!.sites.reindeer.kota;
    return { x: k.x, z: k.z };
  }

  /** E while riding: step off when slow, a jump (= a fall) at speed. */
  private dismount(s: SimState): void {
    const r = this.ride!;
    const p = s.player;
    if (Math.abs(r.v) > 3 || r.buckT > 0) {
      const lx = -Math.cos(r.yaw),
        lz = Math.sin(r.yaw);
      const fx = -Math.sin(r.yaw),
        fz = -Math.cos(r.yaw);
      this.o.toast(Math.abs(r.v) > 7 ? "You bail out at full gallop. Bold. Painful." : "You jump off a moving reindeer. It keeps going without you.", "bad");
      this.throwOff(s, fx * r.v * 0.75 + lx * 2, fz * r.v * 0.75 + lz * 2, 1.6, 2, "jump");
      return;
    }
    this.stepOff(
      s,
      r.dist > 40
        ? `You slide off after ${Math.round(r.dist)} m. Your thighs will remember this ride.`
        : "You slide off. The reindeer goes back to being a reindeer.",
      "off",
    );
  }

  /** off on your feet beside it (left, or right if the left is blocked); text = toast ("" = none) */
  private stepOff(s: SimState, text: string, why: string): void {
    const r = this.ride!;
    const p = s.player;
    for (const side of [1, -1]) {
      const x = r.x - Math.cos(r.yaw) * 0.9 * side,
        z = r.z + Math.sin(r.yaw) * 0.9 * side;
      POS.set(x, 0, z);
      if (!this.o.world.collide(POS, 0.35) || side === -1) {
        p.x = POS.x;
        p.z = POS.z;
        break;
      }
    }
    p.y = this.o.world.heightAt(p.x, p.z);
    p.vx = p.vz = p.vy = 0;
    p.speed = 0;
    p.steer = 0;
    if (text) this.o.toast(text, "info");
    this.end(r.herded ? 0 : 1.5, why);
  }

  /** the ride is over: the reindeer goes back to its herd (bolting for `spook` s) */
  private end(spook: number, why = "end"): void {
    const r = this.ride;
    if (!r) return;
    this.ride = null;
    this.touchGait = null;
    rideNow.me = false;
    this.stats.rides++;
    this.stats.lastDist = r.dist;
    this.stats.ends[why] = (this.stats.ends[why] ?? 0) + 1;
    r.fig.dispose();
    r.gait.hop = -1;
    this.release(r, spook);
    if (r.dist >= 50 && !this.dryRun) reportScore("town.reindeer", Math.round(r.dist), r.name ? `on ${r.name}` : ""); // (ride) scores board
  }

  /** bucked / thrown / jumped off: a flight from the saddle, then the normal fall */
  private throwOff(s: SimState, vx: number, vz: number, vy: number, spook: number, why = "thrown"): void {
    const r = this.ride!;
    const p = s.player;
    const g = this.o.world.heightAt(r.x, r.z);
    this.end(spook, why);
    crash(s, "thrown off a reindeer");
    p.x = r.x;
    p.z = r.z;
    p.y = g + saddleH(r.ds) - 0.35;
    p.vx = vx;
    p.vz = vz;
    p.vy = vy;
    p.grounded = false;
    p.crashT = 9;
    p.fall = null;
    p.steer = 0;
    p.speed = Math.hypot(vx, vz);
    this.air = { x: p.x, y: p.y, z: p.z, vx, vy, vz, t: 0 };
    this.stats.throws++;
    s.stats.fun += 4;
  }

  // ================================================================ sim

  /** Before step(): on the reindeer the keys ask the animal, the legs stay still. */
  steer(s: SimState, input: SimInput): void {
    if (!this.ride || s.player.mode !== "walk") return;
    this.inp.fwd = input.forward;
    this.inp.turn = clamp(input.right * (TOUCH ? 1.4 : 1), -1, 1);
    this.inp.gallop = input.run || (TOUCH && input.forward > 0.85);
    if (input.jump) this.inp.jump = true; // (deerhit) Space / JUMP: the reindeer jumps (tick())
    input.forward = 0;
    input.right = 0;
    input.run = false;
    input.jump = false;
    input.jumpHeld = false;
  }

  /** After step(): the reindeer moves, the rider is pinned to it (or flies, thrown off). */
  tick(s: SimState, dt: number): void {
    this.time += dt;
    if (this.air) this.fly(s, dt);
    const r = this.ride;
    if (!r) return;
    if (this.interrupted(s, r)) return;
    const p = s.player;
    const w = this.o.world;
    const drunk = clamp(s.stats.intox / 100, 0, 1);
    const inp = this.inp;
    r.t += dt;
    r.nopeT -= dt;
    r.landT = Math.max(0, r.landT - dt); // (deerhit)
    if (inp.jump) {
      // (deerhit) the rider asks for a jump: a hop at a walk, a real leap at a trot / gallop (not mid-buck, not backing up)
      inp.jump = false;
      if (r.hop < 0 && r.buckT <= 0 && r.landT <= 0 && r.v > -0.1 && r.stam > 0.04) this.startHop(r, "jump");
    }
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const h0 = w.heightAt(r.x, r.z);
    const dir = r.v < -0.1 ? -1 : 1;
    const slope = (w.heightAt(r.x + fx * 2.5 * dir, r.z + fz * 2.5 * dir) - h0) / 2.5;
    const held = this.touchGait !== null && inp.fwd > -0.15;
    const asked = Math.abs(inp.fwd) > 0.15 || Math.abs(inp.turn) > 0.15 || (held && this.touchGait! > 0);
    r.idle = asked ? 0 : r.idle + dt;
    const gallop = inp.gallop || (held && this.touchGait === 3);
    // ---- what you ask for
    let want = 0;
    if (held) want = GAIT_V[this.touchGait!];
    else if (inp.fwd > 0.15) want = inp.gallop ? GALLOP_V : TOUCH && inp.fwd < 0.5 ? WALK_V : TROT_V;
    else if (inp.fwd < -0.15) want = r.v > 0.3 ? 0 : -0.7;
    // ---- what it thinks of that
    if (slope > 0.62 && want > 0) {
      want = 0;
      if (r.nopeT <= 0) {
        r.nopeT = 6;
        this.say(pick(NOPE), r.x, r.z, 2.2 * r.ds);
        r.temper = Math.min(1, r.temper + 0.15);
      }
      // it turns across the slope instead
      const nx = w.heightAt(r.x + 1, r.z) - w.heightAt(r.x - 1, r.z),
        nz = w.heightAt(r.x, r.z + 1) - w.heightAt(r.x, r.z - 1);
      const across = Math.atan2(-nz, nx);
      const a = Math.abs(angDiff(r.yaw, across)) < Math.PI / 2 ? across : across + Math.PI;
      r.yaw += angDiff(r.yaw, a) * Math.min(1, dt * 0.8);
    } else if (slope > 0.38) want = Math.min(want, WALK_V + 0.4);
    else if (slope > 0.22) want = Math.min(want, TROT_V);
    if (slope < -0.5) want = Math.min(want, WALK_V);
    else if (slope < -0.3) want = Math.min(want, TROT_V);
    const cap = r.stam < 0.08 ? WALK_V : r.stam < 0.3 ? TROT_V + (GALLOP_V - TROT_V) * ((r.stam - 0.08) / 0.22) * 0.5 : GALLOP_V;
    want = Math.min(want, cap);
    if (r.buckT > 0) want = 0;
    // ---- a paddock reindeer out of its paddock: Antti charges you, it pulls for home
    let homeRate = 0;
    if (r.kind === "paddock" && this.o.tours) homeRate = this.homesick(s, r, dt, (k) => (want = Math.min(want, k)));
    // ---- looking ahead: slows, swerves, jumps (unless you force it on at the gallop)
    let avoidRate = 0;
    const sp0 = Math.abs(r.v);
    if (this.smart && r.hop < 0 && r.v > 1.2 && r.buckT <= 0) {
      const look = clamp(r.v * 0.9 + 1.2, 1.5, 11);
      const rad = 0.55 * r.ds;
      // straight ahead, and where it is turning to (it is a curve at the gallop, not a line)
      let dBlock = this.clearAhead(r.x, r.z, r.yaw, look, rad);
      if (Math.abs(r.yawRate) > 0.15) dBlock = Math.min(dBlock, this.clearAhead(r.x, r.z, r.yaw + r.yawRate * 0.6, look, rad));
      if (dBlock < look) {
        if (this.canJumpFence(r, dBlock, rad) && inp.fwd > 0.15) {
          if (dBlock < 0.9 + r.v * 0.2) this.startHop(r, "fence");
        } else if (!(inp.fwd > 0.15 && dBlock > r.v * 0.5 + 1 && this.lowAhead(r, dBlock, rad))) {
          // (deerhit) a low thing ahead: it keeps going (the rider may jump it), braking only close in
          // the rider's side first, then the other; at the gallop (forced) it only swerves a little
          const side = inp.turn > 0.1 ? -1 : inp.turn < -0.1 ? 1 : this.freerSide(r, rad);
          const offs = gallop ? [0.3, 0.55] : [0.35, 0.7, 1.1, 1.5];
          let found = 0;
          for (const o of offs) {
            for (const sd of [side, -side]) {
              if (this.clearAhead(r.x, r.z, r.yaw + o * sd, look, rad) >= look) {
                found = o * sd;
                break;
              }
            }
            if (found) break;
          }
          if (found) {
            avoidRate = clamp(found * 2.4, -1.8, 1.8);
            this.stats.swerves += dt;
            // a swerve is a curve, not a jump sideways: close in, it slows as well (even pushed at the gallop)
            if (!gallop || dBlock < r.v * 0.7 + 1) want = Math.min(want, Math.max(TROT_V * 0.8, dBlock * 0.8));
          } else {
            // nowhere to go: stop short of it (and say so); galloped at it, it at least drops to a trot (it can
            // only stop dead, and throw you, when you turn it into something close at speed)
            want = Math.min(want, gallop ? TROT_V * 0.8 : Math.max(0, dBlock * 0.9 - 1.2));
            if (sp0 > 3 && r.nopeT <= 0) {
              r.nopeT = 3;
              this.stats.stops++;
              this.say(pick(SHORT), r.x, r.z, 2.2 * r.ds);
            }
          }
        }
      }
    }
    // ---- snowbanks: jumped at a canter, waded at a walk
    const bankAt = (x: number, z: number) => w.snowBankAt?.(x, z) ?? 0;
    if (r.hop < 0 && r.v > 1) {
      const here = bankAt(r.x, r.z),
        ahead = bankAt(r.x + fx * 1.6, r.z + fz * 1.6);
      if (this.smart && r.v > 3.2 && ahead > 0.3 && ahead > here + 0.15 && this.clearAhead(r.x, r.z, r.yaw, r.v * 0.8 + 1.5, 0.55 * r.ds) >= r.v * 0.8 + 1.5)
        this.startHop(r, "bank"); // only with somewhere to land
      else if (here > 0.35) want = Math.min(want, 2.2);
    }
    // ---- speed
    const dv = want - r.v;
    const acc = dv > 0 ? (r.v < TROT_V ? 2.6 : 2.0) : inp.fwd < -0.15 ? 6 : avoidRate === 0 && want < r.v - 2 && this.smart ? 8 : 3.2;
    if (r.hop < 0) r.v += clamp(dv, -acc * dt, acc * dt * (r.landT > 0 ? 0.3 : 1)); // (deerhit) landing: gathers itself before speeding up
    // ---- turning: lags behind the reins, slower the faster it goes; a mind of its own (and a drunk rider's hands)
    const sp = Math.abs(r.v);
    const maxRate = sp < 0.5 ? 1.3 : sp < 2.5 ? 1.7 : sp < 6 ? 1.35 : 0.85;
    const wob = (r.herded ? 0.04 : 0.12) * Math.sin(r.t * 0.7 + 1.3) * Math.min(1, sp / 2) + drunk * 0.45 * Math.sin(r.t * 1.3);
    let wantRate = -(inp.turn + wob) * maxRate + avoidRate + homeRate;
    if (r.buckT > 0) wantRate = Math.sin(r.t * 7) * 2.2;
    if (r.hop >= 0) wantRate = 0;
    r.yawRate += (wantRate - r.yawRate) * Math.min(1, dt * 3);
    r.yaw += r.yawRate * dt;
    // ---- moving, solid like the herd (props, fences, parked cars, trunks, buildings); over it while jumping
    if (r.hop >= 0) {
      r.hop += dt;
      const mfx = -Math.sin(r.yaw),
        mfz = -Math.cos(r.yaw);
      const ox = r.x,
        oz = r.z; // (deerhit)
      r.x += mfx * r.v * dt;
      r.z += mfz * r.v * dt;
      if (r.hopKind === "jump" && this.jumpTick(s, r, ox, oz)) return; // (deerhit) the rider's jump: clears what is lower than its hooves
      POS.set(r.x, 0, r.z);
      if (r.hopKind !== "jump" && r.hop > 0.6 * r.hopLen && w.collide(POS, 0.45 * r.ds)) {
        // came down on something: a stumble, not a slam
        r.x = POS.x;
        r.z = POS.z;
        r.v *= 0.3;
        r.hop = r.hopLen;
      }
      if (r.hop >= r.hopLen) {
        r.hop = -1;
        POS.set(r.x, 0, r.z);
        const onIt = w.collide(POS, 0.55 * r.ds); // (deerhit)
        if (onIt) (r.x = POS.x), (r.z = POS.z);
        audio.play("thump", { x: r.x, y: h0, z: r.z }, { gain: 0.35, pitch: 1.3 });
        if (r.hopKind === "jump") this.jumpLand(s, r, onIt); // (deerhit)
      }
    } else if (Math.abs(r.v) > 0.01) {
      const mfx = -Math.sin(r.yaw),
        mfz = -Math.cos(r.yaw);
      const hit = animalMove(w, r, mfx * r.v * dt, mfz * r.v * dt, 0.55 * r.ds, null, dt);
      let nx = 0,
        nz = 0,
        blocked = hit;
      if (hit) (nx = NAV.nx), (nz = NAV.nz);
      if (wallsOf(w).pushOut(r.x, r.z, 0.6 * r.ds)) {
        r.x = WALL.x;
        r.z = WALL.z;
        (nx = WALL.nx), (nz = WALL.nz), (blocked = true);
      }
      if (blocked) {
        const into = -(mfx * nx + mfz * nz) * r.v;
        // forced at the gallop (or the old, dumb animal): stops dead, the rider carries on over its head
        if (into > 5.5 && (gallop || !this.smart)) {
          this.stats.slams++;
          if (this.dryRun) {
            r.v = 0;
          } else {
            this.o.toast(pick(SLAM), "bad");
            audio.play("thump", { x: r.x, y: h0 + 1, z: r.z }, { gain: 0.8, pitch: 0.8 });
            this.throwOff(s, mfx * r.v * 0.8, mfz * r.v * 0.8, 2.6, 3, "slam");
            return;
          }
        }
        if (into > 4) {
          // it digs its hooves in instead
          r.v *= 0.3;
          this.stats.stops++;
          if (r.nopeT <= 0) {
            r.nopeT = 3;
            this.say(pick(SHORT), r.x, r.z, 2.2 * r.ds);
          }
        } else if (into > 0.5) r.v *= 0.6;
        const sd = Math.sin(r.yaw) * nz - Math.cos(r.yaw) * nx >= 0 ? 1 : -1;
        r.yaw += angDiff(r.yaw, Math.atan2(nz * sd, -nx * sd)) * Math.min(1, dt * 3);
      }
    }
    r.dist += Math.abs(r.v) * dt;
    this.hoofPrints(r.x, r.z, r.yaw, Math.abs(r.v) * dt, r.ds, r);
    // ---- breath, temper, grazing
    if (sp > 7) r.stam -= dt / 24;
    else if (sp > 3) r.stam -= dt / 300;
    else r.stam += dt / 14;
    r.stam = clamp(r.stam, 0, 1);
    r.temper = Math.max(0, r.temper - dt * 0.04);
    // ---- bucking: random opinions, more when drunk or pushing a tired animal; or the rodeo it planned all along
    if (r.buckT > 0) {
      r.buckT -= dt;
      if (r.buckT <= 0) {
        const hold = (r.kind === "paddock" ? 0.8 : r.herded ? 0.65 : 0.42) - drunk * 0.35 - (r.rodeo ? 0.3 : 0) - (sp > 7 ? 0.1 : 0);
        r.rodeo = false;
        if (Math.random() < hold) {
          this.o.toast(pick(HANG_ON), "good");
          r.temper = Math.min(1, r.temper + 0.25);
          s.stats.fun += 2;
        } else {
          const side = Math.random() < 0.5 ? 1 : -1;
          const lx = -Math.cos(r.yaw) * side,
            lz = Math.sin(r.yaw) * side;
          this.o.toast(pick(THROWN), "bad");
          this.throwOff(s, fx * (r.v + 1.5) + lx * 2.2, fz * (r.v + 1.5) + lz * 2.2, 3.4, 4, "buck");
          return;
        }
      }
    } else if (r.buckAt > 0) {
      r.buckAt -= dt;
      if (r.buckAt <= 0) this.startBuck(r);
    } else if (r.t > 2.5 && !this.calm && r.hop < 0) {
      const rate = (r.kind === "paddock" ? 0.0015 : r.herded ? 0.003 : 0.012) + drunk * 0.04 + (gallop && r.stam < 0.25 ? 0.06 : 0) + r.temper * 0.08;
      if (Math.random() < rate * dt) this.startBuck(r);
    }
    advanceGait(r.gait, r.v, r.buckT > 0, r.idle > 4 && sp < 0.1, inp.turn, dt);
    r.gait.hop = r.hop >= 0 ? r.hop / r.hopLen : -1;
    r.gait.hopH = r.hop >= 0 ? r.hopH : 0.5; // (deerhit)
    r.gait.land = r.landT > 0 ? r.landT / 0.4 : 0; // (deerhit)
    this.pin(s);
  }

  /**
   * Something else took the player this tick: end the ride cleanly. True if it did.
   *  - a mode change (car, taxi, lift, crash from a car hit / a shot), a door, a blackout, the ice: hard end, the
   *    other system owns the player now
   *  - knocked down by a punch / a thrown thing (brawl downT): the knockdown plays out on the ground beside it
   *  - shoved (a push without a knockdown): it startles, maybe bucks
   *  - the police booking you, a conga line, a minigame / tour starting, peeing, sitting, a short teleport: off on
   *    your feet where you stand
   */
  private interrupted(s: SimState, r: Ride): boolean {
    const p = s.player;
    const moved = Math.hypot(p.x - r.px, p.z - r.pz);
    const ice = s.ice;
    let why = "";
    if (p.mode !== "walk") why = "mode:" + p.mode;
    else if (s.interior) why = "interior";
    else if (s.blackout) why = "blackout";
    else if (ice?.swim || ice?.rescue) why = "ice";
    else if (moved > 6) why = "teleport";
    if (why) {
      this.end(3, why);
      return true;
    }
    if ((s.brawl?.downT ?? 0) > 0) {
      // knocked flat (a punch, a bottle, a bouncer): fall off on the far side, the brawl's knockdown does the rest
      const pv = Math.hypot(p.vx, p.vz);
      const ox = pv > 0.3 ? p.vx / pv : -Math.cos(r.yaw),
        oz = pv > 0.3 ? p.vz / pv : Math.sin(r.yaw);
      POS.set(r.x + ox * 0.9, 0, r.z + oz * 0.9);
      this.o.world.collide(POS, 0.35);
      const x = POS.x,
        z = POS.z;
      this.o.toast("Knocked clean off the reindeer.", "bad");
      this.end(4, "knocked");
      p.x = x;
      p.z = z;
      p.y = this.o.world.heightAt(x, z);
      return true;
    }
    const bust = wantedOf(s).bust;
    // (freeze) right after mounting, the step's push-out (the herd standing around it, a fence, a trunk) can shove the
    // rider over 0.5 m before the first pin: that is not "put somewhere else", tick() pins the rider back
    const pushed = (r.t < 0.5 || r.hop >= 0) && moved <= 1.5; // a push-out is body-sized; a deliberate put (a minigame spot) is metres; (deerhit) mid-jump over a fence the on-foot collider pushes the pinned rider too
    const put = moved > 0.5 && !pushed;
    if (bust || this.o.busy() || p.pee || p.bench || put) {
      const text = bust
        ? "An officer helps you down off the reindeer. Firmly."
        : p.pee
          ? "You get off. Even you won't do that from the saddle."
          : put
            ? ""
            : "You hop off the reindeer.";
      if (put && !bust) {
        // put somewhere else (a minigame spot, a short teleport): the reindeer stays, you are where you were put
        const x = p.x,
          z = p.z,
          y = p.y,
          yaw = p.yaw;
        this.end(1, "moved");
        p.x = x;
        p.z = z;
        p.y = y;
        p.yaw = yaw;
        return true;
      }
      this.stepOff(s, text, bust ? "police" : p.pee ? "pee" : p.bench ? "sit" : "busy");
      return true;
    }
    if (Math.hypot(p.vx, p.vz) > 2.5 && r.buckT <= 0 && !pushed) {
      // (freeze) not the mount's own push-out
      // shoved: the reindeer startles
      r.temper = Math.min(1, r.temper + 0.5);
      if (Math.random() < 0.4 && !this.calm) this.startBuck(r);
      else this.say("*startled snort*", r.x, r.z, 2.2 * r.ds);
    }
    return false;
  }

  /** distance (m) to the first thing in the way straight ahead along yaw within look (look = clear) */
  private clearAhead(x: number, z: number, yaw: number, look: number, rad: number): number {
    const w = this.o.world;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const walls = wallsOf(w);
    for (let d = 0.45; d <= look + 1e-3; d += 0.45) {
      const px = x + fx * d,
        pz = z + fz * d;
      POS.set(px, 0, pz);
      if (w.collide(POS, rad) || walls.pushOut(px, pz, rad)) return d;
      tqx = px;
      tqz = pz;
      tqr = rad;
      tqHit = false;
      forestRegistry.current?.eachTrunk(px, pz, rad + 0.3, trunkCb);
      if (tqHit) return d;
    }
    return look;
  }

  /** (deerhit) the thing dBlock ahead is low enough for a jump at this speed (or a trot's): no wall, trunk or building */
  private lowAhead(r: Ride, dBlock: number, rad: number): boolean {
    const w = this.o.world;
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const px = r.x + fx * (dBlock + 0.2),
      pz = r.z + fz * (dBlock + 0.2);
    if (wallsOf(w).pushOut(px, pz, rad)) return false;
    tqx = px;
    tqz = pz;
    tqr = rad;
    tqHit = false;
    forestRegistry.current?.eachTrunk(px, pz, rad + 0.3, trunkCb);
    if (tqHit) return false;
    V.set(px, 0, pz);
    return !w.collide(V, rad, w.heightAt(px, pz) + jumpHeight(Math.max(r.v, TROT_V)) * r.ds);
  }

  /** with nothing asked of the reins: the side with more room */
  private freerSide(r: Ride, rad: number): number {
    const l = this.clearAhead(r.x, r.z, r.yaw + 0.7, 6, rad),
      rt = this.clearAhead(r.x, r.z, r.yaw - 0.7, 6, rad);
    return l >= rt ? 1 : -1;
  }

  /** the thing ahead is the paddock fence, and there is room to land beyond it */
  private canJumpFence(r: Ride, dBlock: number, rad: number): boolean {
    const t = this.o.tours;
    if (!t || r.v < 3.2) return false;
    const pd = t.sites.reindeer.paddock;
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const bx = r.x + fx * dBlock,
      bz = r.z + fz * dBlock;
    if (Math.abs(Math.hypot(bx - pd.x, bz - pd.z) - PADDOCK_R) > 1) return false;
    // crossing it roughly head on, and the landing beyond is clear
    const nx = (bx - pd.x) / PADDOCK_R,
      nz = (bz - pd.z) / PADDOCK_R;
    if (Math.abs(fx * nx + fz * nz) < 0.5) return false;
    POS.set(bx + fx * 1.8, 0, bz + fz * 1.8);
    return !this.o.world.collide(POS, rad);
  }

  private startHop(r: Ride, what: "fence" | "bank" | "jump"): void {
    r.hop = 0;
    r.hopKind = what; // (deerhit)
    r.hopH = 0.5;
    // long enough to carry it from here to clear of the fence / over the bank at its speed
    r.hopLen = clamp((what === "fence" ? 2.6 + 0.9 + 0.2 * r.v : 2.4) / Math.max(3, r.v), 0.35, 0.8);
    if (what === "jump") {
      // (deerhit) the rider's jump: height and time from its speed (walk ~0.35 m, gallop ~1.15 m and ~9 m long)
      r.hopH = jumpHeight(r.v);
      r.hopLen = jumpTime(r.hopH);
      r.stam = Math.max(0, r.stam - (r.v > 7 ? 0.04 : 0.01));
      this.stats.jumps++;
    }
    this.stats.hops++;
    audio.play("thump", { x: r.x, y: this.o.world.heightAt(r.x, r.z), z: r.z }, { gain: 0.25, pitch: 1.5 });
  }

  /**
   * (deerhit) One step of the rider's jump. Only what is lower than its hooves right now is cleared (world.collide's
   * feetY, as the climb / vault system stands on things): fences, benches, snow walls at the top of a gallop leap. A
   * wall, a trunk or a building is not: a mid-air smack. Something it could never have cleared at speed = the slam
   * (thrown, as galloping into it); a clipped low thing = a stumble that may spook it. True = the rider is off.
   */
  private jumpTick(s: SimState, r: Ride, ox: number, oz: number): boolean {
    const w = this.o.world;
    const u = Math.min(1, r.hop / r.hopLen);
    const gy = w.heightAt(r.x, r.z);
    const rad = 0.45 * r.ds;
    POS.set(r.x, 0, r.z);
    let hit = w.collide(POS, rad, gy + r.hopH * r.ds * Math.sin(Math.PI * u));
    let tall = false;
    if (hit) {
      V.set(r.x, 0, r.z);
      tall = w.collide(V, rad, gy + r.hopH * r.ds + 0.1); // too high even for the top of this jump
      r.x = POS.x;
      r.z = POS.z;
    }
    if (wallsOf(w).pushOut(r.x, r.z, rad)) {
      hit = tall = true;
      r.x = WALL.x;
      r.z = WALL.z;
    }
    tqx = r.x;
    tqz = r.z;
    tqr = rad;
    tqHit = false;
    forestRegistry.current?.eachTrunk(r.x, r.z, rad + 0.3, trunkCb);
    if (tqHit) {
      hit = tall = true;
      r.x = ox;
      r.z = oz;
    }
    if (!hit) return false;
    const sp = r.v;
    r.hop = -1;
    r.landT = 0.6;
    r.v *= 0.3;
    this.stats.badLandings++;
    if (tall && sp > 5.5) {
      this.stats.slams++;
      if (this.dryRun) {
        r.v = 0;
        return false;
      }
      const mfx = -Math.sin(r.yaw),
        mfz = -Math.cos(r.yaw);
      this.o.toast(pick(SLAM), "bad");
      audio.play("thump", { x: r.x, y: gy + 1, z: r.z }, { gain: 0.8, pitch: 0.8 });
      this.throwOff(s, mfx * sp * 0.8, mfz * sp * 0.8, 2.6, 3, "slam");
      return true;
    }
    audio.play("thump", { x: r.x, y: gy + 0.5, z: r.z }, { gain: 0.6, pitch: 0.9 });
    this.badLanding(r);
    return false;
  }

  /** (deerhit) down from the rider's jump: a short recovery; a steep slope or landing on something may spook it */
  private jumpLand(s: SimState, r: Ride, onIt: boolean): void {
    const w = this.o.world;
    r.landT = 0.4;
    r.v *= 0.88;
    const gx = (w.heightAt(r.x + 1, r.z) - w.heightAt(r.x - 1, r.z)) / 2,
      gz = (w.heightAt(r.x, r.z + 1) - w.heightAt(r.x, r.z - 1)) / 2;
    if (!onIt && Math.hypot(gx, gz) < 0.5) return;
    this.stats.badLandings++;
    r.v *= 0.5;
    r.landT = 0.7;
    this.badLanding(r);
    void s;
  }

  private badLanding(r: Ride): void {
    r.temper = Math.min(1, r.temper + 0.35);
    this.say(pick(["*stumbles*", "*snort*", "*wobbly landing*"]), r.x, r.z, 2.2 * r.ds);
    if (!this.calm && r.buckT <= 0 && Math.random() < 0.4) this.startBuck(r); // the buck: hang on or be thrown (tick())
  }

  /** (deerhit) src/drive/impacts.ts: the ridden reindeer as a body that hits people (null = not riding); air = height of the jump now */
  rideBody(): { x: number; z: number; yaw: number; v: number; ds: number; air: number } | null {
    const r = this.ride;
    if (!r || this.o.getState().player.mode !== "walk") return null;
    const air = r.hop >= 0 ? r.hopH * r.ds * Math.sin(Math.PI * Math.min(1, r.hop / r.hopLen)) : 0;
    return { x: r.x, z: r.z, yaw: r.yaw, v: r.v, ds: r.ds, air };
  }

  /** (deerhit) it ran into somebody (0 walk, 1 trot, 2 gallop): loses speed; at the gallop it may spook (the buck rules) */
  struck(tier: 0 | 1 | 2): void {
    const r = this.ride;
    if (!r) return;
    this.stats.hits++;
    r.v *= tier === 2 ? 0.7 : tier === 1 ? 0.65 : 0.5;
    if (tier > 0) r.temper = Math.min(1, r.temper + (tier === 2 ? 0.3 : 0.1));
    if (tier === 2 && r.buckT <= 0 && r.buckAt <= 0 && !this.calm && Math.random() < 0.25) this.startBuck(r);
  }

  /**
   * A paddock reindeer outside the fence: Antti charges you once, it pulls for home harder the further it is
   * (and won't go on beyond ~90 m). Returns the yaw rate it adds; capSpeed limits it.
   */
  private homesick(s: SimState, r: Ride, dt: number, capSpeed: (v: number) => void): number {
    const t = this.o.tours!;
    const pd = t.sites.reindeer.paddock;
    const d = Math.hypot(r.x - pd.x, r.z - pd.z);
    if (d < PADDOCK_R + 1.5) return 0;
    if (!r.out) {
      r.out = true;
      this.stats.escapes++;
      const fee = 25;
      const v = this.farmVoice();
      this.shout(
        HERDER,
        pick([`Hey! ${r.name || "She"} is not a taxi! That's ${fee} euros for the "tour".`, `Oi! Out of the paddock is the premium tour. ${fee} euros.`]),
        v.x,
        v.z,
      );
      if (s.stats.money >= fee)
        this.o.commands.push({ type: "crime", cmd: { a: "pay", amount: fee, text: `${HERDER} charges you €${fee} for an unofficial reindeer tour.` } });
      else this.o.commands.push({ type: "crime", cmd: { a: "heat", amount: 4, reason: "riding off with a farm reindeer" } });
      s.stats.fun += 3;
    }
    if (d > 60 && !r.outFar) {
      r.outFar = true;
      const v = this.farmVoice();
      this.shout(HERDER, pick([`${r.name || "She"} will bring you back. She always does.`, "Bring her back before dark!"]), v.x, v.z);
    }
    // home = the gate (east side), then in
    const gx = pd.x + PADDOCK_R + 3,
      gz = pd.z;
    const home = Math.atan2(-(gx - r.x), -(gz - r.z));
    const off = angDiff(r.yaw, home);
    const k = clamp((d - 10) / 60, 0, 1);
    if (d > 90 && Math.abs(off) > Math.PI / 2) {
      // that's far enough: it walks, and turns for home whatever you say
      capSpeed(WALK_V);
      r.homeT += dt;
      if (r.homeT > 5) {
        r.homeT = 0;
        this.say(pick(HOMESICK), r.x, r.z, 2.2 * r.ds);
      }
      return clamp(off * 2, -1.6, 1.6);
    }
    return clamp(off * 1.2, -1, 1) * k * 1.2;
  }

  /** hoof prints: a pair every stride's worth of metres (`acc` keeps the remainder) */
  private hoofPrints(x: number, z: number, yaw: number, d: number, ds: number, acc: { prints: number }): void {
    if (!this.o.print || d <= 0 || d > 3) return;
    acc.prints += d;
    const stride = 0.75 * ds;
    if (acc.prints < stride) return;
    acc.prints %= stride;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    for (const sd of [-1, 1])
      for (const a of [0.45, -0.5]) this.o.print(x + rx * sd * 0.17 * ds + fx * a * ds, z + rz * sd * 0.17 * ds + fz * a * ds, fx, fz, 1.5 * ds);
  }

  private startBuck(r: Ride): void {
    r.buckT = 1.1 + Math.random() * 0.9;
    r.buckAt = -1;
    this.stats.bucks++;
    this.say(pick(["*BRRRHH*", "*snort*", "*angry snort*"]), r.x, r.z, 2.3 * r.ds);
  }

  private pin(s: SimState): void {
    const r = this.ride!;
    const p = s.player;
    p.x = r.x;
    p.z = r.z;
    p.y = this.o.world.heightAt(r.x, r.z);
    p.yaw = r.yaw;
    p.vx = p.vz = p.vy = 0;
    p.speed = Math.abs(r.v);
    p.steer = clamp(this.inp.turn, -1, 1);
    p.grounded = true;
    r.px = p.x;
    r.pz = p.z;
  }

  /** thrown: fly through the air (step()'s fall code restarts every tick until we land, then takes over) */
  private fly(s: SimState, dt: number): void {
    const a = this.air!;
    const p = s.player;
    if (p.mode !== "crashed" || s.interior) {
      this.air = null;
      return;
    }
    a.t += dt;
    a.vy -= 9.81 * dt;
    a.vx *= 1 - 0.05 * dt;
    a.vz *= 1 - 0.05 * dt;
    const bx = a.x,
      bz = a.z;
    a.x += a.vx * dt;
    a.z += a.vz * dt;
    a.y += a.vy * dt;
    POS.set(a.x, a.y, a.z);
    if (this.o.world.collide(POS, 0.4)) {
      a.x = POS.x;
      a.z = POS.z;
      a.vx = ((a.x - bx) / Math.max(dt, 1e-3)) * 0.2;
      a.vz = ((a.z - bz) / Math.max(dt, 1e-3)) * 0.2;
    }
    p.x = a.x;
    p.z = a.z;
    p.vx = a.vx;
    p.vz = a.vz;
    p.speed = Math.hypot(a.vx, a.vz);
    p.fall = null;
    const g = this.o.world.heightAt(a.x, a.z);
    if (a.y > g && a.t < 4) {
      p.y = a.y;
      p.vy = a.vy;
      p.grounded = false;
      p.crashT = 9;
      return;
    }
    // landed: the normal fall (sim/fall.ts) starts from this velocity next tick, the impact sets the severity
    p.y = g;
    p.vy = a.vy;
    p.grounded = true;
    p.crashT = 4.2;
    this.air = null;
    audio.play("thump", { x: a.x, y: g, z: a.z }, { gain: 0.7 });
  }

  // ================================================================ frame

  /** Every frame before avatar.update(): the reindeer under the rider, the avatar root on the ground (no snow sink). */
  frame(root: THREE.Object3D, pos: THREE.Vector3, yaw: number, dt: number, time: number): void {
    const r = this.ride;
    const k = 1 - Math.exp(-4 * dt);
    this.camK += ((r ? saddleH(r.ds) - 0.35 : 0) - this.camK) * k;
    // remote reindeer nobody rides any more: run off, then go
    const now = performance.now();
    for (const [id, m] of this.remotes) {
      if (!m.loose && now - m.seen > 300) m.loose = { x: m.fig.saddle.x, z: m.fig.saddle.z, yaw: this.lastYaw.get(id) ?? 0, v: Math.max(3.5, m.gait.v), t: 0 };
      if (m.loose) this.runLoose(id, m, dt, time);
    }
    if (!r) return;
    const g = this.o.world.heightAt(pos.x, pos.z);
    root.position.y = g;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const slope = Math.atan2(this.o.world.heightAt(pos.x + fx, pos.z + fz) - this.o.world.heightAt(pos.x - fx, pos.z - fz), 2);
    r.fig.place(pos.x, g, pos.z, yaw, slope, r.gait, time, true);
  }

  /** camera target lift while mounted (m), eased */
  camLift(): number {
    return this.camK;
  }

  private lastYaw = new Map<number, number>();

  private remotePose(
    id: number,
    s: { x: number; z: number; yaw: number; speed: number; steer: number; vcol: number },
    on: boolean,
    tp: Pose,
    look: Look,
    y: number,
    time: number,
    dt: number,
  ): number | null {
    const code = on ? mountFromWire(s.vcol) : null;
    let m = this.remotes.get(id);
    if (!code) return null; // a ride that ended runs off riderless (frame())
    if (!m) {
      m = { fig: new DeerFigure(code.scale, reindeerTint(code.tint)), gait: newGait(), seen: 0, loose: null, px: s.x, pz: s.z, dir: 1, prints: 0 };
      this.o.scene.add(m.fig.group);
      this.remotes.set(id, m);
    }
    m.seen = performance.now();
    m.loose = null;
    m.fig.setLook(code.scale, reindeerTint(code.tint));
    this.lastYaw.set(id, s.yaw);
    // backing up? (the wire speed has no sign): which way it actually moved along its heading
    const mdx = s.x - m.px,
      mdz = s.z - m.pz,
      md = Math.hypot(mdx, mdz);
    if (md > 3)
      m.dir = 1; // a jump on the wire: no opinion
    else if (md > 0.004) {
      const along = (-Math.sin(s.yaw) * mdx - Math.cos(s.yaw) * mdz) / md;
      if (Math.abs(along) > 0.5) m.dir = along < 0 ? -1 : 1;
      this.hoofPrints(s.x, s.z, s.yaw, md, code.scale, m);
    }
    m.px = s.x;
    m.pz = s.z;
    advanceGait(m.gait, s.speed * m.dir, code.buck, code.graze, s.steer, dt);
    m.gait.hopH = jumpHeight(s.speed); // (deerhit) height / time from its speed, as the rider's jump (no new wire bits)
    m.gait.hop = code.hop ? Math.min(0.95, (m.gait.hop < 0 ? 0 : m.gait.hop) + dt / Math.max(0.35, jumpTime(m.gait.hopH))) : -1;
    const fx = -Math.sin(s.yaw),
      fz = -Math.cos(s.yaw);
    const w = this.o.world;
    const slope = Math.atan2(w.heightAt(s.x + fx, s.z + fz) - w.heightAt(s.x - fx, s.z - fz), 2);
    m.fig.place(s.x, y, s.z, s.yaw, slope, m.gait, time, true);
    return astridePose(tp, {
      sc: look.scale ?? 1,
      bulk: look.bulk ?? 1,
      ds: code.scale,
      x: s.x,
      y,
      z: s.z,
      yaw: s.yaw,
      fig: m.fig,
      gait: m.gait,
      time,
      seed: id * 0.37,
    });
  }

  /** a reindeer whose remote rider is gone (dismounted, bucked off, left): trots off, slows, then disappears */
  private runLoose(id: number, m: Remote, dt: number, time: number): void {
    const l = m.loose!;
    l.t += dt;
    l.v = Math.max(1.2, l.v - dt * 0.8);
    const w = this.o.world;
    if (animalMove(w, l, -Math.sin(l.yaw) * l.v * dt, -Math.cos(l.yaw) * l.v * dt, 0.5 * m.fig.scale, null, dt)) l.yaw += dt * 1.5;
    advanceGait(m.gait, l.v, false, false, 0, dt);
    const y = w.heightAt(l.x, l.z);
    m.fig.place(l.x, y, l.z, l.yaw, 0, m.gait, time, false);
    if (l.t > 12 || (!this.o.net.remotes.map.has(id) && l.t > 6)) {
      m.fig.dispose();
      this.remotes.delete(id);
      this.lastYaw.delete(id);
    }
  }

  /** tests / debugging */
  debug(): Record<string, unknown> {
    const r = this.ride;
    return {
      riding: !!r,
      air: !!this.air,
      remotes: this.remotes.size,
      stats: this.stats,
      ...(r ? { x: r.x, z: r.z, yaw: r.yaw, v: r.v, stam: r.stam, temper: r.temper, buckT: r.buckT, herded: r.herded, dist: r.dist, ds: r.ds } : {}),
    };
  }

  /** tests: it bucks now */
  forceBuck(): void {
    if (this.ride) this.startBuck(this.ride);
  }
}
