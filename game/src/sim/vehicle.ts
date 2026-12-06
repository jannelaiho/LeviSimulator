/**
 * Drivable vehicles, the poliisi, taxis and stolen skis. Plain TS over SimState; no three.js.
 *
 * Hooks: sim/index.ts calls stepDrive() for player mode "drive" and tickDrive() every step;
 * sim/commands.ts forwards { type: "drive" } commands to applyDriveCommand().
 *
 * Heat: theft & co go to the shared wanted level (sim/wanted.ts addHeat, which also bumps
 * DriveState.heat = how often the poliisi pull you over). While a pursuit is on, a poliisi car follows
 * your trail (stuck in deep snow off the roads), you bail out -> officers chase on foot (src/npc/police.ts).
 */
import { aboveVehicle } from "./climb"; // (climb)
import { CLIMB_ENABLED } from "../flags";
import { wx } from "../weather/state"; // (wx) blizzard snow / cold frost on cars, cold starts
import { clamp, day, hourOfDay, pick, rand, toast, skipTime } from "./state"; // (clock) skipTime
import { bankAt, vehicleBankDrag } from "./snowBank"; // (banks)
import { crash } from "./physics";
import type { DriveCommand, DriveState, PoliceState, TaxiState, VehicleKind, VehicleState } from "./driveTypes";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import { POLICE_HEAT } from "./brawl";
import { addHeat as wantedHeat, clearWanted, escalate, fledOnFoot, intelOf, policeSee, pursuitActive, seen, wantedOf, wantedStars } from "./wanted";
import { CONE_VAN, SEARCH_R, VIEW_BASE, canSeeFrom, searchPoints } from "./policeIntel"; // (policeintel)
import { MASS, obbContact, resolve, type Body } from "./carPhysics"; // (crash) rigid-body car collisions
import { callTow, crashHit, crashPre, groundFollow, pushFlipped, tickCrash } from "./carCrash"; // (crash) rollovers, dents, tow
import { CAR_IN, carTraits, onLakeIce, stepSnowCar } from "./snowCar";
import { SNOWCAR_ENABLED } from "../flags";

/** arcade brakes: multiplier on each spec's brake decel (stops from 50 km/h in ~2 s on a road) */
const BRAKE_MUL = 2.2;

export type { DriveCommand, DriveState, VehicleKind, VehicleState } from "./driveTypes";

const G = 9.81;

export interface VehicleSpec {
  name: string;
  len: number;
  wid: number;
  /** top speed m/s */
  maxV: number;
  accel: number;
  brake: number;
  maxRev: number;
  /** max steering angle (rad) and wheelbase (m) */
  steer: number;
  wheelbase: number;
  /** lateral grip (1/s) on a ploughed road */
  grip: number;
  /** how it copes with deep snow off the road */
  offroad: "stuck" | "ok" | "slow" | "tank";
  licence: boolean;
  enclosed: boolean;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  car: {
    name: "Volvoo 245 Polar Estate",
    len: 4.4,
    wid: 1.8,
    maxV: 36,
    accel: 3.6,
    brake: 3.4,
    maxRev: 6,
    steer: 0.55,
    wheelbase: 2.7,
    grip: 3.2,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  van: {
    name: "Fordson Transitti",
    len: 4.8,
    wid: 1.9,
    maxV: 31,
    accel: 2.8,
    brake: 3.0,
    maxRev: 5,
    steer: 0.5,
    wheelbase: 3.1,
    grip: 2.8,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  taxi: {
    name: "Mersedes E-Taksi",
    len: 4.6,
    wid: 1.85,
    maxV: 38,
    accel: 3.9,
    brake: 3.6,
    maxRev: 6,
    steer: 0.55,
    wheelbase: 2.9,
    grip: 3.3,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  pickup: {
    name: "Toyoda Hilux-ish",
    len: 5.2,
    wid: 1.9,
    maxV: 34,
    accel: 3.4,
    brake: 3.4,
    maxRev: 6,
    steer: 0.5,
    wheelbase: 3.1,
    grip: 3.6,
    offroad: "slow",
    licence: true,
    enclosed: true,
  },
  police: {
    name: "Poliisi van",
    len: 5.0,
    wid: 1.95,
    maxV: 40,
    accel: 4.0,
    brake: 4.0,
    maxRev: 6,
    steer: 0.5,
    wheelbase: 3.2,
    grip: 3.6,
    offroad: "stuck",
    licence: true,
    enclosed: true,
  },
  snowmobile: {
    name: "Linksi 600 snowmobile",
    len: 2.9,
    wid: 1.1,
    maxV: 17,
    accel: 4.2,
    brake: 4.5,
    maxRev: 3,
    steer: 0.6,
    wheelbase: 1.7,
    grip: 4.5,
    offroad: "ok",
    licence: true,
    enclosed: false,
  },
  kicksled: {
    name: "Potkukelkka (kick sled)",
    len: 2.0,
    wid: 0.6,
    maxV: 7,
    accel: 1.5,
    brake: 2.5,
    maxRev: 0.6,
    steer: 0.5,
    wheelbase: 1.4,
    grip: 6,
    offroad: "slow",
    licence: false,
    enclosed: false,
  },
  snowcat: {
    name: "PisteBullie 600 groomer",
    len: 6.5,
    wid: 4.2,
    maxV: 6.5,
    accel: 1.6,
    brake: 4,
    maxRev: 3,
    steer: 0.0,
    wheelbase: 3.5,
    grip: 9,
    offroad: "tank",
    licence: true,
    enclosed: true,
  },
};

/**
 * Seats for riding together online: [right, forward, up] in metres from the vehicle centre (sim yaw frame:
 * forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)). Index 0 is the driver, 1.. the passengers.
 */
export const RIDE_SEATS: Record<VehicleKind, readonly (readonly [number, number, number])[]> = {
  car: [
    [-0.42, 0.1, 0],
    [0.42, 0.1, 0],
    [-0.42, -0.85, 0],
    [0.42, -0.85, 0],
  ],
  taxi: [
    [-0.42, 0.1, 0],
    [0.42, 0.1, 0],
    [-0.42, -0.9, 0],
    [0.42, -0.9, 0],
  ],
  police: [
    [-0.45, 0.5, 0.15],
    [0.45, 0.5, 0.15],
    [-0.45, -0.6, 0.15],
    [0.45, -0.6, 0.15],
  ],
  van: [
    [-0.45, 0.6, 0.15],
    [0.45, 0.6, 0.15],
    [-0.45, -0.6, 0.15],
    [0.45, -0.6, 0.15],
  ],
  pickup: [
    [-0.42, 0.3, 0.05],
    [0.42, 0.3, 0.05],
    [-0.42, -0.55, 0.05],
    [0.42, -0.55, 0.05],
  ],
  snowmobile: [
    [0, -0.3, 0],
    [0, -0.82, 0],
  ], // (sled) = src/player/ridePose.ts SLED_ANCHOR (driver at the grips, passenger behind)
  kicksled: [
    [0, -0.65, 0],
    [0, 0.25, -0.1],
  ],
  snowcat: [
    [-0.6, 0.9, 0.5],
    [0.6, 0.9, 0.5],
  ],
};

/** World position of a seat (writes x/z into out; y offset returned as out.y relative to the car). */
export function seatOffset(kind: VehicleKind, seat: number, x: number, z: number, yaw: number, out: { x: number; y: number; z: number }): typeof out {
  const tbl = RIDE_SEATS[kind] ?? RIDE_SEATS.car;
  const [r, f, u] = tbl[Math.max(0, Math.min(tbl.length - 1, seat))];
  out.x = x + r * Math.cos(yaw) - f * Math.sin(yaw);
  out.z = z - r * Math.sin(yaw) - f * Math.cos(yaw);
  out.y = u;
  return out;
}

const CAR_NAMES = [
  "Volvoo 245 Polar Estate",
  "Saabö 900 Turbo-ish",
  "Toyoda Corollo",
  "Skodaa Octaavia Kombi",
  "Volksvägen Passaati",
  "Nissun Qashqaai",
  "Opal Astraa",
  "Fiatti Pandaa 4x4",
];
const VAN_NAMES = ["Fordson Transitti", "Mersedes Sprintteri", "Volksvägen Kuljettaja"];

export function newDriveState(): DriveState {
  return {
    vehicles: [],
    current: -1,
    nextId: 1,
    taken: [],
    skis: null,
    licenceBanDay: 0,
    heat: 0,
    police: null,
    taxi: null,
    chaser: null,
    trail: [],
    trailT: 0,
    policeCd: 20,
    msgCd: 0,
    rentalNagged: false,
    seeded: false,
    drunkWarned: false,
  };
}

/** Drive state lives on SimState as an optional field so old saves keep loading. */
export function driveOf(s: SimState): DriveState {
  const st = s as SimState & { drive?: DriveState };
  if (!st.drive) st.drive = newDriveState();
  return st.drive;
}

export function currentVehicle(s: SimState): VehicleState | null {
  const d = driveOf(s);
  if (d.current < 0) return null;
  return d.vehicles.find((v) => v.id === d.current) ?? null;
}

/** Licences don't matter in this Lapland: anyone can drive anything (the fines and the poliisi still care). */
export function licenceBanned(_s: SimState): boolean {
  return false;
}

/** Theft & co: goes to the shared wanted heat (sim/wanted.ts), which also bumps DriveState.heat. */
function addHeat(s: SimState, n: number, reason = "theft"): void {
  wantedHeat(s, n, reason, true);
}

const N: Vec3 = { x: 0, y: 1, z: 0 };
const POS: Vec3 = { x: 0, y: 0, z: 0 };
/** a taxi ride drives off for this long (s) before the fade jumps it to the drop */
const TAXI_FADE_S = 2;
// (policeintel) the drive van's line-of-sight probe (no per-call closures) and its search plan buffers
let LOS_W: SimWorld | null = null;
const LOS_P: Vec3 = { x: 0, y: 0, z: 0 };
const losBlocked = (x: number, z: number): boolean => {
  LOS_P.x = x;
  LOS_P.y = 0;
  LOS_P.z = z;
  return !!LOS_W && LOS_W.collide(LOS_P, 0.2);
};
const SP_OUT: number[] = [],
  SP_CAND: number[] = [],
  SP_SCR: number[] = [];
/** (policeintel) trail points (0.25 s each) the van still follows past the last sighting: it saw which way you turned */
const TRAIL_PEEK = 8;

function makeVehicle(s: SimState, kind: VehicleKind, x: number, z: number, yaw: number, color: string, w: SimWorld, propId = -1, name?: string): VehicleState {
  const d = driveOf(s);
  const id = d.nextId++;
  const nm =
    name ??
    (kind === "car"
      ? CAR_NAMES[(propId >= 0 ? propId : id) % CAR_NAMES.length]
      : kind === "van"
        ? VAN_NAMES[(propId >= 0 ? propId : id) % VAN_NAMES.length]
        : VEHICLE_SPECS[kind].name);
  const v: VehicleState = {
    id,
    kind,
    name: nm,
    color,
    x,
    y: w.heightAt(x, z),
    z,
    yaw,
    vx: 0,
    vz: 0,
    steer: 0,
    speed: 0,
    damage: 0,
    propId,
    stuckT: 0,
    braking: false,
    drift: 0,
    stolen: true,
    snow: 0,
    screen: 0,
    frost: 0,
    buried: false,
    entered: false,
  };
  if (propId >= 0) {
    v.snow = v.screen = propSnow(propId, kind);
    v.frost = VEHICLE_SPECS[kind].enclosed ? 1 : 0;
  }
  d.vehicles.push(v);
  return v;
}

/** A free spot (circle r) near x,z, searching outwards. */
function freeSpot(w: SimWorld, x: number, z: number, r: number, minD = 0, maxD = 40): [number, number] | null {
  for (let dist = minD; dist <= maxD; dist += 3) {
    const n = dist === 0 ? 1 : Math.max(6, Math.round(dist));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + dist * 0.37;
      POS.x = x + Math.cos(a) * dist;
      POS.z = z + Math.sin(a) * dist;
      const px = POS.x,
        pz = POS.z;
      if (!w.collide(POS, r) && Math.abs(POS.x - px) + Math.abs(POS.z - pz) < 1e-6) return [px, pz];
    }
  }
  return null;
}

/** A couple of vehicles that are not parked props: a pickup in Sirkka, another at the gondola, a groomer at South Point. */
function seed(s: SimState, w: SimWorld): void {
  const d = driveOf(s);
  d.seeded = true;
  const sp = (id: string) => w.features.spawns.find((q) => q.id === id) ?? null;
  const put = (id: string, kind: VehicleKind, color: string, minD: number) => {
    const p = sp(id);
    if (!p) return;
    const at = freeSpot(w, p.x, p.z, kind === "snowcat" ? 4 : 2.8, minD, minD + 40);
    if (!at) return;
    const v = makeVehicle(s, kind, at[0], at[1], Math.atan2(at[0] - p.x, at[1] - p.z), color, w);
    v.stolen = true;
    v.snow = v.screen = kind === "snowcat" ? 0.3 : 0.75;
    v.frost = 1;
  };
  put("village", "pickup", "#9e2020", 14);
  put("lift23480535", "pickup", "#ececec", 20);
  put("lift378960321", "snowcat", "#d22020", 30); // (audit) the groomers work out of the South Slopes service point (was "frontslope", on the Zero Point square)
}

// ---------------------------------------------------------------- commands

export function applyDriveCommand(s: SimState, c: DriveCommand, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  switch (c.a) {
    case "enterProp":
    case "enterNpc":
    case "enterOwn": {
      // (sled) a snowmobile takes you straight off your skis: they go on the rack (toast below)
      const sledKind = c.a === "enterOwn" ? d.vehicles.find((q) => q.id === c.id)?.kind : c.kind;
      const sledSki = p.mode === "ski" && sledKind === "snowmobile";
      if (p.mode === "ski" && !sledSki) return toast(s, "Take your skis off first (Q). Ski boots on the pedals are a crime of their own.", "bad");
      if (p.mode !== "walk" && !sledSki) return;
      let v: VehicleState | null = null;
      if (c.a === "enterOwn") {
        v = d.vehicles.find((q) => q.id === c.id) ?? null;
        if (!v || Math.hypot(v.x - p.x, v.z - p.z) > VEHICLE_SPECS[v.kind].len / 2 + 3) return;
        if (v.impounded) return toast(s, "Impounded. The poliisi have the keys and a sticker on the window.", "bad");
      } else {
        if (Math.hypot(c.x - p.x, c.z - p.z) > 6) return;
        if (c.a === "enterProp" && d.taken.includes(c.propId)) return;
      }
      const kind = v ? v.kind : c.a !== "enterOwn" ? c.kind : "car";
      const spec = VEHICLE_SPECS[kind];
      if (spec.licence && licenceBanned(s)) {
        return toast(s, "You have no licence today — the poliisi have it. Kick sleds need no licence, though.", "bad");
      }
      if (!v && c.a !== "enterOwn") {
        v = makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, c.a === "enterProp" ? c.propId : -1);
        if (c.a === "enterProp") {
          d.taken.push(c.propId);
          if (kind === "kicksled") toast(s, `You borrow a ${v.name}. Nobody locks those. Nobody ever will. W kick · A/D steer · S brake.`, "good");
          else {
            addHeat(s, 8, "car theft");
            toast(
              s,
              pick(s, [
                `The ${v.name} is unlocked, keys in the ignition. This is Lapland. You are now a car thief.`,
                `You hot-wire the ${v.name} with a lift pass and positive thinking. It works.`,
                `The ${v.name} starts on the third try. The engine-heater cable comes along for the first few metres. *twang*`,
              ]),
              "info",
            );
          }
        } else {
          if (c.kind === "police") escalate(s, "Stole the poliisi van", "★★★ You stole the POLIISI VAN. With the siren. Everybody in Sirkka is filming.");
          else addHeat(s, 20, "carjacking");
          toast(
            s,
            c.kind === "snowmobile" // (sled)
              ? `You haul the rider off the ${v.name}. They did not consent. The poliisi will hear about this.`
              : `You commandeer the ${v.name}. The driver did not consent. The poliisi will hear about this.`,
            "bad",
          );
        }
      }
      if (!v) return;
      if (v.flip)
        return toast(
          s,
          v.flip.rest
            ? "It's lying on its side / roof. Hold E next to it to push it back onto its wheels (friends help), or phone Hinaus."
            : "Wait for it to stop tumbling first.",
          "bad",
        ); // (crash)
      if (v.buried) return toast(s, "It's still a snow sculpture with a car somewhere inside. Hold E next to it to dig it out first.", "bad");
      if (!v.entered && c.a === "enterOwn" && v.propId >= 0 && v.kind !== "kicksled") {
        addHeat(s, 8, "car theft");
        toast(s, `The ${v.name} is unlocked, keys in the ignition. This is Lapland. You are now a car thief.`);
      }
      v.entered = true;
      // (fix3) the hints below wait until the theft / hot-wire line (pushed just above) has gone: one toast at a time
      if ((v.screen ?? 0) > 0.4 || ((v.frost ?? 0) > 0.5 && VEHICLE_SPECS[v.kind].enclosed)) {
        s.events.push({
          text:
            v.kind === "snowmobile" // (sled) no windows to clear on a snowmobile
              ? "You sit down in a cold cushion of snow and peer over a frosted windscreen. (Get off and hold E next to it to brush the seat and screen.)"
              : "You can't see a thing. Finnish law says clear ALL windows, by the way. (Get out and hold E next to it to brush.)",
          kind: "bad",
          after: true,
        });
      }
      if (st(s).hasSkis) {
        s.events.push({
          text:
            kind === "snowmobile"
              ? "You strap your skis to the snowmobile rack."
              : kind === "kicksled"
                ? "You balance your skis on the kick sled seat. Wobbly."
                : "Your skis go in the boot. Carefully. Mostly.",
          kind: "info",
          after: true,
        });
      }
      d.current = v.id;
      if (wx.kind === "cold" && wx.k > 0.4 && VEHICLE_SPECS[v.kind].enclosed && v.kind !== "kicksled") {
        // (wx) −30: slow to start
        coldCrank = 2.5 + 2 * (v.frost ?? 0);
        s.events.push({
          text: "Rrr… rrr… rrrrr… The engine thinks about it at −30. (It'll catch in a few seconds. The block heater cable is still plugged in, by the way.)",
          kind: "info",
          after: true,
        });
      }
      v.rolling = false;
      p.butt = false; // (sled) straight off skis / a butt-slide onto a snowmobile
      p.mode = "drive";
      p.vx = p.vy = p.vz = 0;
      p.x = v.x;
      p.z = v.z;
      p.y = v.y;
      p.yaw = v.yaw;
      d.drunkWarned = false;
      if (spec.licence && s.stats.intox > 15) {
        d.drunkWarned = true;
        toast(s, "Rattijuoppo! Drunk driving in Finland = huge fines and you lose your licence. Take a taxi (M → Call a taxi).", "drunk");
      } else if (kind === "snowcat") {
        // (minhud) no keyboard driving lesson toast for ordinary cars any more
        toast(s, "You are now grooming the piste. 6 km/h of pure power. A/D turn on the spot.", "good");
      }
      return;
    }
    case "claimProp": {
      if (p.mode !== "walk" && p.mode !== "ski") return;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 6 || d.taken.includes(c.propId)) return;
      const v = makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, c.propId);
      d.taken.push(c.propId);
      if (c.mound) {
        v.snow = v.screen = 1;
        v.frost = 1;
        v.buried = true;
        toast(s, "There's a car under this mound. Probably. Hold E to dig it out (cold hands guaranteed).");
      }
      return;
    }
    case "exit": {
      const v = currentVehicle(s);
      if (!v || p.mode !== "drive") return;
      if (Math.abs(v.speed) > 4) {
        // bail out: the vehicle rolls on without you, you tumble with some of its momentum
        const { vx, vz, speed } = v;
        exitVehicle(s, v, w);
        v.vx = vx;
        v.vz = vz;
        v.speed = speed;
        v.rolling = true;
        const rx = Math.cos(v.yaw),
          rz = -Math.sin(v.yaw);
        p.vx = vx * 0.55 - rx * 2.5;
        p.vz = vz * 0.55 - rz * 2.5;
        p.speed = Math.hypot(p.vx, p.vz);
        s.stats.fun += 4 + Math.abs(speed) * 0.2;
        crash(
          s,
          pick(s, [
            `You bail out at ${Math.round(Math.abs(speed) * 3.6)} km/h like an action hero. You land like a bag of frozen laundry.`,
            `Door open, roll, roll, roll… snowbank. The ${v.name} carries on without you, full of confidence.`,
            "Stunt double not included. You tumble through the snow while your ride goes on an adventure of its own.",
          ]),
        );
        return;
      }
      exitVehicle(s, v, w);
      if (v.damage >= 100) toast(s, `You step out of what used to be a ${v.name}.`);
      return;
    }
    case "callTaxi":
      return callTaxi(s, c.name, c.x, c.z, w);
    case "arriveTaxi":
      return arriveTaxi(s, c.name, c.x, c.z, w);
    case "cancelTaxi": {
      // (taxiphone) nothing paid before boarding; the car drives off (same as the meet-up cancel)
      const t = d.taxi;
      if (t && (t.phase === "coming" || t.phase === "waiting")) {
        t.phase = "leaving";
        t.t = 0;
      }
      return;
    }
    case "moveTaxiDrop": {
      // only before boarding: the fare is re-priced for the new drop, and "Get in the taxi (€…)" shows it before you
      // pay; once paid the drop stays put
      const t = d.taxi;
      if (t && !t.arrive && (t.phase === "coming" || t.phase === "waiting")) {
        t.dest.x = c.x;
        t.dest.z = c.z;
        t.fee = taxiFee(s, p.x, p.z, c.x, c.z);
      }
      return;
    }
    case "taxiTargetGone": {
      const t = d.taxi;
      if (!t || t.arrive) return;
      if (t.phase === "coming" || t.phase === "waiting") {
        t.phase = "leaving";
        t.t = 0;
        toast(s, `${c.who} left. Taxi cancelled, no charge.`);
      } else if (taxiDropOpen(t) && t.fee > 0) {
        // paid on boarding: give it back; the drop stays where they were
        s.stats.money += t.fee;
        toast(s, `${c.who} left. Fare refunded; the driver drops you where they were.`);
        t.fee = 0;
      }
      return;
    }
    case "boardTaxi": {
      const t = d.taxi;
      if (!t || t.phase !== "waiting" || Math.hypot(t.x - p.x, t.z - p.z) > 8) return;
      if (p.mode === "ski") {
        p.mode = "walk";
        toast(s, "Skis off, skis in the boot.");
      }
      if (p.mode !== "walk") return;
      if (s.stats.money < t.fee) return toast(s, `The driver checks your card: declined. "€${t.fee}, ystävä." Get some money first.`, "bad");
      s.stats.money -= t.fee;
      t.phase = "riding";
      t.t = 0;
      t.yaw = Math.atan2(-(t.dest.x - t.x), -(t.dest.z - t.z)); // off we go, roughly that way
      p.mode = "drive";
      d.current = -1;
      toast(
        s,
        pick(s, [
          `Taxi to ${t.dest.name}. €${t.fee}. The driver has not said a word and never will. Very Finnish. Very relaxing.`,
          `Taxi to ${t.dest.name}. €${t.fee}. The driver drives 80 on sheet ice with one finger. You feel totally safe.`,
          `Taxi to ${t.dest.name}. €${t.fee}. Responsible choice! Your mum would be proud.`,
        ]),
        "good",
      );
      return;
    }
    case "hopIn": {
      if (d.ride || d.current >= 0 || (d.taxi && d.taxi.phase === "riding")) return;
      if (p.mode !== "walk" && p.mode !== "ski") return;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 9 || !RIDE_SEATS[c.kind] || c.seat < 1 || c.seat >= RIDE_SEATS[c.kind].length) return;
      if (p.mode === "ski")
        toast(s, c.kind === "snowmobile" || c.kind === "kicksled" ? "You hold your skis on your lap. Wobbly." : "Skis off, skis in the boot.");
      d.ride = { driver: c.driver, nick: c.nick, kind: c.kind, seat: c.seat, x: c.x, y: c.y, z: c.z, yaw: c.yaw, speed: 0 };
      p.mode = "drive";
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      p.tuck = p.plough = false;
      const where =
        c.kind === "kicksled"
          ? `the seat of ${c.nick}'s kick sled`
          : c.kind === "snowmobile"
            ? `the back of ${c.nick}'s snowmobile`
            : c.seat === 1
              ? `the front seat next to ${c.nick}`
              : `the back seat of ${c.nick}'s ${c.kind === "police" ? "poliisi van" : c.kind === "snowcat" ? "piste groomer" : c.kind}`;
      toast(s, `You hop onto ${where}. E to get out.`, "good");
      return;
    }
    case "hopOut": {
      const r = d.ride;
      if (!r || p.mode !== "drive") {
        d.ride = null;
        return;
      }
      leaveRide(s, w, !c.why && Math.abs(r.speed) > 4.2);
      if (c.why) toast(s, c.why, "info");
      return;
    }
    case "tow": // (crash) phone Hinaus
      return callTow(s);
    case "policeGone": // (police) the departing van is out of sight
      if (d.police && d.police.phase === "leave") d.police = null;
      return;
    case "towed": {
      // (police) an impounded car nobody is looking at: towed away
      const i = d.vehicles.findIndex((q) => q.id === c.id && q.impounded && q.id !== d.current);
      if (i >= 0) d.vehicles.splice(i, 1);
      return;
    }
    case "wakeProp": {
      // (crash) a parked decor car about to be hit becomes a real (unentered) vehicle so it can be shoved, dented, alarmed
      if (d.taken.includes(c.propId) || d.vehicles.length > 60) return;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 80) return;
      makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, c.propId);
      d.taken.push(c.propId);
      return;
    }
    case "stealSkis":
      return stealSkis(s, c.itemId, c.board, c.x, c.z, w);
    case "returnSkis":
      return returnSkis(s, c.x, c.z);
  }
}

const st = (s: SimState) => s.stats;

export function exitVehicle(s: SimState, v: VehicleState, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  const spec = VEHICLE_SPECS[v.kind];
  // step out on the left side (or wherever is free)
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let ox = v.x - rx * (spec.wid / 2 + 0.7),
    oz = v.z - rz * (spec.wid / 2 + 0.7);
  for (const [a, b] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const) {
    POS.x = v.x + rx * a * (spec.wid / 2 + 0.7) + fx * b * (spec.len / 2 + 0.8);
    POS.z = v.z + rz * a * (spec.wid / 2 + 0.7) + fz * b * (spec.len / 2 + 0.8);
    const px = POS.x,
      pz = POS.z;
    if (!w.collide(POS, 0.4)) {
      ox = px;
      oz = pz;
      break;
    }
  }
  if (v.kind === "kicksled" || v.kind === "snowmobile") {
    ox = v.x - rx * (spec.wid / 2 + 0.5);
    oz = v.z - rz * (spec.wid / 2 + 0.5);
  }
  POS.x = ox;
  POS.z = oz;
  w.collide(POS, 0.4);
  p.x = POS.x;
  p.z = POS.z;
  p.y = w.heightAt(p.x, p.z);
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.mode = "walk";
  p.yaw = v.yaw;
  v.vx = v.vz = 0;
  v.speed = 0;
  v.braking = false;
  d.current = -1;
}

/** Step out of (or dive out of) a ride: beside the car on the passenger's side, free of buildings. */
function leaveRide(s: SimState, w: SimWorld, jump: boolean): void {
  const d = driveOf(s);
  const p = s.player;
  const r = d.ride;
  d.ride = null;
  if (!r) return;
  const spec = VEHICLE_SPECS[r.kind] ?? VEHICLE_SPECS.car;
  const side = (RIDE_SEATS[r.kind]?.[r.seat]?.[0] ?? 1) < 0 ? -1 : 1;
  const fx = -Math.sin(r.yaw),
    fz = -Math.cos(r.yaw);
  const rx = Math.cos(r.yaw),
    rz = -Math.sin(r.yaw);
  const off = spec.wid / 2 + 0.7;
  let ox = r.x + rx * side * off,
    oz = r.z + rz * side * off;
  for (const [a, b] of [
    [side, 0],
    [-side, 0],
    [0, -1],
    [0, 1],
  ] as const) {
    POS.x = r.x + rx * a * off + fx * b * (spec.len / 2 + 0.8);
    POS.z = r.z + rz * a * off + fz * b * (spec.len / 2 + 0.8);
    const px = POS.x,
      pz = POS.z;
    if (!w.collide(POS, 0.4)) {
      ox = px;
      oz = pz;
      break;
    }
  }
  POS.x = ox;
  POS.z = oz;
  w.collide(POS, 0.4);
  p.x = POS.x;
  p.z = POS.z;
  p.y = w.heightAt(p.x, p.z);
  p.yaw = r.yaw;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.mode = "walk";
  if (jump) {
    // stunt-double time: keep some of the car's momentum and tumble
    p.vx = fx * r.speed * 0.6 + rx * side * 2;
    p.vz = fz * r.speed * 0.6 + rz * side * 2;
    p.speed = Math.hypot(p.vx, p.vz);
    crash(
      s,
      pick(s, [
        `You dive out of ${r.nick}'s moving vehicle like an action hero. You land like a sack of potatoes.`,
        `"STOP THE CAR!" "No." You jump anyway. The snowbank catches you. Mostly.`,
        `You bail out at ${Math.round(Math.abs(r.speed) * 3.6)} km/h. ${r.nick} doesn't even slow down.`,
      ]),
    );
  }
}

// ---------------------------------------------------------------- physics

/** Player mode "drive": drive the current vehicle (or ride in a taxi). */
export function stepDrive(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  const r = d.ride;
  if (r && d.current < 0) {
    // passenger: sit in the seat; the net side moves the car (r.x/z/yaw) every frame
    seatOffset(r.kind, r.seat, r.x, r.z, r.yaw, POS);
    p.x = POS.x;
    p.z = POS.z;
    p.y = r.y + POS.y;
    p.yaw = r.yaw;
    p.speed = Math.abs(r.speed);
    p.vx = p.vy = p.vz = 0;
    if (VEHICLE_SPECS[r.kind]?.enclosed) s.stats.warmth = clamp(s.stats.warmth + 0.35 * dt, 0, 100);
    if (p.speed > 15) s.stats.fun += p.speed * 0.004 * dt;
    return;
  }
  const t = d.taxi;
  if (d.current < 0 && t && t.phase === "riding") {
    p.x = t.x;
    p.z = t.z;
    p.y = w.heightAt(t.x, t.z);
    p.yaw = t.yaw;
    p.speed = t.speed;
    return;
  }
  const v = currentVehicle(s);
  if (!v) {
    p.mode = "walk";
    d.current = -1;
    return;
  }
  driveVehicle(s, v, inp, w, dt);
  p.x = v.x;
  p.y = v.y;
  p.z = v.z;
  p.yaw = v.yaw;
  p.speed = Math.abs(v.speed);
  p.vx = v.vx;
  p.vz = v.vz;
  p.vy = 0;
  p.onRoad = w.isOnRoad(v.x, v.z);
  p.pisteId = w.pisteAt(v.x, v.z)?.id ?? null;
  s.record.topSpeed = Math.max(s.record.topSpeed, p.speed);
  if (p.speed > 15) s.stats.fun += p.speed * 0.006 * dt;
  // warm inside a car (seat heaters are a human right in Finland)
  if (VEHICLE_SPECS[v.kind].enclosed) s.stats.warmth = clamp(s.stats.warmth + 0.35 * dt, 0, 100);
}

function driveVehicle(s: SimState, v: VehicleState, inp: SimInput, w: SimWorld, dt: number): void {
  if (crashPre(s, v, w, dt)) return; // (crash) spinning / flying / tumbling / on its roof: no driving
  if (coldCrank > 0) {
    // (wx) cold snap: the engine cranks for a while before it catches
    coldCrank -= dt;
    inp = { ...inp, forward: 0 };
  }
  const sp = VEHICLE_SPECS[v.kind];
  const drunk = s.stats.intox / 100;
  const time = s.time; // game minutes (1 per real second)

  // Steering: drunk = delayed + wobbly
  const rate = 7 * (1 - 0.8 * drunk) + 0.8;
  // leaning out of the window to swipe the windscreen: one hand on the wheel, and a wobbly one at that
  const lean = driveOf(s).leanOut ?? 0;
  const want = inp.right * (1 - 0.3 * lean) + lean * 0.1 * Math.sin(time * 2.7 + v.id);
  v.steer += (want - v.steer) * (1 - Math.exp(-rate * dt));
  let steer = v.steer;
  if (drunk > 0.1) {
    const a = (drunk - 0.1) * 1.1;
    steer += a * (Math.sin(time * 1.9) * Math.sin(time * 0.61 + 2) + 0.45 * Math.sin(time * 4.3 + 1));
  }
  steer = clamp(steer, -1, 1);

  const onRoad = w.isOnRoad(v.x, v.z);
  const onPiste = !onRoad && !!w.pisteAt(v.x, v.z);
  // car parks, driveways and verges are ploughed too: deep snow starts a few metres off the road
  v.offD = onRoad ? 0 : (v.offD ?? 0) + Math.hypot(v.vx, v.vz) * dt;
  if (!onRoad && v.offD > 3) {
    // yards around buildings are ploughed as well
    POS.x = v.x;
    POS.z = v.z;
    if (w.collide(POS, 9)) v.offD = 3;
  }
  // (snowcar) frozen lakes: thin wind-swept snow over ice, no powder to plough (and no ditch to trip in)
  const lakeIce = SNOWCAR_ENABLED && !onRoad && !onPiste && onLakeIce(w, v.x, v.z);
  if (lakeIce) v.offD = Math.min(v.offD, 8);
  // how deep the powder is: the ploughed verge (offD < 8 m) is fine, ~60 m into a field it's knee-deep
  const depth = !onRoad && !onPiste ? clamp((v.offD - 8) / 50, 0, 1) : 0;
  const deep = depth > 0;
  w.normalAt(v.x, v.z, N);

  let fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let vl = v.vx * fx + v.vz * fz;
  let vs = v.vx * rx + v.vz * rz;
  // climbing grade in the driving direction (0 = flat / downhill)
  const uphill = Math.max(0, (-(N.x * fx + N.z * fz) / Math.max(0.3, N.y)) * (vl < -0.2 ? -1 : 1));

  const wrecked = v.damage >= 100;
  let maxV = wrecked ? 4 : sp.maxV;
  // traction (studded tyres on packed snow / ice)
  let mu = sp.offroad === "tank" ? 1 : v.kind === "snowmobile" ? 0.55 : onRoad ? 0.36 : onPiste ? 0.26 : 0.18;
  const carLike = sp.offroad === "stuck" || sp.offroad === "slow";
  let resist = 0.12 + 0.0009 * vl * vl;
  // bogged down (stuckT): 0..1
  const bog = Math.min(1, v.stuckT / 3);
  if (deep && sp.offroad === "stuck") {
    // ordinary cars plough slowly through moderate snow; deep powder + digging in = crawling
    maxV = Math.min(maxV, (9 - 5.5 * depth) * (1 - 0.85 * bog));
    resist += 0.25 + 0.9 * depth + 0.7 * bog;
    mu *= 1 - 0.3 * depth;
  } else if (deep && sp.offroad === "slow") {
    // pickups (high, 4x4, chunky tyres) cope much better; kick sleds just sink
    maxV = Math.min(maxV, v.kind === "kicksled" ? 2 : (15 - 5 * depth) * (1 - 0.6 * bog));
    resist += v.kind === "kicksled" ? 1.0 : 0.15 + 0.35 * depth + 0.4 * bog;
  } else if (v.kind === "snowmobile" && onRoad) {
    resist += 0.4; // skis on gravelled snow
  }
  if (v.kind === "kicksled" && onRoad) maxV = sp.maxV;
  const resist0 = resist; // (snowcar) what the banks add on top
  // (banks) ploughing into a snowbank: the bank (under the body or the front bumper) drags you down hard
  {
    const fx0 = -Math.sin(v.yaw),
      fz0 = -Math.cos(v.yaw);
    const bh = Math.max(bankAt(w, v.x, v.z), bankAt(w, v.x + fx0 * 1.8, v.z + fz0 * 1.8));
    if (bh > 0.03) {
      resist += vehicleBankDrag(v.kind, bh, v.vx * fx0 + v.vz * fz0);
      v.bank = bh; // render hint: snow kicked up (src/fx/bankFx.ts)
    } else if (v.bank) v.bank = 0;
  }

  // (snowcar) wheeled vehicles: tyre-grip model with drivetrains, wheelspin and slides (sim/snowCar.ts);
  // snowmobiles, kick sleds and the groomer carry on with the model below
  const traits = carTraits(v);
  if (traits) {
    const ci = CAR_IN;
    ci.steer = steer;
    ci.surface = onRoad ? "road" : lakeIce ? "ice" : onPiste || !deep ? "packed" : "powder";
    ci.depth = depth;
    ci.uphill = uphill;
    ci.extraResist = resist - resist0;
    ci.maxV = wrecked ? 4 : sp.maxV; // (the old deep-snow caps above don't apply)
    ci.handbrake = !!inp.handbrake;
    ci.N.x = N.x;
    ci.N.y = N.y;
    ci.N.z = N.z;
    stepSnowCar(s, v, sp, traits, inp, w, dt);
    updateSink(v, depth, v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw), dt);
    collideVehicle(s, v, w);
    groundFollow(s, v, w, dt); // (crash)
    v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
    if (v.damage >= 100 && !wrecked) toast(s, `The ${v.name} is wrecked. It limps on at walking pace, smoking like a sauna stove.`, "bad");
    return;
  }

  // throttle / brake / reverse (S / down arrow brakes while rolling forward, then reverses)
  const thr = inp.forward;
  let a = 0;
  v.braking = false;
  if (thr > 0.1) {
    if (vl < -0.4) {
      a = sp.brake * BRAKE_MUL;
      v.braking = true;
    } else a = sp.accel * clamp(1 - vl / maxV, -1, 1);
  } else if (thr < -0.1) {
    if (vl > 0.4) {
      a = -sp.brake * BRAKE_MUL;
      v.braking = true;
    } else a = -sp.accel * 0.7 * clamp(1 + vl / sp.maxRev, -1, 1);
  }
  // tyres can only push as hard as the snow lets them
  // studded winter tyres + ABS: braking bites much harder than the drive wheels can push
  const maxA = mu * G * (sp.offroad === "tank" ? 1 : v.braking ? 2.2 : 1.25);
  a = clamp(a, -maxA, maxA);
  const bogs = deep && (sp.offroad === "stuck" || v.kind === "pickup");
  if (bogs && Math.abs(thr) > 0.1 && !v.braking) {
    const rev = thr < 0;
    // only genuinely deep powder or a climb digs you in, and only with the wheels slipping (slow)
    const load = depth * (v.kind === "pickup" ? 0.45 : 1) + uphill * 2.2 - 0.45;
    if (load > 0 && Math.abs(vl) < 2) v.stuckT += dt * load * (rev ? 0.35 : 1.2);
    else v.stuckT = Math.max(0, v.stuckT - dt * (rev ? 0.8 : 0.3)); // reversing back along your own ruts is easy
    v.stuckT = Math.min(v.stuckT, 3.5);
    a *= 1 - 0.45 * bog;
    if (v.stuckT > 2.5 && driveOf(s).msgCd <= 0) {
      driveOf(s).msgCd = 25;
      toast(
        s,
        pick(s, [
          "Wheels spinning. You're dug in. Rock it free: W, S, W, S… or reverse out along your tracks.",
          "The car is beached on a metre of powder. Even the reindeer are laughing.",
          "Vroom vroom… nothing. Cars don't do deep snow. Snowmobiles do.",
        ]),
        "bad",
      );
    }
  } else if (!deep) v.stuckT = Math.max(0, v.stuckT - dt);
  // rocking: W / S alternation (each push held ~0.3 s+) packs the snow under the wheels and frees the car.
  // v.rock = signed time the current direction has been held (S while rolling forward counts: that's the rock back)
  if (deep && Math.abs(thr) > 0.1) {
    const dir = thr < 0 ? -1 : 1,
      r = v.rock ?? 0;
    if (Math.sign(r) !== dir) {
      if (Math.abs(r) > 0.3 && v.stuckT > 0.1) v.stuckT = Math.max(0, v.stuckT - 0.6);
      v.rock = dir * dt;
    } else v.rock = r + dir * dt;
  }
  if (deep && thr < -0.1 && vl < 0) resist *= 0.6; // reversing in your own ruts
  const handbrake = !!inp.handbrake && v.kind !== "snowcat";
  if (handbrake) {
    const hb = Math.min(Math.abs(vl) / dt, (carLike ? 2.2 : 3) * (mu / 0.36));
    a -= Math.sign(vl) * hb;
    v.braking = true;
  }
  // rolling resistance and drag
  const res = resist * Math.sign(vl);
  if (Math.abs(vl) < Math.abs(res * dt) && Math.abs(thr) < 0.1) vl = 0;
  else vl -= res * dt;
  vl += a * dt;
  if (vl > maxV + 0.5) vl -= (vl - maxV) * Math.min(1, 2 * dt);

  // gravity along the slope (cars slide down pistes, the groomer barely notices)
  const gx = G * N.y * N.x,
    gz = G * N.y * N.z;
  const gMul = sp.offroad === "tank" ? 0.08 : v.kind === "snowmobile" ? 0.55 : 1;
  const gl = (gx * fx + gz * fz) * gMul;
  const gs = (gx * rx + gz * rz) * gMul;
  // static friction holds the vehicle on gentle slopes when idle
  if (!(Math.abs(vl) < 0.1 && Math.abs(thr) < 0.1 && Math.hypot(gl, gs) < mu * G * 0.8)) {
    vl += gl * dt;
    vs += gs * dt * 0.6;
  }

  // lateral grip
  const gripMul = (onRoad ? 1 : onPiste ? 0.75 : 0.55) * (handbrake ? 0.16 : 1) * (sp.offroad === "tank" ? 1 : 1);
  vs *= Math.exp(-sp.grip * gripMul * dt);
  v.drift = Math.abs(vs);

  // yaw
  let yawRate: number;
  if (v.kind === "snowcat") {
    yawRate = steer * 0.7; // tracks turn on the spot
  } else {
    const ang = (steer * sp.steer) / (1 + Math.abs(vl) / 18);
    yawRate = (vl * Math.tan(ang)) / sp.wheelbase;
    if (handbrake) yawRate *= 1.5;
    // (sledturn) a sled can't out-turn its skis: cap the turn at ~0.75 g sideways (it was 2 rad/s+ at any speed)
    if (v.kind === "snowmobile") {
      const cap = Math.min(1.5, 7.5 / Math.max(1, Math.abs(vl))) * (handbrake ? 1.4 : 1);
      yawRate = clamp(yawRate, -cap, cap);
    }
  }
  v.yaw -= yawRate * dt;

  // rebuild velocity in the new heading (keeps the slide)
  fx = -Math.sin(v.yaw);
  fz = -Math.cos(v.yaw);
  rx = Math.cos(v.yaw);
  rz = -Math.sin(v.yaw);
  v.vx = fx * vl + rx * vs;
  v.vz = fz * vl + rz * vs;
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  updateSink(v, depth, vl, dt);
  collideVehicle(s, v, w);
  groundFollow(s, v, w, dt); // (crash) follows the ground, flies off kicker lips
  v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
  if (v.damage >= 100 && !wrecked) toast(s, `The ${v.name} is wrecked. It limps on at walking pace, smoking like a sauna stove.`, "bad");
}

// ---------------------------------------------------------------- sinking into deep snow

/** How deep each kind can sink when stuck (m). */
const SINK_MAX: Record<VehicleKind, number> = { car: 0.42, taxi: 0.42, van: 0.4, police: 0.4, pickup: 0.3, snowmobile: 0.08, kicksled: 0.12, snowcat: 0.04 };

/** Visual sink into deep snow: ramps in off the ploughed verge, deepest when stuck, less while still rolling. */
function updateSink(v: VehicleState, depth: number, vl: number, dt: number): void {
  const stuck = Math.min(1, v.stuckT / 3);
  const moving = Math.min(1, Math.abs(vl) / 6);
  const max = SINK_MAX[v.kind] ?? 0.3;
  // a little in moderate snow, most when dug in deep powder
  const target = depth > 0 ? max * (0.15 + 0.35 * depth + 0.5 * stuck) * (1 - 0.4 * moving) : 0;
  const cur = v.sink ?? 0;
  // digs in quickly, climbs out slowly
  v.sink = cur + (target - cur) * (1 - Math.exp(-(target > cur ? 1.6 : 0.8) * dt));
  if (v.sink < 0.002) v.sink = 0;
}

/** Read-only: how far the vehicle body sits in the snow (m, 0 = on top). For renderers / tyre tracks. */
export function vehicleSink(v: VehicleState): number {
  return v.sink ?? 0;
}

/**
 * Read-only: wheel / ski / track contact points in world x,z (front-left, front-right, rear-left, rear-right),
 * written into out[0..7]. For tyre tracks (src/fx/tracks.ts).
 */
export function wheelPositions(v: VehicleState, out: number[] = []): number[] {
  const sp = VEHICLE_SPECS[v.kind];
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  const hw = sp.wid / 2 - (v.kind === "snowmobile" ? 0.07 : v.kind === "snowcat" ? 0.4 : 0.12);
  const hl = v.kind === "snowmobile" ? 0.9 : v.kind === "kicksled" ? 0.65 : v.kind === "snowcat" ? sp.len * 0.35 : sp.wheelbase / 2;
  let i = 0;
  for (const f of [hl, -hl])
    for (const r of [-hw, hw]) {
      out[i++] = v.x + fx * f + rx * r;
      out[i++] = v.z + fz * f + rz * r;
    }
  return out;
}

const CRASH_LINES = [
  "CRUNCH. The building is fine. Your ride is not.",
  "You parked. Abruptly. Into a wall.",
  "Bonk! Finnish buildings are built for −40 °C and drivers like you.",
  "That's going to buff out. (It is not going to buff out.)",
];

export function collideVehicle(s: SimState, v: VehicleState, w: SimWorld): void {
  const sp = VEHICLE_SPECS[v.kind];
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const r = sp.wid / 2;
  const off = Math.max(0, sp.len / 2 - r);
  const n = off > 0.2 ? 3 : 1;
  let worst = 0,
    wnx = 0,
    wnz = 0,
    wcx: number | undefined,
    wcz: number | undefined;
  for (let i = 0; i < n; i++) {
    const o = n === 1 ? 0 : -off + (2 * off * i) / (n - 1);
    POS.x = v.x + fx * o;
    POS.z = v.z + fz * o;
    const bx = POS.x,
      bz = POS.z;
    if (!w.collide(POS, r)) continue;
    const dx = POS.x - bx,
      dz = POS.z - bz;
    const dl = Math.hypot(dx, dz);
    if (dl < 1e-6) continue;
    v.x += dx;
    v.z += dz;
    const nx = dx / dl,
      nz = dz / dl;
    const vn = v.vx * nx + v.vz * nz;
    if (vn < 0) {
      if (-vn > worst) {
        wnx = nx;
        wnz = nz;
      }
      worst = Math.max(worst, -vn);
      v.vx -= 1.3 * vn * nx;
      v.vz -= 1.3 * vn * nz;
      v.vx *= 0.75;
      v.vz *= 0.75;
      // a little spin from off-centre hits
      v.yaw += o * (fx * nz - fz * nx) * -vn * 0.01;
    }
  }
  // other vehicles (parked, abandoned, the poliisi): oriented boxes, impulses with mass + inertia (sim/carPhysics.ts)
  const d = driveOf(s);
  const A = bodyOf(v, BA);
  let hit = false;
  for (const q of d.vehicles) {
    if (q === v) continue;
    const B = bodyOf(q, BB);
    const c = obbContact(A, B);
    if (!c) continue;
    const ax = A.vx,
      az = A.vz,
      bx = B.vx,
      bz = B.vz;
    const imp = resolve(A, B, c, 0.2, 0.35);
    hit = true;
    setBody(q, B);
    if (imp > 0.4 && q.id !== d.current) q.loose = true;
    if (imp > 1) {
      const dva = Math.hypot(A.vx - ax, A.vz - az),
        dvb = Math.hypot(B.vx - bx, B.vz - bz);
      if (dva > worst) {
        worst = dva;
        wnx = c.nx;
        wnz = c.nz;
        wcx = c.cx;
        wcz = c.cz;
      }
      if (dvb > 2) registerImpact(s, q, dvb, -c.nx, -c.nz, c.cx, c.cz);
      else q.damage += dvb * 0.15; // nudges / pushing: (almost) no damage
      // an unattended car takes a knock: the alarm goes off (a parked one you never sat in)
      if (q.id !== d.current && !q.entered && imp > 1.5 && !(q.alarm && q.alarm > 0)) q.alarm = 6 + Math.min(6, imp);
    }
  }
  // the poliisi van (chase): a real body too
  const pc = d.police;
  if (pc) {
    const B = policeBody(pc, BB);
    const c = obbContact(A, B);
    if (c) {
      const ax = A.vx,
        az = A.vz;
      const imp = resolve(A, B, c, 0.2, 0.35);
      hit = true;
      setPolice(pc, B);
      const dva = Math.hypot(A.vx - ax, A.vz - az);
      if (imp > 1 && dva > worst) {
        worst = dva;
        wnx = c.nx;
        wnz = c.nz;
        wcx = c.cx;
        wcz = c.cz;
      }
      if (imp > 4 && v.id === d.current && pc.phase === "chase") addHeat(s, 6, "rammed the poliisi");
    }
  }
  if (hit) setBody(v, A);
  registerImpact(s, v, worst, wnx, wnz, wcx, wcz);
}

const BA: Body = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };
const BB: Body = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };
const BP: Body = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 };

/** A sim vehicle as a rigid body (a car on its roof is heavy to shove: friction does that in stepLoose). */
export function bodyOf(v: VehicleState, b: Body): Body {
  const sp = VEHICLE_SPECS[v.kind];
  b.x = v.x;
  b.z = v.z;
  b.yaw = v.yaw;
  b.vx = v.vx;
  b.vz = v.vz;
  b.w = v.spinV ?? 0;
  b.m = MASS[v.kind] ?? 1400;
  b.len = sp.len;
  b.wid = sp.wid;
  return b;
}
function setBody(v: VehicleState, b: Body): void {
  v.x = b.x;
  v.z = b.z;
  v.vx = b.vx;
  v.vz = b.vz;
  v.spinV = b.w;
  v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
}
function policeBody(c: PoliceState, b: Body): Body {
  const fx = -Math.sin(c.yaw),
    fz = -Math.cos(c.yaw);
  b.x = c.x;
  b.z = c.z;
  b.yaw = c.yaw;
  b.vx = fx * c.speed + (c.svx ?? 0);
  b.vz = fz * c.speed + (c.svz ?? 0);
  b.w = c.w ?? 0;
  b.m = MASS.police;
  b.len = VEHICLE_SPECS.police.len;
  b.wid = VEHICLE_SPECS.police.wid;
  return b;
}
function setPolice(c: PoliceState, b: Body): void {
  const fx = -Math.sin(c.yaw),
    fz = -Math.cos(c.yaw);
  c.x = b.x;
  c.z = b.z;
  const vl = b.vx * fx + b.vz * fz;
  c.speed = Math.max(0, vl);
  c.svx = b.vx - fx * c.speed;
  c.svz = b.vz - fz * c.speed;
  c.w = b.w;
}

/** A parked / abandoned vehicle sliding and spinning after a knock: handbrake + tyre friction, deep snow stops it sooner. */
function stepLoose(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  const onRoad = w.isOnRoad(v.x, v.z);
  const piste = !onRoad && !!w.pisteAt(v.x, v.z);
  POS.x = v.x;
  POS.z = v.z;
  const yard = !onRoad && !piste && w.collide(POS, 9);
  const mu = onRoad || yard ? 0.32 : piste ? 0.26 : 0.55; // powder piles up in front of the sliding car
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw),
    rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let vl = v.vx * fx + v.vz * fz,
    vs = v.vx * rx + v.vz * rz;
  // parked in gear with the handbrake on: rolling along is resisted less than sliding sideways
  const dl = mu * G * (v.flip ? 1.4 : 0.7) * dt,
    ds = mu * G * (v.flip ? 1.4 : 1.0) * dt;
  vl = Math.abs(vl) <= dl ? 0 : vl - Math.sign(vl) * dl;
  vs = Math.abs(vs) <= ds ? 0 : vs - Math.sign(vs) * ds;
  v.vx = fx * vl + rx * vs;
  v.vz = fz * vl + rz * vs;
  let sw = v.spinV ?? 0;
  const dw = ((mu * G * 1.6) / (VEHICLE_SPECS[v.kind].len / 2)) * dt;
  sw = Math.abs(sw) <= dw ? 0 : sw - Math.sign(sw) * dw;
  v.spinV = sw;
  v.yaw += sw * dt;
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  collideVehicle(s, v, w);
  v.y = w.heightAt(v.x, v.z);
  v.speed = v.vx * fx + v.vz * fz;
  if (Math.hypot(v.vx, v.vz) < 0.03 && Math.abs(v.spinV ?? 0) < 0.02) {
    v.vx = v.vz = v.speed = 0;
    v.spinV = 0;
    v.loose = false;
  }
}

/** Damage + comedy for an impact of `speed` m/s into something solid. */
/** A vehicle nobody is driving (the driver bailed out): coasts, drifts a little, hits things, stops. */
function rollDriverless(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  if (v.flip || v.air) return; // (crash) tumbling: tickCrash steps it
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let sp = v.vx * fx + v.vz * fz;
  const deep = !w.isOnRoad(v.x, v.z) && !w.pisteAt(v.x, v.z);
  const dec = (deep ? 7 : 1.6) * dt;
  sp = Math.abs(sp) <= dec ? 0 : sp - Math.sign(sp) * dec;
  // nobody at the wheel: it wanders
  v.yaw += Math.sin(s.time * 0.9 + v.id) * 0.12 * dt * Math.min(1, Math.abs(sp) / 5);
  const nfx = -Math.sin(v.yaw),
    nfz = -Math.cos(v.yaw);
  v.vx = nfx * sp;
  v.vz = nfz * sp;
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  v.y = w.heightAt(v.x, v.z);
  collideVehicle(s, v, w);
  v.speed = v.vx * nfx + v.vz * nfz;
  if (Math.abs(v.speed) < 0.05) {
    v.vx = v.vz = v.speed = 0;
    v.rolling = false;
  }
}

/**
 * Damage (100 = wrecked) for a hit at `speed` m/s: grows with impact energy, so scrapes and parking bumps
 * barely count (< 15 km/h: nothing), a 40 km/h wall hit ~12, a 70 km/h head-on ~40.
 */
function hitDamage(v: VehicleState, speed: number): number {
  const e = Math.max(0, speed - 4);
  return e * Math.sqrt(e) * (v.kind === "snowcat" ? 0.06 : 0.55);
}

/** nx/nz = contact normal from the obstacle towards the car (default: whatever is ahead in the direction of travel). */
export function registerImpact(s: SimState, v: VehicleState, speed: number, nx?: number, nz?: number, cx?: number, cz?: number): void {
  if (speed < 2.5) return;
  if (nx === undefined || nz === undefined || (nx === 0 && nz === 0)) {
    const l = Math.hypot(v.vx, v.vz);
    const sg = v.speed < 0 ? -1 : 1;
    nx = l > 0.5 ? -v.vx / l : Math.sin(v.yaw) * sg;
    nz = l > 0.5 ? -v.vz / l : Math.cos(v.yaw) * sg;
  }
  crashHit(s, v, speed, nx, nz, cx, cz); // (crash) dents, bumpers, airbag, glass, rollovers
  if (v.id !== driveOf(s).current) {
    // somebody else's / an empty car: dents only, no toasts or records for us
    v.damage += hitDamage(v, speed);
    return;
  }
  const d = driveOf(s);
  v.damage += hitDamage(v, speed);
  if (speed > 5) {
    s.record.crashes++;
    s.stats.fun += 2;
    s.stats.energy = clamp(s.stats.energy - speed * 0.3, 0, 100);
    if (d.msgCd <= 0) {
      d.msgCd = 6;
      toast(s, v.damage >= 50 && v.damage < 100 ? "The engine is smoking. Maybe stop hitting things?" : pick(s, CRASH_LINES), "bad");
    }
  }
}

// ---------------------------------------------------------------- per-step bookkeeping

export function tickDrive(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  if (!d.seeded) seed(s, w);
  d.msgCd -= dt;
  d.policeCd -= dt;
  d.heat = Math.max(0, d.heat - 0.12 * dt);

  // Something else (blackout, teleport…) pulled us out of the vehicle: leave it where it is.
  if (p.mode !== "drive" && d.current >= 0) {
    const v = currentVehicle(s);
    if (v) {
      v.vx = v.vz = v.speed = 0;
    }
    d.current = -1;
  }
  if (p.mode !== "drive" && d.taxi && d.taxi.phase === "riding") d.taxi = null;
  if (p.mode !== "drive" && d.ride) d.ride = null; // blackout / teleport / brawl pulled us out

  for (const q of d.vehicles) if (q.rolling && q.id !== d.current) rollDriverless(s, q, w, dt);
  tickCrash(s, w, dt); // (crash) thrown off sleds, tumbling wrecks, the tow truck
  for (const q of d.vehicles) {
    // (crash) knocked parked cars slide + spin to a stop; their alarm runs out
    if (q.loose && q.id !== d.current && !q.flip) stepLoose(s, q, w, dt);
    if (q.alarm && q.alarm > 0) q.alarm = Math.max(0, q.alarm - dt);
  }

  const v = p.mode === "drive" ? currentVehicle(s) : null;
  if (v) {
    d.trailT -= dt;
    if (d.trailT <= 0) {
      d.trailT = 0.25;
      d.trail.push(v.x, v.z);
      if (d.trail.length > 400) {
        d.trail.splice(0, 2);
        if (d.police) d.police.idx = Math.max(0, d.police.idx - 1);
        if (d.police && d.police.seenN) d.police.seenN = Math.max(0, d.police.seenN - 1); // (policeintel)
      }
    }
    maybeSpawnPolice(s, v, dt);
  } else if (!d.police) d.trail.length = 0;

  // impounded cars: towed away once out of sight (render side: the "towed" command); far away regardless
  for (let i = d.vehicles.length - 1; i >= 0; i--) {
    const q = d.vehicles[i];
    if (q.impounded && q.id !== d.current && Math.hypot(q.x - p.x, q.z - p.z) > 700) d.vehicles.splice(i, 1); // (police) normally the render side's "towed" (out of sight) comes first
  }
  if (d.police) stepPolice(s, w, dt);
  if (d.taxi) stepTaxi(s, w, dt);
  if (d.chaser) stepChaser(s, dt);

  // walking into the vehicles you left lying around
  if (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") {
    for (const q of d.vehicles) {
      const qs = VEHICLE_SPECS[q.kind];
      const dx = p.x - q.x,
        dz = p.z - q.z;
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      if (CLIMB_ENABLED && aboveVehicle(s, q.y, q.kind)) continue; // (climb) standing on it / climbing it, not walking into it
      // oriented box push-out
      const fx = -Math.sin(q.yaw),
        fz = -Math.cos(q.yaw);
      const lf = dx * fx + dz * fz;
      const lr = dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw);
      const hl = qs.len / 2 + 0.35,
        hw = qs.wid / 2 + 0.35;
      if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) continue;
      if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
        const push = (hl - Math.abs(lf)) * Math.sign(lf || 1);
        p.x += fx * push;
        p.z += fz * push;
      } else {
        const push = (hw - Math.abs(lr)) * Math.sign(lr || 1);
        p.x += Math.cos(q.yaw) * push;
        p.z += -Math.sin(q.yaw) * push;
      }
      if (p.mode === "ski" && p.speed > 8) p.vx = p.vz = 0;
    }
    // (police) the poliisi van is solid too (was: you could walk straight through it)
    const pc = d.police;
    if (pc && !(CLIMB_ENABLED && aboveVehicle(s, w.heightAt(p.x, p.z), "police"))) {
      // (climb) up on the van
      const ps = VEHICLE_SPECS.police;
      const dx = p.x - pc.x,
        dz = p.z - pc.z;
      const fx = -Math.sin(pc.yaw),
        fz = -Math.cos(pc.yaw),
        rx = Math.cos(pc.yaw),
        rz = -Math.sin(pc.yaw);
      const lf = dx * fx + dz * fz,
        lr = dx * rx + dz * rz;
      const hl = ps.len / 2 + 0.35,
        hw = ps.wid / 2 + 0.35;
      if (Math.abs(lf) < hl && Math.abs(lr) < hw) {
        let nx: number, nz: number, push: number;
        if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
          push = (hl - Math.abs(lf)) * Math.sign(lf || 1);
          nx = fx;
          nz = fz;
        } else {
          push = (hw - Math.abs(lr)) * Math.sign(lr || 1);
          nx = rx;
          nz = rz;
        }
        p.x += nx * push;
        p.z += nz * push;
        const vn = p.vx * nx * Math.sign(push) + p.vz * nz * Math.sign(push);
        if (vn < 0) {
          p.vx -= nx * Math.sign(push) * vn;
          p.vz -= nz * Math.sign(push) * vn;
        }
      }
    }
  }

  stepSnow(s, inp, w, dt);

  // stolen ski flavour
  if (d.skis) {
    if (!s.stats.hasSkis)
      d.skis = null; // expired / taken back elsewhere
    else if (p.mode === "ski" && p.grounded && p.speed > 2) {
      const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
      let k = 1;
      if (d.skis.kind === "race")
        k = 1 + (0.3 * dt) / sp; // freshly waxed race skis
      else if (d.skis.kind === "kids") k = Math.exp(-0.35 * dt); // 90 cm of disappointment
      p.vx *= k;
      p.vy *= k;
      p.vz *= k;
      if (d.skis.kind === "kids" && rand(s) < dt * 0.01 && d.msgCd <= 0) {
        d.msgCd = 30;
        toast(s, "Your knees are at your chin. These skis were made for a six-year-old.", "drunk");
      }
    }
  }
  if (p.mode === "inside" && p.venueId) {
    const venue = w.features.venues.find((q) => q.id === p.venueId);
    if (venue?.kind === "rental" && d.skis && !d.rentalNagged) {
      d.rentalNagged = true;
      toast(
        s,
        pick(s, [
          `Rental guy: "Nice ${d.skis.label}. Funny, someone reported exactly those stolen an hour ago." He writes something down.`,
          `Rental guy: "Want those ${d.skis.label} waxed? We do 'no questions asked' waxing. €40."`,
          `Rental guy squints at your ${d.skis.label}: "Those are not ours. Those are not YOURS either, are they?"`,
        ]),
        "bad",
      );
    }
  } else if (p.mode !== "inside") d.rentalNagged = false;
  void inp;
}

// ---------------------------------------------------------------- poliisi

function maybeSpawnPolice(s: SimState, v: VehicleState, dt: number): void {
  const d = driveOf(s);
  if (d.police) return;
  if (d.trail.length < 16) return; // need a few seconds of driving
  const n = d.trail.length / 2;
  // (popin) start far enough back on our own trail to come round the last corner: >= 110 m of road behind and
  // >= 70 m in a straight line (was 16 points = 4 s back: ~10 m behind you when slow, popping up in the mirror).
  // Not that far yet (just set off, crawling): wait, the poliisi come a little later.
  let idx = -1;
  {
    let path = 0;
    for (let i = n - 1; i > 0; i--) {
      path += Math.hypot(d.trail[i * 2] - d.trail[i * 2 - 2], d.trail[i * 2 + 1] - d.trail[i * 2 - 1]);
      if (path >= 110 && Math.hypot(d.trail[i * 2 - 2] - v.x, d.trail[i * 2 - 1] - v.z) >= 70) {
        idx = i - 1;
        break;
      }
    }
  }
  if (idx < 0) return;
  const intox = s.stats.intox;
  // wanted (sim/wanted.ts): a pursuit is on, so a poliisi car comes after the vehicle right away
  if (pursuitActive(s) && wantedStars(s) >= 2) {
    if (!policeSee(s)) return; // (policeintel) nobody saw you get in / drive off: no blue lights in the mirror (yet)
    d.police = {
      phase: "chase",
      x: d.trail[idx * 2],
      z: d.trail[idx * 2 + 1],
      yaw: v.yaw,
      speed: Math.abs(v.speed),
      idx: idx + 1,
      t: 0,
      nearT: 0,
      stopT: 0,
      warned: true,
      pursuit: true,
      seenN: d.trail.length / 2,
    }; // (policeintel) seenN
    toast(s, `Blue lights in your mirror. The poliisi are on your tail. Lose them (off-road on a snowmobile works wonders) or stop (S) and give up.`, "bad");
    return;
  }
  if (d.policeCd > 0) return;
  const sp = VEHICLE_SPECS[v.kind];
  if (!sp.licence) return; // drunk on a kick sled: legal, sadly
  let rate = intox > 15 ? 0.008 + 0.03 * ((intox - 15) / 85) : 0.0004; // random breath tests: rare
  rate += d.heat * 0.0006;
  if ((v.snow ?? 0) > 0.5 || (v.screen ?? 0) > 0.5) rate += 0.006; // lumiukko-auto

  if (Math.abs(v.speed) > 25) rate += 0.01;
  if (rand(s) >= rate * dt) return;
  // appear behind, on our own trail
  const police = {
    phase: "chase" as const,
    x: d.trail[idx * 2],
    z: d.trail[idx * 2 + 1],
    yaw: v.yaw,
    speed: Math.abs(v.speed),
    idx: idx + 1,
    t: 0,
    nearT: 0,
    stopT: 0,
    warned: false,
  };
  d.police = police;
  toast(s, "Blue lights in your mirror. POLIISI! Pull over: stop the vehicle (S).", intox > 15 ? "bad" : "info");
}

function stepPolice(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  c.t += dt;
  if (c.phase === "leave") {
    // (police) a new pursuit while it's still around: the same van turns back for you
    if (pursuitActive(s) && wantedStars(s) >= 2 && p.mode === "drive" && !wantedOf(s).bust) {
      c.phase = "chase";
      c.t = 0;
      c.pursuit = true;
      c.seq = null;
      c.seenN = c.idx; // (policeintel) knows nothing new yet: its own eyes / the LKP decide
      return;
    }
    // (police) someone on foot in front of the van: wait (a toot), then edge round them
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    const ax = p.x - c.x,
      az = p.z - c.z;
    const ahead = ax * fx + az * fz,
      side = Math.abs(ax * -fz + az * fx);
    const blocked = p.mode !== "drive" && p.mode !== "inside" && ahead > 0 && ahead < 8 && side < 2.2;
    c.waitT = blocked ? (c.waitT ?? 0) + dt : 0;
    let ty = c.yaw;
    const away = ax * -fz + az * fx > 0 ? -1 : 1;
    // right in front: never edge into them; wait, then back up a few metres and go round
    if (blocked && c.waitT > 4 && ahead < 7.5 && side < 1.6) {
      c.speed = Math.max(c.speed - 4 * dt, -1.5);
      ty = c.yaw - away * 0.8; // reversing: the nose swings away from them
    } else if (blocked && (c.waitT < 2.5 || (ahead < 5.5 && side < 1.6))) c.speed = Math.max(0, c.speed - 8 * dt);
    else if (blocked && c.waitT > 4) {
      ty = c.yaw + away * 1.1;
      c.speed = Math.min(c.speed + 1.5 * dt, 2);
    } else {
      if (blocked) ty = c.yaw + away * 0.6; // steer away from them
      c.speed = Math.min(c.speed + (blocked ? 1.5 : 3) * dt, blocked ? 2.5 : 14);
    }
    // (police) nose against the impounded car / a wall and not getting anywhere: back up a bit, then try again
    if ((c.revT ?? 0) > 0) {
      c.revT! -= dt;
      c.speed = Math.max(c.speed - 4 * dt, -2);
      ty = c.yaw - away * 0.9;
    } else if (!(blocked && ahead < 5.5 && side < 1.6)) {
      const ox = c.x,
        oz = c.z;
      movePolice(s, c, w, ty, dt);
      c.stuckT = Math.hypot(c.x - ox, c.z - oz) < 0.4 * dt ? (c.stuckT ?? 0) + dt : 0;
      if (c.stuckT > 1.5) {
        c.stuckT = 0;
        c.revT = 2.2;
      }
      ty = NaN;
    }
    if (Number.isFinite(ty)) movePolice(s, c, w, ty, dt);
    // gone only once out of sight (render side sends "policeGone"); a far-away fallback for headless runs
    if (Math.hypot(p.x - c.x, p.z - c.z) > 700 || c.t > 180) d.police = null; // (police) normally the render side's "policeGone" (out of sight) comes first
    return;
  }
  if (c.phase === "stop") return stepStop(s, w, dt); // (police) the roadside stop
  const dist = Math.hypot(p.x - c.x, p.z - c.z);
  const wanted = pursuitActive(s);
  if (wanted) c.pursuit = true;
  else if (c.pursuit) {
    // the wanted pursuit ended (lost them / arrested elsewhere): drive off
    c.phase = "leave";
    c.t = 0;
    d.policeCd = 40;
    return;
  }
  // (policeintel) it knows where you are only while it can see you (4 Hz: view range, cone, buildings in the way);
  // out of sight it follows your tyre tracks only a little past where it last saw you, then searches round the LKP
  c.losT = (c.losT ?? 0) - dt;
  if (wanted && c.losT <= 0) {
    c.losT = 0.25;
    LOS_W = w;
    if (p.mode !== "inside" && p.mode !== "lift" && canSeeFrom(c.x, c.z, c.yaw, CONE_VAN, p.x, p.z, wantedOf(s).seeR ?? VIEW_BASE, losBlocked)) {
      seen(s, p.x, p.z);
      c.seenN = d.trail.length / 2;
    }
  }
  const sees = !wanted || policeSee(s);
  const searching = wanted && (wantedOf(s).phase === "search" || !sees); // (policeintel)
  // follow the trail (or head straight for the player when close / out of trail)
  let tx = p.x,
    tz = p.z;
  const n = sees ? d.trail.length / 2 : Math.min(d.trail.length / 2, (c.seenN ?? 0) + TRAIL_PEEK); // (policeintel)
  // (policefix) a trail point counts as reached within a speed-scaled radius, or once it is behind the van (was: only
  // within 3 m, and the van turns at a limited rate since the crash physics: a point missed by a few metres, e.g. after
  // steering round something or cutting a corner, was circled for ever while the player sat waiting, or the van drove
  // straight past them following old trail); a later point nearer than the current one skips ahead
  const pfx = -Math.sin(c.yaw),
    pfz = -Math.cos(c.yaw),
    reach = Math.max(3, Math.abs(c.speed) * 0.35);
  while (c.idx < n) {
    const qx = d.trail[c.idx * 2] - c.x,
      qz = d.trail[c.idx * 2 + 1] - c.z,
      ql = Math.hypot(qx, qz);
    if (ql < reach || (ql < 30 && qx * pfx + qz * pfz < 0)) c.idx++;
    else break;
  }
  if (c.idx < n) {
    let bj = c.idx,
      bd = Math.hypot(d.trail[c.idx * 2] - c.x, d.trail[c.idx * 2 + 1] - c.z);
    for (let j = c.idx + 1; j < Math.min(n, c.idx + 40); j++) {
      const dj = Math.hypot(d.trail[j * 2] - c.x, d.trail[j * 2 + 1] - c.z);
      if (dj < bd) {
        bd = dj;
        bj = j;
      }
    }
    c.idx = bj;
  }
  // (policefix) the player is close, or much nearer straight ahead than along the trail (turned back towards the van,
  // looped round): drop the old trail and go straight for them (was: only within 14 m, so a head-on van drove past)
  if (sees && c.idx < n && dist > 14) {
    // (policeintel) only straight for you when it can see you
    let rem = Math.hypot(d.trail[c.idx * 2] - c.x, d.trail[c.idx * 2 + 1] - c.z);
    for (let j = c.idx + 1; j < n && rem < 1e4; j++) rem += Math.hypot(d.trail[j * 2] - d.trail[j * 2 - 2], d.trail[j * 2 + 1] - d.trail[j * 2 - 1]);
    if (dist < 25 || rem > dist * 1.5 + 30) c.idx = n;
  }
  if (c.idx < n && (dist > 14 || !sees)) {
    tx = d.trail[c.idx * 2];
    tz = d.trail[c.idx * 2 + 1];
  } else if (!sees) {
    // (policeintel) end of what it knows: cruise the search spots round the LKP, slowly, lights on
    const it = intelOf(wantedOf(s));
    if (c.sgen !== it.gen || SP_OUT.length === 0) {
      c.sgen = it.gen;
      c.si = 0;
      SP_CAND.length = 0;
      for (const v of w.features.venues)
        if (Math.abs(v.door[0] - it.x) < SEARCH_R && Math.abs(v.door[1] - it.z) < SEARCH_R) SP_CAND.push(v.door[0], v.door[1], 2, 0);
      for (const q of d.vehicles) if (q.id !== d.current && Math.abs(q.x - it.x) < SEARCH_R && Math.abs(q.z - it.z) < SEARCH_R) SP_CAND.push(q.x, q.z, 3, 0);
      searchPoints(it, SP_CAND, 6, 7, SP_OUT, SP_SCR);
    }
    const np = SP_OUT.length / 4;
    let si = (c.si ?? 0) % np;
    if (Math.hypot(SP_OUT[si * 4] - c.x, SP_OUT[si * 4 + 1] - c.z) < 9) si = c.si = (si + 1) % np;
    tx = SP_OUT[si * 4];
    tz = SP_OUT[si * 4 + 1];
  }
  const pv = currentVehicle(s);
  const playerSpeed = pv ? Math.abs(pv.speed) : p.speed;
  let want = Math.min(42, Math.max(dist > 30 ? 16 : 6, playerSpeed + 9));
  // (crash) stopped: creep up and brake to a stop ~7 m (centre to centre) behind / beside you, never into you
  if (dist < 16 && playerSpeed < 2.5) want = Math.min(want, clamp((dist - 7) * 0.9, 0, 6));
  else if (dist < 11) want = Math.min(want, Math.max(0, playerSpeed - 0.5 - (9 - dist)));
  // never faster than it can brake (~6 of its 8 m/s²) to a stop ~7.5 m behind you: tails you, doesn't ram you
  if (dist < 60) want = Math.min(want, playerSpeed + Math.sqrt(2 * 6 * Math.max(0, dist - 7.5)));
  if (searching) want = Math.min(want, c.idx < n ? 12 : 7); // (policeintel) tracking / cruising the search
  // a poliisi van in deep snow (off the road, off the pistes) is a very slow poliisi van
  const onRoad = w.isOnRoad(c.x, c.z);
  c.offD = onRoad ? 0 : (c.offD ?? 0) + c.speed * dt;
  if (!onRoad && c.offD > 3) {
    POS.x = c.x;
    POS.z = c.z;
    if (w.collide(POS, 9)) c.offD = 3;
  }
  const deep = !onRoad && c.offD > 10 && !w.pisteAt(c.x, c.z);
  if (deep) {
    want = Math.min(want, 2.5);
    if (!c.stuckMsg && dist > 25) {
      c.stuckMsg = true;
      toast(s, "In your mirror: the poliisi van wallowing in a snowdrift, wheels spinning. An officer gets out and shakes a fist.", "good");
    }
  }
  const dx = tx - c.x,
    dz = tz - c.z;
  const dl = Math.hypot(dx, dz);
  // (policefix) slow for a sharp turn (a U-turn back to the player, a tight corner) instead of orbiting the target
  if (dl > 0.5 && dist > 7.5) {
    let da = Math.atan2(-dx, -dz) - c.yaw;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da > 1.4) want = Math.min(want, 5);
    else if (da > 0.7) want = Math.min(want, 9);
  }
  c.speed += clamp(want - c.speed, -8 * dt, 5 * dt);
  // (crash) a real van: drives along its heading (turning at a sane rate), steers round buildings, slides along walls
  movePolice(s, c, w, dl > 0.5 && dist > 7.5 ? Math.atan2(-dx, -dz) : c.yaw, dt);
  if (dist < 25) {
    c.nearT += dt;
    if (!c.warned) {
      c.warned = true;
      toast(s, '"POLIISI! Pysähdy! (Stop!)" says the megaphone. Stop the vehicle and face the music.', "bad");
    }
    // drunk behind the wheel: that's ★★ right there
    if (s.stats.intox > 15 && wantedStars(s) < 2) addHeat(s, Math.max(0, POLICE_HEAT + 1 - (s.brawl?.heat ?? 0)), "drunk driving");
  }
  if (p.mode === "drive" && pv) {
    // pulled over (or boxed in): only once the poliisi car is actually right behind you (it creeps up to
    // ~7 m when you stop, see `want` above). A van wallowing in a drift 20 m back doesn't count.
    c.lastCar = pv.id;
    // (police) or the van has stopped further back (a drift, a parked car in the way): the officer walks further
    if (playerSpeed < 2.5 && (dist < 12 || (dist < 35 && Math.abs(c.speed) < 1))) {
      c.stopT += dt;
      if (c.stopT > (dist < 12 ? 1.6 : 2.5)) return beginStop(s, pv); // (police) an officer gets out and walks up
    } else c.stopT = Math.max(0, c.stopT - dt);
    // told to stop and still flooring it: ran from the poliisi
    if (c.warned && playerSpeed > 6 && dist < 90 && sees) {
      // (policeintel) only running if they see you run
      c.fleeT = (c.fleeT ?? 0) + dt;
      if (c.fleeT > 7 && wantedStars(s) < 3)
        escalate(s, "Ran from the poliisi", "★★★ You ignore the poliisi and floor it. Now it's a proper pursuit. Lose them!");
    }
    // (no timer arrest: the old "nearT > 28 s → a second van boxes you in" busted players out of thin air;
    // you're only stopped when you actually stop next to them)
  } else if (p.mode !== "drive") {
    // (police) got out and stands still near the van (wanted or told to stop): an officer walks up on foot
    // and it's settled right there (was: nothing, or a ★★★ "you ran" even when you didn't)
    const still = p.speed < 1.5 && (p.mode === "walk" || p.mode === "ski") && !s.blackout && !s.brawl?.putka;
    c.footT = still && dist < 35 && (wanted ? sees : c.warned) ? (c.footT ?? 0) + dt : 0; // (policeintel) wanted: only if it sees you
    if (c.footT > 1.2) {
      c.footT = 0;
      return beginStop(s, null);
    }
    // on foot and moving off: wanted / drunk / hot -> they jump out and chase you on foot (src/npc/police.ts)
    if (dist < 150 && c.t > 1 && wanted && sees && p.mode !== "inside" && !s.blackout && !s.brawl?.putka && (!still || dist >= 35)) {
      // (policeintel) sees
      fledOnFoot(s, c.x, c.z, c.yaw);
      d.police = null;
      d.policeCd = 60;
      return;
    }
    if (dist > 60 || c.t > 30) {
      c.phase = "leave";
      c.t = 0;
      return;
    }
  }
  if (dist > 320 && !wanted) {
    toast(s, "You lost the poliisi! They wrote down your plate though. And your face. And your hat.", "drunk");
    addHeat(s, 20, "ran from the poliisi");
    d.police = null;
    d.policeCd = 40;
  }
}

/**
 * (crash) The poliisi van as a rigid body: turn towards heading `ty` (look-ahead probes pick a free direction
 * round buildings), move along its heading plus any sideways slide from a knock, get pushed out of walls by
 * world.collide (sliding along them), and OBB-collide with every car — a ram is a normal crash for both.
 * Its height is the terrain's (the renderer places it on the ground), never another car's roof.
 */
function movePolice(s: SimState, c: PoliceState, w: SimWorld, ty: number, dt: number): void {
  const d = driveOf(s);
  if (c.speed > 0.5) {
    const look = 4 + c.speed * 0.5;
    let best = ty;
    for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      const a = ty + off;
      let blocked = false;
      for (const f of [0.5, 1]) {
        POS.x = c.x - Math.sin(a) * look * f;
        POS.z = c.z - Math.cos(a) * look * f;
        const px = POS.x,
          pz = POS.z;
        if (w.collide(POS, 1.3) || Math.abs(POS.x - px) + Math.abs(POS.z - pz) > 1e-6 || carAt(d, px, pz, 1.4)) blocked = true;
      }
      if (!blocked) {
        best = a;
        break;
      }
    }
    ty = best;
  }
  let da = ty - c.yaw;
  da = Math.atan2(Math.sin(da), Math.cos(da));
  const turn = Math.min(Math.abs(da), (0.6 + Math.min(c.speed, 12) * 0.12) * dt);
  c.yaw += Math.sign(da) * turn;
  // a knock's sideways slide and spin die away with tyre friction
  let svx = c.svx ?? 0,
    svz = c.svz ?? 0,
    sw = c.w ?? 0;
  const sv = Math.hypot(svx, svz),
    dec = 0.6 * G * dt;
  if (sv > 0) {
    const k = Math.max(0, sv - dec) / sv;
    svx *= k;
    svz *= k;
  }
  sw = Math.abs(sw) < 3 * dt ? 0 : sw - Math.sign(sw) * 3 * dt;
  c.svx = svx;
  c.svz = svz;
  c.w = sw;
  c.yaw += sw * dt;
  const ox = c.x,
    oz = c.z;
  c.x += -Math.sin(c.yaw) * c.speed * dt + svx * dt;
  c.z += -Math.cos(c.yaw) * c.speed * dt + svz * dt;
  // walls: push the front and back circles out, slide along
  const fx = -Math.sin(c.yaw),
    fz = -Math.cos(c.yaw);
  for (const o of [1.6, -1.6, 0]) {
    POS.x = c.x + fx * o;
    POS.z = c.z + fz * o;
    const px = POS.x,
      pz = POS.z;
    if (w.collide(POS, 1.1)) {
      c.x += POS.x - px;
      c.z += POS.z - pz;
    }
  }
  const moved = Math.hypot(c.x - ox, c.z - oz);
  if (c.speed * dt > 0.01 && moved < c.speed * dt * 0.4) c.speed *= 0.9; // nose in a wall
  // other cars (parked, abandoned, the player's): oriented boxes + impulses
  for (const q of d.vehicles) {
    const A = policeBody(c, BP);
    const B = bodyOf(q, BB);
    const ct = obbContact(A, B);
    if (!ct) continue;
    const bx = B.vx,
      bz = B.vz;
    const imp = resolve(A, B, ct, 0.2, 0.35);
    setPolice(c, A);
    setBody(q, B);
    if (q.id !== d.current && imp > 0.4) q.loose = true;
    const dvb = Math.hypot(B.vx - bx, B.vz - bz);
    if (dvb > 2) registerImpact(s, q, dvb, -ct.nx, -ct.nz, ct.cx, ct.cz);
    if (q.id !== d.current && !q.entered && imp > 1.5 && !(q.alarm && q.alarm > 0)) q.alarm = 6 + Math.min(6, imp);
  }
}

/** Is (x, z) within `pad` m of any vehicle's box? (the poliisi van steers round parked / stopped cars) */
function carAt(d: DriveState, x: number, z: number, pad: number): boolean {
  for (const q of d.vehicles) {
    const dx = x - q.x,
      dz = z - q.z;
    if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
    const sp = VEHICLE_SPECS[q.kind];
    const lf = dx * -Math.sin(q.yaw) + dz * -Math.cos(q.yaw),
      lr = dx * Math.cos(q.yaw) - dz * Math.sin(q.yaw);
    if (Math.abs(lf) < sp.len / 2 + pad && Math.abs(lr) < sp.wid / 2 + pad) return true;
  }
  return false;
}

function resolveStop(s: SimState, w: SimWorld, fled: boolean): void {
  const d = driveOf(s);
  const c = d.police!;
  const st = s.stats;
  const p = s.player;
  // (police) stopped on foot next to the car you just got out of: that car counts
  const lc = p.mode !== "drive" && c.seq?.carId !== undefined ? (d.vehicles.find((q) => q.id === c.seq!.carId) ?? null) : null;
  const v = p.mode === "drive" ? currentVehicle(s) : lc && Math.hypot(lc.x - p.x, lc.z - p.z) < 20 ? lc : null;
  const promille = (st.intox * 0.025).toFixed(2);
  const stars = wantedStars(s);
  const reason = wantedOf(s).reason || "fleeing the poliisi";
  // (police) the van stays parked: stepStop walks the officer back, then it drives off
  if (!c.seq) c.phase = "leave";
  c.t = 0;
  c.speed = 0;
  d.policeCd = 60;
  if (st.intox < 15 && !fled && stars < 2 && v && ((v.snow ?? 0) > 0.5 || (v.screen ?? 0) > 0.5)) {
    const fine = Math.min(st.money, 100);
    st.money -= fine;
    d.heat = Math.max(0, d.heat - 10);
    toast(
      s,
      `Breath test: ${promille} ‰, fine. But: "Lumiukko-auto!" (snowman car). Driving with snow on the windows: €${fine} fine. Brush it off (hold E next to it).`,
      "bad",
    );
    return;
  }
  if (st.intox < 15 && !fled && stars < 2) {
    if (v && v.stolen && d.heat > 40) {
      const fine = Math.min(st.money, 200);
      st.money -= fine;
      d.heat = 0;
      clearWanted(s);
      impoundLater(s, v, w, c);
      toast(s, `Breath test ${promille} ‰. Not your car, though: impounded, fine €${fine}.`, "bad");
      return;
    }
    st.fun += 2;
    toast(s, `"Puhalla tähän." Breath test: ${promille} ‰. "Kiitos, hyvää matkaa!" Finnish poliisi test everyone. You may continue.`, "good");
    return;
  }
  const drunk = st.intox >= 15;
  const what = drunk ? `RATTIJUOPPO, ${promille} ‰` : `Wanted ${"★".repeat(Math.max(1, stars))} (${reason.toLowerCase()})`;
  const putka = fled || st.intox >= 45 || stars >= 3;
  let fine = Math.round(300 + st.intox * 15 + (fled ? 250 : 0) + (v?.stolen ? 150 : 0) + stars * 50);
  const paid = Math.min(Math.floor(st.money * 0.7), fine); // leave enough for a taxi; the rest gets invoiced
  st.money -= paid;
  const unpaid = fine - paid;
  fine = paid;
  if (v) impoundLater(s, v, w, c);
  d.heat = 0;
  clearWanted(s);
  // booked at the roadside: no night in the putka / teleport, you walk on from here
  void putka;
  if (drunk) d.licenceBanDay = day(s);
  // (police) the van stays (stepStop walks the officer back, then it drives off); one short toast
  toast(s, `${what}. Fine €${fine}${unpaid ? ` (+€${unpaid} invoiced)` : ""}${drunk ? ", licence gone for the day" : ""}. Car impounded.`, "bad");
  void hourOfDay;
}

/**
 * (police) Roadside stop, step by step (the render side shows it: src/npc/police.ts orders.stop): the van
 * parks behind you, an officer gets out and walks to your window ("walk"), the breath test / talk ("talk":
 * resolveStop at its start; if the car is impounded you're asked out halfway), the officer walks back and
 * gets in ("back"), then the van drives off ("leave").
 */
function beginStop(s: SimState, v: VehicleState | null): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  c.phase = "stop";
  c.t = 0;
  c.speed = 0;
  c.stopT = 0;
  // (police) on foot: the officer walks up to you (render side: orders.stop follows carX/Z = you)
  const x = v ? v.x : p.x,
    z = v ? v.z : p.z,
    yaw = v ? v.yaw : p.yaw;
  c.seq = {
    stage: "walk",
    t: 0,
    walk: clamp(Math.hypot(x - c.x, z - c.z) / 1.5 + 1.6, 2.5, 10),
    impound: -1,
    carX: x,
    carZ: z,
    carYaw: yaw,
    carId: v ? v.id : c.lastCar,
    foot: !v,
  };
}

const STOP_TALK = 5; // (police) the officer at your window: breath test, verdict (src/npc/police.ts updateStop)

function stepStop(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  const q = c.seq;
  c.speed = Math.max(0, c.speed - 8 * dt);
  if (!q) {
    c.phase = "leave";
    return;
  }
  q.t += dt;
  const pv = p.mode === "drive" ? currentVehicle(s) : null;
  // drove off before it was settled: that's running from the poliisi
  if (q.stage !== "back" && pv && Math.abs(pv.speed) > 6) {
    c.phase = "chase";
    c.seq = null;
    c.warned = true;
    escalate(s, "Ran from the poliisi", "★★★ You drive off mid-stop. The officer jogs back to the van, very annoyed.");
    return;
  }
  // (police) on foot: the officer walks to wherever you are standing
  if (p.mode !== "drive" && q.stage !== "back") {
    q.foot = true;
    q.carX = p.x;
    q.carZ = p.z;
    q.carYaw = p.yaw;
  }
  if (q.stage === "walk") {
    const away = Math.hypot(p.x - c.x, p.z - c.z);
    // got out and legged it while wanted: the officers jump out and chase you on foot (as before)
    if (p.mode !== "drive" && pursuitActive(s) && p.mode !== "inside" && away > 12 && p.speed > 2.5) {
      fledOnFoot(s, c.x, c.z, c.yaw);
      d.police = null;
      d.policeCd = 60;
      return;
    }
    // (police) walked off / went indoors when it was only a check: the officer shrugs and goes back
    if (p.mode !== "drive" && !pursuitActive(s) && (away > 40 || p.mode === "inside")) {
      q.stage = "back";
      q.t = 0;
      return;
    }
    if (q.t >= q.walk) {
      q.stage = "talk";
      q.t = 0;
      resolveStop(s, w, false);
    }
  } else if (q.stage === "talk") {
    // impounded: "Ulos autosta, kiitos." You step out (the normal exit), the car is locked
    const v = q.impound >= 0 ? d.vehicles.find((x) => x.id === q.impound) : null;
    if (v && q.t >= 2.2 && !v.impounded) {
      if (d.current === v.id) exitVehicle(s, v, w);
      v.impounded = true;
      v.vx = v.vz = v.speed = 0;
    }
    if (q.t >= STOP_TALK) {
      q.stage = "back";
      q.t = 0;
    }
  } else if (q.t >= q.walk + 0.8) {
    c.phase = "leave";
    c.t = 0;
    c.seq = null;
  }
}

/** (police) impounded at the stop: you're asked out of it a moment later (stepStop), not yanked out now. */
function impoundLater(s: SimState, v: VehicleState, w: SimWorld, c: PoliceState): void {
  if (c.seq) {
    c.seq.impound = v.id;
    v.vx = v.vz = v.speed = 0;
  } else impound(s, v, w);
}

/** The poliisi take the vehicle: you get out, it stays parked and locked, and is towed once nobody's looking. */
function impound(s: SimState, v: VehicleState, w: SimWorld): void {
  const d = driveOf(s);
  if (d.current === v.id) exitVehicle(s, v, w);
  v.impounded = true;
  v.vx = v.vz = v.speed = 0;
}

// ---------------------------------------------------------------- taxi

export function taxiFee(s: SimState, fromX: number, fromZ: number, x: number, z: number): number {
  const km = Math.hypot(x - fromX, z - fromZ) / 1000;
  const h = hourOfDay(s);
  const night = h < 6 || h >= 22;
  return Math.round(9 + km * 3.4 * 1.3 + (night ? 5 : 0));
}

/** The drop can still change: before boarding, or in the ride's first seconds before the fade jumps to it (stepTaxi). */
export function taxiDropOpen(t: TaxiState): boolean {
  return t.phase === "coming" || t.phase === "waiting" || (t.phase === "riding" && t.t < TAXI_FADE_S);
}

function callTaxi(s: SimState, name: string, x: number, z: number, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski") return toast(s, "Call a taxi when you're standing on your own two feet. Roughly.", "bad");
  if (d.taxi) return toast(s, "A taxi is already on its way. Patience is a Finnish virtue.");
  const fee = taxiFee(s, p.x, p.z, x, z);
  if (s.stats.money < fee) return toast(s, `Taxi to ${name} costs about €${fee}. You have €${Math.round(s.stats.money)}. Walking is free.`, "bad");
  // spawn somewhere it can drive to us in a straight line, ideally on a road
  let best: [number, number] | null = null;
  let bestScore = -1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (const dist of [55, 38, 24]) {
      const sx = p.x + Math.cos(a) * dist,
        sz = p.z + Math.sin(a) * dist;
      let clear = true;
      for (let k = 0; k <= dist - 6 && clear; k += 3) {
        POS.x = sx + ((p.x - sx) * k) / dist;
        POS.z = sz + ((p.z - sz) * k) / dist;
        if (w.collide(POS, 1.2)) clear = false;
      }
      if (!clear) continue;
      const score = dist + (w.isOnRoad(sx, sz) ? 60 : 0) + (w.isOnRoad((sx + p.x) / 2, (sz + p.z) / 2) ? 30 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = [sx, sz];
      }
      break;
    }
  }
  const at = best ?? [p.x + 8, p.z + 8];
  d.taxi = { phase: "coming", x: at[0], z: at[1], yaw: Math.atan2(-(p.x - at[0]), -(p.z - at[1])), speed: 9, t: 0, dest: { name, x, z }, fee };
  toast(s, `Taxi to ${name} ordered (about €${fee}). "Viisi minuuttia." It arrives in 20 seconds. Lapland minutes.`, "good");
}

/** Drop-in for a joining player: start ~60 m out, already riding, and drive up to (x, z). */
function arriveTaxi(s: SimState, name: string, x: number, z: number, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  if (d.current >= 0 || d.ride || (p.mode !== "walk" && p.mode !== "ski")) return;
  const dest = freeSpot(w, x, z, 2.6, 4, 40) ?? [x, z];
  // pick a start with a clear straight run in, preferring roads
  let best: [number, number] | null = null;
  let bestScore = -1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (const dist of [70, 50, 32]) {
      const sx = dest[0] + Math.cos(a) * dist,
        sz = dest[1] + Math.sin(a) * dist;
      let clear = true;
      for (let k = 0; k <= dist - 6 && clear; k += 3) {
        POS.x = sx + ((dest[0] - sx) * k) / dist;
        POS.z = sz + ((dest[1] - sz) * k) / dist;
        if (w.collide(POS, 1.2)) clear = false;
      }
      if (!clear) continue;
      const score = dist + (w.isOnRoad(sx, sz) ? 60 : 0) + (w.isOnRoad((sx + dest[0]) / 2, (sz + dest[1]) / 2) ? 30 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = [sx, sz];
      }
      break;
    }
  }
  const at = best ?? [dest[0] + 20, dest[1]];
  d.taxi = {
    phase: "riding",
    arrive: true,
    x: at[0],
    z: at[1],
    yaw: Math.atan2(-(dest[0] - at[0]), -(dest[1] - at[1])),
    speed: 11,
    t: 0,
    dest: { name, x: dest[0], z: dest[1] },
    fee: 0,
  };
  p.mode = "drive";
  d.current = -1;
  p.x = at[0];
  p.z = at[1];
  p.y = w.heightAt(at[0], at[1]);
  toast(
    s,
    `Your taxi from Kittilä airport pulls up next to ${name}. The ride is on the house. Go say hi!${s.stats.hasSkis ? "" : " No skis? Phone (O) → SkiBuddy brings them."}`,
    "good",
  ); // (skis)
}

function stepTaxi(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const t = d.taxi!;
  const p = s.player;
  t.t += dt;
  const fx = -Math.sin(t.yaw),
    fz = -Math.cos(t.yaw);
  switch (t.phase) {
    case "coming": {
      const dx = p.x - t.x,
        dz = p.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 6) {
        t.phase = "waiting";
        t.t = 0;
        t.speed = 0;
        toast(s, "Your taxi is here. E to get in.", "good");
        break;
      }
      const want = Math.min(11, (dist - 5) * 0.9);
      t.speed += clamp(want - t.speed, -6 * dt, 3 * dt);
      const ty = Math.atan2(-dx, -dz);
      let da = ty - t.yaw;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      t.yaw += da * Math.min(1, 3 * dt);
      t.x += -Math.sin(t.yaw) * t.speed * dt;
      t.z += -Math.cos(t.yaw) * t.speed * dt;
      POS.x = t.x;
      POS.z = t.z;
      w.collide(POS, 1.1);
      t.x = POS.x;
      t.z = POS.z;
      if (t.t > 60) {
        // got lost; just appear next to the player
        t.x = p.x + 5;
        t.z = p.z;
      }
      break;
    }
    case "waiting":
      if (t.t > 45) {
        const fee = Math.min(5, s.stats.money);
        s.stats.money -= fee;
        toast(s, `The taxi driver got bored and left. No-show fee: €${fee}.`, "bad");
        t.phase = "leaving";
        t.t = 0;
      }
      break;
    case "riding": {
      if (t.arrive) {
        // drive straight in, slow down, then drop the player off (same exit as a normal ride)
        const dx = t.dest.x - t.x,
          dz = t.dest.z - t.z;
        const dist = Math.hypot(dx, dz);
        const want = dist < 4 ? 0 : Math.min(11, (dist - 3) * 0.8);
        t.speed += clamp(want - t.speed, -7 * dt, 3 * dt);
        if (dist > 1) {
          let da = Math.atan2(-dx, -dz) - t.yaw;
          da = Math.atan2(Math.sin(da), Math.cos(da));
          t.yaw += da * Math.min(1, 2.5 * dt);
        }
        POS.x = t.x - Math.sin(t.yaw) * t.speed * dt;
        POS.z = t.z - Math.cos(t.yaw) * t.speed * dt;
        if (!w.collide(POS, 1.1)) {
          t.x = POS.x;
          t.z = POS.z;
        } else t.speed *= 0.5;
        if ((dist < 4.5 && t.speed < 0.6) || t.t > 16) {
          t.arrive = false;
          t.dest.x = t.x; // drop off right here (no fade-jump)
          t.dest.z = t.z;
          t.t = 3.61; // fall through to the drop-off below
        } else break;
      }
      if (t.t < TAXI_FADE_S) {
        t.speed = Math.min(t.speed + 4 * dt, 12);
        POS.x = t.x + fx * t.speed * dt;
        POS.z = t.z + fz * t.speed * dt;
        if (!w.collide(POS, 1.1)) {
          t.x = POS.x;
          t.z = POS.z;
        } else t.speed = 0;
      } else if (t.dest.x !== t.x || t.dest.z !== t.z) {
        // fully faded: arrive at the destination
        const at = freeSpot(w, t.dest.x, t.dest.z, 2.6, 4, 60) ?? [t.dest.x, t.dest.z];
        const km = Math.hypot(at[0] - t.x, at[1] - t.z) / 1000;
        skipTime(s, Math.max(2, km / 0.6)); // ~36 km/h through the village ((clock) no-op online)
        t.yaw = Math.atan2(-(t.dest.x - at[0]), -(t.dest.z - at[1])) + Math.PI;
        t.x = at[0];
        t.z = at[1];
        t.dest.x = at[0];
        t.dest.z = at[1];
        t.speed = 0;
      }
      if (t.t > 3.6) {
        p.mode = "walk";
        const rx = Math.cos(t.yaw),
          rz = -Math.sin(t.yaw);
        POS.x = t.x - rx * 1.8;
        POS.z = t.z - rz * 1.8;
        w.collide(POS, 0.4);
        p.x = POS.x;
        p.z = POS.z;
        p.y = w.heightAt(p.x, p.z);
        p.yaw = t.yaw;
        p.vx = p.vy = p.vz = 0;
        s.stats.warmth = clamp(s.stats.warmth + 15, 0, 100);
        toast(
          s,
          pick(s, [
            `Arrived at ${t.dest.name}. The driver says "Kiitos." That was the whole conversation.`,
            `${t.dest.name}. Safe, warm and sober-ish. Hyvä sinä!`,
          ]),
          "good",
        );
        t.phase = "leaving";
        t.t = 0;
      }
      break;
    }
    case "leaving":
      t.speed = Math.min(t.speed + 3 * dt, 12);
      POS.x = t.x + fx * t.speed * dt;
      POS.z = t.z + fz * t.speed * dt;
      if (!w.collide(POS, 1.1)) {
        t.x = POS.x;
        t.z = POS.z;
      } else t.yaw += dt * 1.5;
      if (t.t > 6) d.taxi = null;
      break;
  }
}

// ---------------------------------------------------------------- stolen skis

const SKI_MODELS: { label: string; kind: "race" | "kids" | "normal" }[] = [
  { label: "Fishcher RC-Fast race skis", kind: "race" },
  { label: "Atomik Redsterr GS race skis", kind: "race" },
  { label: "Rossignolo Hero twin-tips", kind: "normal" },
  { label: "Salamonni freeride skis", kind: "normal" },
  { label: "Heady Supershape-ish carvers", kind: "normal" },
  { label: "Elann 'Wingman' rentals (stolen twice now)", kind: "normal" },
  { label: "Little Lumi kid's skis, 90 cm", kind: "kids" },
];
const BOARD_MODELS = ["Burtonen Custom-ish snowboard", "Nitroo banana snowboard", "Lib Tekk swallowtail snowboard"];

export function skiLabel(itemId: number, board: boolean): StolenLabel {
  if (board) return { label: BOARD_MODELS[itemId % BOARD_MODELS.length], kind: "board" };
  return SKI_MODELS[(itemId * 7 + 3) % SKI_MODELS.length];
}
type StolenLabel = { label: string; kind: "race" | "kids" | "normal" | "board" };
/** every stolen pair's make, skis then boards: a pair lying in the snow travels as an index here (src/drops) */
export const STOLEN_MODELS: readonly StolenLabel[] = [...SKI_MODELS, ...BOARD_MODELS.map((label) => ({ label, kind: "board" as const }))];
/** The index of a stolen pair's make (by its label, else the first of its kind). */
export function stolenModel(label: string, kind: string): number {
  const i = STOLEN_MODELS.findIndex((m) => m.label === label);
  if (i >= 0) return i;
  const k = STOLEN_MODELS.findIndex((m) => m.kind === kind);
  return k >= 0 ? k : 0;
}

const OWNER_SHOUTS = [
  "HEI! NE ON MUN SUKSET!",
  "HEY! Those are MY skis!",
  "Seis! Varas! (Stop! Thief!)",
  "PERKELE! My skis!",
  "Those were a Christmas present!!",
];

function stealSkis(s: SimState, itemId: number, board: boolean, x: number, z: number, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  if (p.mode !== "walk") return toast(s, "Take your own skis off first (Q). Even thieves have standards.", "bad");
  if (Math.hypot(x - p.x, z - p.z) > 4 || d.taken.includes(itemId)) return;
  if (s.stats.hasSkis) return toast(s, "You already have skis. Two pairs would be greedy, even for a thief.", "bad");
  const m = skiLabel(itemId, board);
  d.taken.push(itemId);
  d.skis = { itemId, label: m.label, kind: m.kind };
  s.stats.hasSkis = true;
  addHeat(s, 10, "ski theft");
  const extra =
    m.kind === "race"
      ? " Freshly waxed. These are FAST."
      : m.kind === "kids"
        ? " …they are 90 cm long and have a cartoon reindeer on them."
        : board
          ? " You'll ride it like skis. Nobody will notice. (Everybody will notice.)"
          : "";
  toast(s, `You "borrow" a pair of ${m.label}.${extra} Q to put them on.`, m.kind === "race" ? "good" : "drunk");
  // the owner might come out right now
  if (rand(s) < 0.45) {
    let best = null as (typeof w.features.venues)[number] | null;
    let bd = 40;
    for (const v of w.features.venues) {
      const dd = Math.hypot(v.door[0] - x, v.door[1] - z);
      if (dd < bd) {
        bd = dd;
        best = v;
      }
    }
    const sx = best ? best.door[0] : x + 6,
      sz = best ? best.door[1] : z + 6;
    const shout = pick(s, OWNER_SHOUTS);
    d.chaser = { x: sx, z: sz, t: 0, itemId, shout };
    addHeat(s, 10, "ski theft");
    toast(s, `${shout} The owner just walked out${best ? ` of ${best.name}` : ""}. RUN!`, "bad");
  }
}

function returnSkis(s: SimState, x: number, z: number): void {
  const d = driveOf(s);
  const p = s.player;
  if (!d.skis || Math.hypot(x - p.x, z - p.z) > 4) return;
  if (p.mode === "ski") p.mode = "walk";
  if (p.mode !== "walk") return;
  d.taken = d.taken.filter((q) => q !== d.skis!.itemId);
  const label = d.skis.label;
  d.skis = null;
  s.stats.hasSkis = false;
  s.stats.fun += 5;
  d.heat = Math.max(0, d.heat - 15);
  if (d.chaser) d.chaser = null;
  toast(
    s,
    pick(s, [
      `You put the ${label} back. Karma +100. Somewhere a ski god smiles.`,
      `${label} returned. Your grandmother would be proud. Your inner criminal is disappointed.`,
    ]),
    "good",
  );
}

function stepChaser(s: SimState, dt: number): void {
  const d = driveOf(s);
  const c = d.chaser!;
  const p = s.player;
  c.t += dt;
  const dx = p.x - c.x,
    dz = p.z - c.z;
  const dist = Math.hypot(dx, dz);
  if (!d.skis || d.skis.itemId !== c.itemId) {
    d.chaser = null;
    return;
  }
  if (dist < 1.1 && p.mode !== "drive") {
    // caught!
    d.taken = d.taken.filter((q) => q !== c.itemId);
    d.skis = null;
    s.stats.hasSkis = false;
    if (p.mode === "ski" || p.mode === "crashed") {
      p.mode = "walk";
      p.vx = p.vy = p.vz = 0;
    }
    if (rand(s) < 0.5) {
      const fine = Math.min(80, s.stats.money);
      s.stats.money -= fine;
      toast(s, `Caught! The owner takes the skis back and demands €${fine} "for emotional damage". You pay. Fair.`, "bad");
    } else {
      s.stats.warmth = clamp(s.stats.warmth - 20, 0, 100);
      s.stats.fun += 3;
      toast(s, "Caught! The owner grabs the skis back and stuffs a snowball down your collar. −20 warmth, +1 lesson.", "bad");
    }
    d.chaser = null;
    return;
  }
  if (c.t > 22 || dist > 50) {
    toast(s, '"Ensi kerralla!" (Next time!) The owner gives up, wheezing in their après-ski boots.', "drunk");
    d.chaser = null;
    return;
  }
  const sp = c.t < 0.8 ? 0 : 5.4; // a moment of disbelief, then sprint
  if (dist > 0.01) {
    c.x += (dx / dist) * Math.min(dist, sp * dt);
    c.z += (dz / dist) * Math.min(dist, sp * dt);
  }
}

// ---------------------------------------------------------------- snow on vehicles

/** Deterministic starting snow for a parked prop (cars have been sitting there a while). */
export function propSnow(propId: number, kind: string): number {
  const h = Math.abs(Math.sin(propId * 12.9898 + 4.1) * 43758.5453) % 1;
  if (kind === "mound") return 1;
  if (kind === "car" || kind === "van") return 0.6 + 0.4 * h;
  if (kind === "snowmobile") return 0.35 + 0.4 * h;
  return 0.15 + 0.25 * h;
}

/** How badly the driver can't see, 0..1 (windscreen snow, or frost inside an enclosed cab). */
export function visibilityLoss(v: VehicleState): number {
  const frost = VEHICLE_SPECS[v.kind].enclosed ? (v.frost ?? 0) : 0;
  return Math.min(1, Math.max(v.screen ?? 0, frost * 0.85));
}

/** (wx) cold-start crank time left (s) */
let coldCrank = 0;
const SNOW_RATE = 1 / 2400; // a fully clean parked car is buried again in ~40 game minutes
const FROST_RATE = 1 / 900;

function vehBoxDist(px: number, pz: number, v: VehicleState): number {
  const sp = VEHICLE_SPECS[v.kind];
  const dx = px - v.x,
    dz = pz - v.z;
  const lf = dx * -Math.sin(v.yaw) + dz * -Math.cos(v.yaw);
  const lr = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
  return Math.hypot(Math.max(0, Math.abs(lf) - sp.len / 2), Math.max(0, Math.abs(lr) - sp.wid / 2));
}

function stepSnow(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  d.snowMsgCd = (d.snowMsgCd ?? 0) - dt;
  const cur = p.mode === "drive" ? currentVehicle(s) : null;
  if (!cur) d.leanOut = 0;
  for (const v of d.vehicles) {
    if (v === cur) continue;
    // it always snows a little in Lapland in December
    v.snow = Math.min(1, (v.snow ?? 0) + SNOW_RATE * wx.carSnow * dt); // (wx) a blizzard buries parked cars fast
    v.screen = Math.min(1, (v.screen ?? 0) + SNOW_RATE * wx.carSnow * dt);
    if (VEHICLE_SPECS[v.kind].enclosed) v.frost = Math.min(1, (v.frost ?? 0) + FROST_RATE * wx.carFrost * dt); // (wx) −30 frost
    if (wx.kind === "blizzard" && wx.k > 0.6 && !v.buried && (v.snow ?? 0) >= 1 && VEHICLE_SPECS[v.kind].enclosed) v.buried = true; // (wx) dig it out after
  }
  if (cur) {
    const spd = Math.abs(cur.speed);
    cur.frost = Math.max(0, (cur.frost ?? 0) - dt / 20); // the blower, eventually
    const snow = cur.snow ?? 0;
    if (spd > 11 && snow > 0) cur.snow = Math.max(0, snow - dt * 0.012 * (spd / 11)); // roof snow blows off
    // wipers: better over time, but snow keeps sliding down from the roof
    const floor = Math.min(cur.screen ?? 0, 0.15 + 0.45 * (cur.snow ?? 0));
    if (spd > 1) cur.screen = Math.max(floor, (cur.screen ?? 0) - dt * 0.015);
    // hold Q while driving (or the old B): wipers on max, blower on full, and you lean out swiping with your sleeve
    const wasLean = d.leanOut ?? 0;
    d.leanOut = inp.brush ? Math.min(1, wasLean + dt * 3) : Math.max(0, wasLean - dt * 4);
    if (inp.brush) {
      cur.screen = Math.max(0, (cur.screen ?? 0) - dt * 0.38);
      cur.frost = Math.max(0, (cur.frost ?? 0) - dt * 0.45);
      cur.snow = Math.max(0, (cur.snow ?? 0) - dt * (spd < 8 ? 0.2 : 0.07)); // the roof is hard to reach at speed
      if (wasLean === 0 && (cur.screen > 0.05 || cur.frost > 0.05 || cur.snow > 0.05)) {
        s.stats.fun += spd > 14 ? 2 : 0.5;
        toast(
          s,
          spd > 14
            ? pick(s, [
                `Wipers on maximum at ${Math.round(spd * 3.6)} km/h, blower on hurricane. Steering: optional.`,
                "Wipers on maximum, blower on hurricane. Rally Finland would be proud.",
              ])
            : pick(s, ["Wipers on max, blower on full. Lapland car wash: drive-through edition.", "Wipers on max. The snow fights back. You win, mostly."]),
          "info",
        );
      }
      if (Math.max(cur.screen ?? 0, VEHICLE_SPECS[cur.kind].enclosed ? (cur.frost ?? 0) : 0) < 0.02 && wasLean > 0.9 && d.snowMsgCd <= 0) {
        d.snowMsgCd = 30;
        toast(s, "Windscreen clear! You can see Lapland again. It's mostly dark.", "good");
      }
    }
    if (visibilityLoss(cur) > 0.55 && spd > 8 && d.snowMsgCd <= 0) {
      d.snowMsgCd = 30;
      toast(
        s,
        cur.kind === "snowmobile"
          ? "The snowmobile's little windscreen is caked white. You ride with your head stuck out to the side like a dog."
          : pick(s, [
              // (sled)
              "You can't see a thing. Finnish law says clear ALL windows, by the way.",
              "Driving by Braille. The wipers are doing their best. Their best is not enough.",
              "Visibility: one wiper-shaped slice of Lapland. Hold Q for max wipers.",
            ]),
        "bad",
      );
    }
  }
  // brushing / digging (hold E on foot, or the old B)
  d.brushing = -1;
  if (pushFlipped(s, inp, dt)) return; // (crash) hold E next to a flipped vehicle: push it back onto its wheels
  if (!inp.brush || (p.mode !== "walk" && p.mode !== "ski")) return;
  let best: VehicleState | null = null;
  let bd = 1.8;
  for (const v of d.vehicles) {
    const dist = vehBoxDist(p.x, p.z, v);
    if (dist < bd) {
      bd = dist;
      best = v;
    }
  }
  if (!best) return;
  const v = best;
  const dirty = Math.max(v.snow ?? 0, v.screen ?? 0, v.frost ?? 0);
  if (dirty < 0.02) return;
  d.brushing = v.id;
  const rate = v.buried ? 1 / 8 : 1 / 4.5;
  v.screen = Math.max(0, (v.screen ?? 0) - rate * 1.5 * dt);
  v.snow = Math.max(0, (v.snow ?? 0) - rate * dt);
  if ((v.screen ?? 0) < 0.25) v.frost = Math.max(0, (v.frost ?? 0) - dt * 0.6); // scraper on the ice
  s.stats.warmth = clamp(s.stats.warmth - 0.9 * dt, 0, 100); // cold hands
  if (v.buried && (v.snow ?? 0) < 0.35) {
    v.buried = false;
    s.stats.fun += 3;
    toast(s, `Dug out! Under the mound: a ${v.name}. Keep brushing, or E to drive off half-buried.`, "good");
  }
  if (Math.max(v.snow ?? 0, v.screen ?? 0, v.frost ?? 0) < 0.02) {
    v.snow = v.screen = v.frost = 0;
    d.brushing = -1;
    s.stats.fun += 1;
    toast(
      s,
      pick(s, ["Lapland car wash complete.", "Spotless. For about forty minutes.", "All windows clear. The poliisi would be proud. Your fingers would not."]),
      "good",
    );
  }
  void w;
}
