/**
 * (moose) Game-side glue for the moose (src/npc/moose.ts): tells them how the player is moving (on foot / skis /
 * in which vehicle), hears the horn and loud emotes, turns the story beats into one short toast each, and does
 * the car's side of a moose strike (mooseCarHit, called from src/drive/impacts.ts). Debug: window.__levi.moose.
 */
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { Moose, MooseEvent, MooseSense } from "../npc/moose";
import type { SimState, SimWorld, ToastKind } from "../sim/types";
import type { VehicleState } from "../sim/driveTypes";
import type { DriveSystem } from "../drive";
import { driveOf, registerImpact, VEHICLE_SPECS } from "../sim/vehicle";
import { deerThrowRider } from "../sim/impacts";
import { audio } from "../audio";

/** emotes loud enough to count as shouting (Moi!, Humppa, Jee!, Kippis!), as for the bear */
const LOUD_EMOTES = new Set([1, 3, 4, 7]);

const FIRST_SIGHT = "A moose. Two metres of knees and indifference. It has seen you. It does not care.";
const LINES: Partial<Record<MooseEvent, [string, ToastKind]>> = {
  sight: ["Hirvi. A moose, browsing the birches like it pays rent here.", "info"],
  road: ["Moose on the road. That's what the yellow triangles were about. Slow down.", "bad"],
  agitated: ["Ears back, hackles up. In moose, that means \"one more step\".", "bad"],
  charge: ["The moose charges. Running away is, for once, the right answer.", "bad"],
  bluff: ["A bluff charge. It stops two metres short. Your heart doesn't.", "info"],
  outran: ["The moose gives up and snorts. Moose don't do long chases. Bears do. Remember that.", "good"],
  calmLeave: ["The moose loses interest and wanders off into the willows.", "good"],
  scared: ["The moose doesn't like the noise and lopes off, knees everywhere.", "good"],
  hurt: ["The moose has had enough of you and leaves at a trot.", "good"],
  carHit: ["You hit a moose. 450 kg came over the bonnet. It gets up, wobbles, and leaves. Your car doesn't.", "bad"],
};
const CALF_SIGHT = "A moose cow and her calf. Give them room: mum has opinions about you.";

export class MooseGlue {
  private lastEmote = 0;
  private said = new Map<Moose, Set<MooseEvent>>();
  private toastT = -99;
  private firstDone = false;

  constructor(private o: {
    npcs: NpcSystem;
    drive: DriveSystem;
    getState: () => SimState;
    emote: () => number;
    down: () => boolean;
    toast: (text: string, kind: ToastKind) => void;
  }) {
    const herd = o.npcs.moose;
    herd.sense = () => this.sense();
    herd.onEvent = (e, m) => this.event(e, m);
    // chain the horn (src/player/bearGlue.ts set it first)
    const prev = o.drive.onHonk;
    o.drive.onHonk = (v) => {
      prev?.(v);
      herd.noise(v.x, v.z, v.kind === "kicksled" ? 20 : 80);
    };
  }

  private readonly sensed: MooseSense = { vx: 0, vz: 0, vehicle: null, down: false };
  private readonly veh = { kind: "", speed: 0 };

  private sense(): MooseSense {
    const s = this.o.getState();
    const p = s.player;
    const v = this.o.drive.driving(s);
    const em = this.o.emote();
    if (em !== this.lastEmote) {
      if (LOUD_EMOTES.has(em) && p.mode !== "inside") this.o.npcs.moose.noise(p.x, p.z, 45);
      this.lastEmote = em;
    }
    const o = this.sensed;
    o.vx = v ? v.vx : Number.isFinite(p.vx) ? p.vx : 0;
    o.vz = v ? v.vz : Number.isFinite(p.vz) ? p.vz : 0;
    if (v) {
      this.veh.kind = v.kind;
      this.veh.speed = v.speed;
      o.vehicle = this.veh;
    } else o.vehicle = null;
    o.down = this.o.down();
    return o;
  }

  /** One short line per beat, once per moose, never two within a few seconds. */
  private event(e: MooseEvent, m: Moose): void {
    let line = LINES[e];
    if (!line) return;
    const now = performance.now() / 1000;
    let set = this.said.get(m);
    if (e === "sight") {
      // a fresh encounter (the slot is reused): forget what this one said
      set = new Set();
      this.said.set(m, set);
      if (!this.firstDone) line = [FIRST_SIGHT, "info"];
      else if (m.young) line = [CALF_SIGHT, "info"];
      else if (now - this.toastT < 120) return; // not every moose needs a toast
    }
    if (!set) this.said.set(m, (set = new Set()));
    if (set.has(e) && e !== "carHit") return;
    if (now - this.toastT < 3 && e !== "carHit") return;
    if (e === "sight") this.firstDone = true;
    set.add(e);
    this.toastT = now;
    this.o.toast(line[0], line[1]);
  }

  // ---------------------------------------------------------------- debug (window.__levi.moose)

  /** A moose `dist` m in front of you, side-on ("cow" brings a calf). */
  spawnNear(dist = 30, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    return this.o.npcs.spawnMoose(dist, kind);
  }
  /** A moose about to cross the nearest road ~dist m from you (it will stop on the road). */
  crossNear(dist = 60, kind: "cow" | "lone" | "bull" = "lone"): Moose | null {
    return this.o.npcs.mooseCross(dist, kind);
  }
  get list(): readonly Moose[] {
    return this.o.npcs.moose.list.filter((m) => m.active);
  }
  get herd() {
    return this.o.npcs.moose;
  }
  get stats() {
    return this.o.npcs.moose.stats;
  }
  /** fast-forward the random-encounter clock */
  soon(): void {
    const h = this.o.npcs.moose;
    h.wildT = h.nextT;
  }
}

/**
 * (moose) The player's vehicle hits a moose (~450 kg, legs at bumper height, the body at windscreen height):
 * from src/drive/impacts.ts runOverNpc. The moose goes down (its react.launch: it gets up and stumbles off);
 * the car takes a heavy frontal crash through the normal crash system (dents, bumper, airbag, glass), the body
 * comes over the bonnet into the windscreen, and at ~70+ km/h the car is wrecked. A snowmobile throws its rider.
 */
export function mooseCarHit(o: { npcs: NpcSystem; drive: DriveSystem; simWorld: SimWorld }, s: SimState, v: VehicleState, b: Body, aspd: number, ux: number, uz: number): void {
  const kmh = aspd * 3.6;
  const sp = VEHICLE_SPECS[v.kind];
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  // the moose: knocked along the road (it rolls, lies there a moment, gets up)
  o.npcs.launch(b, ux * aspd * 0.3, 1 + aspd * 0.05, uz * aspd * 0.3, 2.5);
  const at = { x: v.x + fx * sp.len * 0.5, y: v.y + 1.2, z: v.z + fz * sp.len * 0.5 };
  if (v.kind === "kicksled") {
    v.vx = v.vz = v.speed = 0;
    audio.play("thump", at, { gain: 0.8, pitch: 0.6 });
    return;
  }
  // our own toast (glue "carHit") replaces the generic crash line ("The building is fine...")
  if (v.id === driveOf(s).current) driveOf(s).msgCd = Math.max(driveOf(s).msgCd, 4);
  if (kmh < 12) {
    // a bump: the moose is unimpressed, the bumper less so
    registerImpact(s, v, aspd * 0.8);
    v.vx *= 0.3;
    v.vz *= 0.3;
  } else {
    registerImpact(s, v, aspd * 1.15);
    v.damage += Math.max(0, aspd - 8) * 4; // 50 km/h: badly damaged; 75+: wrecked
    if (sp.enclosed && kmh >= 35 && !v.cracked) {
      v.cracked = true; // the body comes over the bonnet into the glass
      audio.play("shatter", { x: at.x - fx * 1.3, y: v.y + 1.3, z: at.z - fz * 1.3 }, { gain: 0.7, pitch: 1.0, delay: 0.06 });
    }
    const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
    dent[0] = Math.min(1, dent[0] + kmh / 90);
    const keep = v.kind === "snowmobile" ? 0.25 : v.kind === "snowcat" ? 0.85 : 0.45;
    const pvx = v.vx, pvz = v.vz;
    v.vx *= keep;
    v.vz *= keep;
    if (v.kind === "snowmobile" && kmh >= 25) deerThrowRider(s, o.simWorld, v, pvx * 0.7, pvz * 0.7, v.vx, v.vz);
  }
  v.speed = v.vx * fx + v.vz * fz;
  audio.play("thump", at, { gain: Math.min(1.3, 0.6 + aspd * 0.04), pitch: 0.5 });
  if (kmh > 25) audio.play("crunch", at, { gain: Math.min(0.9, 0.3 + kmh / 150), variant: 0, pitch: 0.75 });
  o.npcs.puffs.spawn(b.x, b.z, Math.min(1.6, 0.6 + aspd / 10), ux * aspd * 0.4, uz * aspd * 0.4);
  o.drive.shake = Math.max(o.drive.shake, Math.min(0.6, kmh / 130));
}
