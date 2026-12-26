import { aboveVehicle } from "./climb";
import { driveOf, isMoving, newDriveState, pushOffVehicle, VEHICLE_PAD_M, VEHICLE_SPECS } from "./vehicleBase";
import { outlineOf, pushOutline } from "./vehicleOutline";
export { driveOf, newDriveState, VEHICLE_SPECS };
export type { VehicleSpec } from "./vehicleBase";
import { wx } from "../weather/state";
import { clamp, day, hourOfDay, pick, rand, toast, skipTime } from "./state";
import { bankAt, vehicleBankDrag } from "./snowBank";
import { crash } from "./crashState";
import type { DriveCommand, DriveState, PoliceState, TaxiState, VehicleKind, VehicleState } from "./driveTypes";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import type { Outline, Pushed, Standing } from "./vehicleOutline";
import { POLICE_HEAT } from "./brawlState";
import { addHeat as wantedHeat, clearWanted, escalate, fledOnFoot, intelOf, policeSee, pursuitActive, seen, wantedOf, wantedStars } from "./wanted";
import { CONE_VAN, SEARCH_R, VIEW_BASE, canSeeFrom, roadCheckRate, searchPoints } from "./policeIntel";
import { bodyFills, bodyStands, MASS, obbContact, resolve, type Body } from "./carPhysics";
import { vehicleHooks } from "./vehicleHooks";
import { towAccelScale, towLoad, towSpeedScale } from "./towLoad";
import { blockLedge } from "./ledge";
import { CAR_LEDGE_M, callTow, crashHit, crashPre, groundFollow, pushFlipped, tickCrash } from "./carCrash";
import { CAR_IN, carTraits, onLakeIce, stepSnowCar, type CarSpecLike, type CarSurface, type CarTraits } from "./snowCar";
import { SKIS_KEY } from "./keyNames";
import { reopens } from "./rep";
import { featureAnchor } from "../place/anchors.ts";

const BRAKE_MUL = 2.2;

export type { DriveCommand, DriveState, VehicleKind, VehicleState } from "./driveTypes";

const G = 9.81;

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
  ],
  kicksled: [
    [0, -0.65, 0],
    [0, 0.25, -0.1],
  ],
  snowcat: [
    [-0.6, 1.1, 1.25],
    [0.6, 1.1, 1.25],
  ],
};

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

export function currentVehicle(s: SimState): VehicleState | null {
  const d = driveOf(s);
  if (d.current < 0) return null;
  return d.vehicles.find((v) => v.id === d.current) ?? null;
}

/** game minutes, twelve real minutes of play */
export const LICENCE_BAN_MIN = 360;
export const NO_LICENCE_FINE = 100;
const NO_LICENCE_REST_S = 180;

export function licenceBanned(s: SimState): boolean {
  return s.time < (driveOf(s).licenceUntil ?? 0);
}

function returnLicence(s: SimState, d: DriveState): void {
  if (!d.licenceUntil || s.time < d.licenceUntil) return;
  d.licenceUntil = undefined;
  toast(s, "You have your driving licence back.", "good");
}

function addHeat(s: SimState, n: number, reason = "theft"): void {
  wantedHeat(s, n, reason, true);
}

const N: Vec3 = { x: 0, y: 1, z: 0 };
const POS: Vec3 = { x: 0, y: 0, z: 0 };
const TAXI_FADE_S = 2;
/** seconds a taxi stands while its passenger gets in or out */
const TAXI_BOARD_S = 1;
const TAXI_LET_OUT_SEAT = 2;
const ARRIVE_MAX_S = 14;
const ARRIVE_STUCK_S = 1.2;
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
const TRAIL_PEEK = 8;

export const vehicleName = (kind: VehicleKind, n: number): string =>
  kind === "car" ? CAR_NAMES[n % CAR_NAMES.length] : kind === "van" ? VAN_NAMES[n % VAN_NAMES.length] : VEHICLE_SPECS[kind].name;

export function makeVehicle(
  s: SimState,
  kind: VehicleKind,
  x: number,
  z: number,
  yaw: number,
  color: string,
  w: SimWorld,
  propId = -1,
  name?: string,
): VehicleState {
  const d = driveOf(s);
  const id = d.nextId++;
  const nm = name ?? vehicleName(kind, propId >= 0 ? propId : id);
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

const VILLAGE_VEHICLES: readonly { spawn: () => string; kind: VehicleKind; color: string; minD: number }[] = [
  { spawn: () => "village", kind: "pickup", color: "#9e2020", minD: 14 },
  { spawn: () => featureAnchor("lift.gondola2000"), kind: "pickup", color: "#ececec", minD: 20 },
  { spawn: () => featureAnchor("lift.southChair"), kind: "snowcat", color: "#d22020", minD: 30 },
];

/** A friend's report does not say that a vehicle is the village's, but traffic has no pickup or groomer in these colours. */
function isVillageVehicle(v: VehicleState): boolean {
  if (v.propId >= 0) return false;
  if (v.fixture) return true;
  for (const q of VILLAGE_VEHICLES) if (q.kind === v.kind && q.color === v.color.toLowerCase()) return true;
  return false;
}

/** Every player begins with their own set, so of several alike that friends handed me only the newest stays. `vehicles` has the newest last. */
export function isKeptForVillage(v: VehicleState, vehicles: readonly VehicleState[]): boolean {
  if (!isVillageVehicle(v)) return false;
  for (let i = vehicles.length - 1; i >= 0; i--) {
    const o = vehicles[i];
    if (o === v) return true;
    if (o.entered && !o.leftBy && o.kind === v.kind && o.color === v.color && isVillageVehicle(o)) return false;
  }
  return true;
}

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
    v.stolen = v.fixture = true;
    v.snow = v.screen = kind === "snowcat" ? 0.3 : 0.75;
    v.frost = 1;
  };
  for (const q of VILLAGE_VEHICLES) put(q.spawn(), q.kind, q.color, q.minD);
}

export function newestLast(d: DriveState, v: VehicleState): void {
  d.vehicles.push(d.vehicles.splice(d.vehicles.indexOf(v), 1)[0]);
}

/** A parked car somebody brushed off, dug out or bumped into is still not theirs until they have sat in it. */
export const notYetStolen = (v: VehicleState): boolean => !v.entered && v.propId >= 0 && v.kind !== "kicksled";

function enterVehicle(s: SimState, c: Extract<DriveCommand, { a: "enterProp" | "enterNpc" | "enterOwn" }>, w: SimWorld): void {
  if (wantedOf(s).bust) return;
  const d = driveOf(s);
  const p = s.player;
  const sledKind = c.a === "enterOwn" ? d.vehicles.find((q) => q.id === c.id)?.kind : c.kind;
  const sledSki = p.mode === "ski" && sledKind === "snowmobile";
  if (p.mode === "ski" && !sledSki) return toast(s, `Take your skis off first (${SKIS_KEY}).`, "bad");
  if (p.mode !== "walk" && !sledSki) return;
  let v: VehicleState | null = null;
  if (c.a === "enterOwn") {
    v = d.vehicles.find((q) => q.id === c.id) ?? null;
    if (!v || Math.hypot(v.x - p.x, v.z - p.z) > VEHICLE_SPECS[v.kind].len / 2 + 3) return;
    if (v.impounded) return toast(s, "Impounded. The poliisi have the keys.", "bad");
  } else {
    if (Math.hypot(c.x - p.x, c.z - p.z) > 6) return;
    if (c.a === "enterProp" && d.taken.includes(c.propId)) return;
  }
  const kind = v ? v.kind : c.a !== "enterOwn" ? c.kind : "car";
  if (!v && c.a !== "enterOwn") {
    v = makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, c.a === "enterProp" ? c.propId : -1);
    if (c.a === "enterProp") {
      d.taken.push(c.propId);
      if (kind === "kicksled") toast(s, `Nobody locks a ${v.name}. W kick · A/D steer · S brake.`, "good");
      else {
        addHeat(s, 8, "car theft");
        toast(
          s,
          pick(s, [
            "Unlocked, keys in the ignition. You are now a car thief.",
            `You hot-wire the ${v.name} with a lift pass and positive thinking.`,
            "The engine-heater cable comes along for the first few metres. *twang*",
          ]),
          "info",
        );
      }
    } else {
      if (c.kind === "police") {
        const news = "You stole the POLIISI VAN. Everybody in Sirkka is filming.";
        if (wantedStars(s) >= 3) toast(s, news, "bad");
        escalate(s, "Stealing the poliisi van", `★★★ ${news}`);
      } else {
        addHeat(s, 20, "carjacking");
        toast(
          s,
          c.kind === "snowmobile"
            ? `You haul the rider off the ${v.name}. The poliisi will hear about this.`
            : `You commandeer the ${v.name}. The poliisi will hear about this.`,
          "bad",
        );
      }
    }
  }
  if (!v) return;
  if (v.flip)
    return toast(
      s,
      v.flip.rest ? "Hold E next to it to push it back onto its wheels (friends help), or phone Hinaus." : "Wait for it to stop tumbling first.",
      "bad",
    );
  if (v.buried) return toast(s, "It's still a snow sculpture. Hold E next to it to dig it out first.", "bad");
  if (c.a === "enterOwn" && notYetStolen(v)) {
    addHeat(s, 8, "car theft");
    toast(s, "Unlocked, keys in the ignition. You are now a car thief.");
  }
  v.entered = true;
  newestLast(d, v);
  enterHints(s, v, kind);
  d.current = v.id;
  seatPlayer(s, v, kind);
}

function enterHints(s: SimState, v: VehicleState, kind: VehicleKind): void {
  // the hints below wait until the theft / hot-wire line (pushed just above) has gone: one toast at a time
  if ((v.screen ?? 0) > 0.4 || ((v.frost ?? 0) > 0.5 && VEHICLE_SPECS[v.kind].enclosed)) {
    s.events.push({
      text:
        v.kind === "snowmobile"
          ? "You sit in a cold cushion of snow. (Get off and hold E next to it to brush it.)"
          : "You can't see a thing. (Get out and hold E next to it to brush.)",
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
            ? "You balance your skis on the kick sled seat."
            : "Your skis go in the boot. Carefully.",
      kind: "info",
      after: true,
    });
  }
}

function seatPlayer(s: SimState, v: VehicleState, kind: VehicleKind): void {
  const d = driveOf(s);
  const p = s.player;
  const spec = VEHICLE_SPECS[kind];
  if (wx.kind === "cold" && wx.k > 0.4 && VEHICLE_SPECS[v.kind].enclosed && v.kind !== "kicksled") {
    s.coldCrank = 2.5 + 2 * (v.frost ?? 0);
    s.events.push({
      text: "Rrr… rrr… rrrrr… The engine thinks about it at −30.",
      kind: "info",
      after: true,
    });
  }
  v.rolling = false;
  p.butt = false;
  p.mode = "drive";
  p.vx = p.vy = p.vz = 0;
  p.x = v.x;
  p.z = v.z;
  p.y = v.y;
  p.yaw = v.yaw;
  d.drunkWarned = false;
  if (spec.licence && s.stats.intox > 15) {
    d.drunkWarned = true;
    toast(s, "Drunk driving = huge fines and you lose your licence. Take a taxi (M → Call a taxi).", "drunk");
  } else if (kind === "snowcat") {
    toast(s, "6 km/h of pure power. A/D turn on the spot.", "good");
  }
  return;
}

function bailOut(s: SimState, w: SimWorld): void {
  const p = s.player;
  const v = currentVehicle(s);
  if (!v || p.mode !== "drive") return;
  if (Math.abs(v.speed) > 4) {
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
        `You bail out at ${Math.round(Math.abs(speed) * 3.6)} km/h and land like a bag of frozen laundry.`,
        `The ${v.name} carries on without you, full of confidence.`,
        "Your ride goes on an adventure of its own.",
      ]),
    );
    return;
  }
  exitVehicle(s, v, w);
  if (v.damage >= 100) toast(s, `You step out of what used to be a ${v.name}.`);
  return;
}

function boardTaxi(s: SimState): void {
  const d = driveOf(s);
  const p = s.player;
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
  t.speed = 0;
  t.side = (p.x - t.x) * Math.cos(t.yaw) - (p.z - t.z) * Math.sin(t.yaw) > 0 ? 1 : -1;
  p.mode = "drive";
  d.current = -1;
  toast(
    s,
    pick(s, [
      `Taxi to ${t.dest.name}. €${t.fee}. The driver has not said a word and never will.`,
      `Taxi to ${t.dest.name}. €${t.fee}. The driver does 80 on sheet ice with one finger.`,
      `Taxi to ${t.dest.name}. €${t.fee}. Your mum would be proud.`,
    ]),
    "good",
  );
  return;
}

function hopIn(s: SimState, c: Extract<DriveCommand, { a: "hopIn" }>): void {
  const d = driveOf(s);
  const p = s.player;
  if (d.ride || d.current >= 0 || (d.taxi && d.taxi.phase === "riding")) return;
  if (p.mode !== "walk" && p.mode !== "ski") return;
  if (Math.hypot(c.x - p.x, c.z - p.z) > 9 || !RIDE_SEATS[c.kind] || c.seat < 1 || c.seat >= RIDE_SEATS[c.kind].length) return;
  if (p.mode === "ski") toast(s, c.kind === "snowmobile" || c.kind === "kicksled" ? "You hold your skis on your lap." : "Skis off, skis in the boot.");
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

export function applyDriveCommand(s: SimState, c: DriveCommand, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  switch (c.a) {
    case "enterProp":
    case "enterNpc":
    case "enterOwn":
      return enterVehicle(s, c, w);
    case "claimProp": {
      if (p.mode !== "walk" && p.mode !== "ski") return;
      if (Math.hypot(c.x - p.x, c.z - p.z) > 6 || d.taken.includes(c.propId)) return;
      const v = makeVehicle(s, c.kind, c.x, c.z, c.yaw, c.color, w, c.propId);
      d.taken.push(c.propId);
      if (c.mound) {
        v.snow = v.screen = 1;
        v.frost = 1;
        v.buried = true;
        toast(s, "There's a car under this mound. Probably. Hold E to dig it out.");
      }
      return;
    }
    case "exit":
      return bailOut(s, w);
    case "callTaxi":
      return callTaxi(s, c.name, c.x, c.z, w);
    case "arriveTaxi":
      return arriveTaxi(s, c.name, c.x, c.z, w);
    case "cancelTaxi": {
      const t = d.taxi;
      if (t && (t.phase === "coming" || t.phase === "waiting")) {
        t.phase = "leaving";
        t.t = 0;
      }
      return;
    }
    case "moveTaxiDrop": {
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
        s.stats.money += t.fee;
        toast(s, `${c.who} left. Fare refunded; the driver drops you where they were.`);
        t.fee = 0;
      }
      return;
    }
    case "boardTaxi":
      return boardTaxi(s);
    case "hopIn":
      return hopIn(s, c);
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
    case "tow":
      return callTow(s);
    case "policeGone":
      if (d.police && d.police.phase === "leave") d.police = null;
      return;
    case "towed": {
      const i = d.vehicles.findIndex((q) => q.id === c.id && q.impounded && q.id !== d.current);
      if (i >= 0) d.vehicles.splice(i, 1);
      return;
    }
    case "clearStray": {
      const v = d.vehicles.find((q) => q.id === c.id);
      if (!v || !canClear(v, d)) return;
      if (v.propId < 0) {
        d.vehicles.splice(d.vehicles.indexOf(v), 1);
        return;
      }
      if (!c.home) return;
      v.x = c.home.x;
      v.z = c.home.z;
      v.y = w.heightAt(v.x, v.z);
      v.yaw = c.home.yaw;
      v.vx = v.vz = v.speed = 0;
      v.flip = null;
      v.sink = v.stuckT = v.offD = 0;
      return;
    }
    case "wakeProp": {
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

/** metres: whoever gets out of a car stands this far behind their seat, clear of the door as it shuts */
export const CLEAR_OF_DOOR = 0.85;
const besideDoor = (kind: VehicleKind, seat: number): number =>
  (kind === "kicksled" || kind === "snowmobile" || kind === "snowcat" ? 0 : CLEAR_OF_DOOR) - (RIDE_SEATS[kind][seat]?.[1] ?? 0);

export function exitVehicle(s: SimState, v: VehicleState, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  const spec = VEHICLE_SPECS[v.kind];
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  const side = spec.wid / 2 + (v.kind === "kicksled" || v.kind === "snowmobile" ? 0.5 : 0.7);
  let ox = v.x - rx * side,
    oz = v.z - rz * side;
  const back = besideDoor(v.kind, 0);
  for (const [a, b, c] of [
    [-1, 0, back],
    [-1, 0, 0],
    [1, 0, back],
    [1, 0, 0],
    [0, -1, 0],
    [0, 1, 0],
  ] as const) {
    POS.x = v.x + rx * a * side + fx * (b * (spec.len / 2 + 0.8) - c);
    POS.z = v.z + rz * a * side + fz * (b * (spec.len / 2 + 0.8) - c);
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
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.mode = "walk";
  p.yaw = v.yaw;
  v.vx = v.vz = 0;
  v.speed = 0;
  v.braking = false;
  d.current = -1;
}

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
  const back = besideDoor(r.kind, r.seat);
  for (const [a, b, c] of [
    [side, 0, back],
    [side, 0, 0],
    [-side, 0, back],
    [-side, 0, 0],
    [0, -1, 0],
    [0, 1, 0],
  ] as const) {
    POS.x = r.x + rx * a * off + fx * (b * (spec.len / 2 + 0.8) - c);
    POS.z = r.z + rz * a * off + fz * (b * (spec.len / 2 + 0.8) - c);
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
    p.vx = fx * r.speed * 0.6 + rx * side * 2;
    p.vz = fz * r.speed * 0.6 + rz * side * 2;
    p.speed = Math.hypot(p.vx, p.vz);
    crash(
      s,
      pick(s, [
        "You land like a sack of potatoes.",
        `"STOP THE CAR!" "No." You jump anyway.`,
        `You bail out at ${Math.round(Math.abs(r.speed) * 3.6)} km/h. ${r.nick} doesn't even slow down.`,
      ]),
    );
  }
}

export function stepDrive(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  const r = d.ride;
  if (r && d.current < 0) {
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
  if (VEHICLE_SPECS[v.kind].enclosed) s.stats.warmth = clamp(s.stats.warmth + 0.35 * dt, 0, 100);
}

function driveSteer(s: SimState, v: VehicleState, inp: SimInput, drunk: number, dt: number): number {
  const time = s.time;
  const rate = 7 * (1 - 0.8 * drunk) + 0.8;
  const lean = driveOf(s).leanOut ?? 0;
  const want = inp.right * (1 - 0.3 * lean) + lean * 0.1 * Math.sin(time * 2.7 + v.id);
  v.steer += (want - v.steer) * (1 - Math.exp(-rate * dt));
  let steer = v.steer;
  if (drunk > 0.1) {
    const a = (drunk - 0.1) * 1.1;
    steer += a * (Math.sin(time * 1.9) * Math.sin(time * 0.61 + 2) + 0.45 * Math.sin(time * 4.3 + 1));
  }
  return clamp(steer, -1, 1);
}

function bankDrag(w: SimWorld, v: VehicleState): number {
  const fx0 = -Math.sin(v.yaw),
    fz0 = -Math.cos(v.yaw);
  const bh = Math.max(bankAt(w, v.x, v.z), bankAt(w, v.x + fx0 * 1.8, v.z + fz0 * 1.8));
  if (bh > 0.03) {
    v.bank = bh;
    return vehicleBankDrag(v.kind, bh, v.vx * fx0 + v.vz * fz0);
  }
  if (v.bank) v.bank = 0;
  return 0;
}

interface CarDrive {
  steer: number;
  surface: CarSurface;
  depth: number;
  uphill: number;
  extraResist: number;
  wrecked: boolean;
}

const CAR_D: CarDrive = { steer: 0, surface: "road", depth: 0, uphill: 0, extraResist: 0, wrecked: false };

function driveCar(s: SimState, v: VehicleState, sp: CarSpecLike, traits: CarTraits, inp: SimInput, w: SimWorld, dt: number, d: CarDrive): void {
  const ci = CAR_IN;
  ci.steer = d.steer;
  ci.surface = d.surface;
  ci.depth = d.depth;
  ci.uphill = d.uphill;
  ci.extraResist = d.extraResist;
  ci.maxV = d.wrecked ? 4 : sp.maxV;
  ci.handbrake = !!inp.handbrake;
  ci.N.x = N.x;
  ci.N.y = N.y;
  ci.N.z = N.z;
  stepSnowCar(s, v, sp, traits, inp, w, dt);
  finishDrive(s, v, w, v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw), d.depth, dt, d.wrecked);
}

const FROM = { x: 0, z: 0 };

function finishDrive(s: SimState, v: VehicleState, w: SimWorld, vl: number, depth: number, dt: number, wrecked: boolean): void {
  updateSink(v, depth, vl, dt);
  collideVehicle(s, v, w);
  groundFollow(s, v, w, dt, FROM.x, FROM.z);
  v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
  if (v.damage >= 100 && !wrecked) toast(s, `The ${v.name} is wrecked. It limps on at walking pace.`, "bad");
}

// a groomer's tracks are driven, not freewheeling: it stops when the driver lets go
const TRACKS_HOLD = 2.5;
/** m/s² lost by a snowmobile with the throttle let go. */
const SLED_TRACK_DRAG = 0.8;

function driveVehicle(s: SimState, v: VehicleState, inp: SimInput, w: SimWorld, dt: number): void {
  FROM.x = v.x;
  FROM.z = v.z;
  if (crashPre(s, v, w, dt)) return;
  if ((s.coldCrank ?? 0) > 0) {
    s.coldCrank! -= dt;
    inp = { ...inp, forward: 0 };
  }
  const sp = VEHICLE_SPECS[v.kind];
  const drunk = s.stats.intox / 100;
  const steer = driveSteer(s, v, inp, drunk, dt);

  const onRoad = w.isOnRoad(v.x, v.z);
  const onPiste = !onRoad && !!w.pisteAt(v.x, v.z);
  v.offD = onRoad ? 0 : (v.offD ?? 0) + Math.hypot(v.vx, v.vz) * dt;
  if (!onRoad && v.offD > 3) {
    POS.x = v.x;
    POS.z = v.z;
    if (w.collide(POS, 9)) v.offD = 3;
  }
  const lakeIce = !onRoad && !onPiste && onLakeIce(w, v.x, v.z);
  if (lakeIce) v.offD = Math.min(v.offD, 8);
  const depth = !onRoad && !onPiste ? clamp((v.offD - 8) / 50, 0, 1) : 0;
  const deep = depth > 0;
  w.normalAt(v.x, v.z, N);

  let fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let vl = v.vx * fx + v.vz * fz;
  let vs = v.vx * rx + v.vz * rz;
  const uphill = Math.max(0, (-(N.x * fx + N.z * fz) / Math.max(0.3, N.y)) * (vl < -0.2 ? -1 : 1));

  const wrecked = v.damage >= 100;
  const towed = v.kind === "snowmobile" ? towLoad.riders : 0;
  let maxV = wrecked ? 4 : sp.maxV * towSpeedScale(towed);
  const mu = sp.offroad === "tank" ? 1 : v.kind === "snowmobile" ? 0.55 : onRoad ? 0.36 : onPiste ? 0.26 : 0.18;
  let resist = 0.12 + 0.0009 * vl * vl;
  if (deep && v.kind === "kicksled") {
    maxV = Math.min(maxV, 2);
    resist += 1.0;
  } else if (v.kind === "snowmobile" && onRoad) {
    resist += 0.4;
  }
  if (v.kind === "snowmobile" && Math.abs(inp.forward) < 0.1) resist += SLED_TRACK_DRAG;
  if (v.kind === "kicksled" && onRoad) maxV = sp.maxV;
  const resist0 = resist;
  resist += bankDrag(w, v);

  const traits = carTraits(v);
  if (traits) {
    const cd = CAR_D;
    cd.steer = steer;
    cd.surface = onRoad ? "road" : lakeIce ? "ice" : onPiste || !deep ? "packed" : "powder";
    cd.depth = depth;
    cd.uphill = uphill;
    cd.extraResist = resist - resist0;
    cd.wrecked = wrecked;
    driveCar(s, v, sp, traits, inp, w, dt, cd);
    return;
  }

  const thr = inp.forward;
  let a = 0;
  v.braking = false;
  if (thr > 0.1) {
    if (vl < -0.4) {
      a = sp.brake * BRAKE_MUL;
      v.braking = true;
    } else a = sp.accel * towAccelScale(towed) * clamp(1 - vl / maxV, -1, 1);
  } else if (thr < -0.1) {
    if (vl > 0.4) {
      a = -sp.brake * BRAKE_MUL;
      v.braking = true;
    } else a = -sp.accel * 0.7 * clamp(1 + vl / sp.maxRev, -1, 1);
  } else if (v.kind === "snowcat") {
    a = -Math.sign(vl) * Math.min(TRACKS_HOLD, Math.abs(vl) / dt);
  }
  const maxA = mu * G * (sp.offroad === "tank" ? 1 : v.braking ? 2.2 : 1.25);
  a = clamp(a, -maxA, maxA);
  if (deep && thr < -0.1 && vl < 0) resist *= 0.6;
  const handbrake = !!inp.handbrake && v.kind !== "snowcat";
  if (handbrake) {
    const hb = Math.min(Math.abs(vl) / dt, (v.kind === "kicksled" ? 2.2 : 3) * (mu / 0.36));
    a -= Math.sign(vl) * hb;
    v.braking = true;
  }
  const res = resist * Math.sign(vl);
  if (Math.abs(vl) < Math.abs(res * dt) && Math.abs(thr) < 0.1) vl = 0;
  else vl -= res * dt;
  vl += a * dt;
  if (vl > maxV + 0.5) vl -= (vl - maxV) * Math.min(1, 2 * dt);

  const gx = G * N.y * N.x,
    gz = G * N.y * N.z;
  const gMul = sp.offroad === "tank" ? 0.08 : v.kind === "snowmobile" ? 0.55 : 1;
  const gl = (gx * fx + gz * fz) * gMul;
  const gs = (gx * rx + gz * rz) * gMul;
  if (!(Math.abs(vl) < 0.1 && Math.abs(thr) < 0.1 && Math.hypot(gl, gs) < mu * G * 0.8)) {
    vl += gl * dt;
    vs += gs * dt * 0.6;
  }

  const gripMul = (onRoad ? 1 : onPiste ? 0.75 : 0.55) * (handbrake ? 0.16 : 1) * (sp.offroad === "tank" ? 1 : 1);
  vs *= Math.exp(-sp.grip * gripMul * dt);
  v.drift = Math.abs(vs);

  let yawRate: number;
  if (v.kind === "snowcat") {
    // in reverse the tail swings to the side of the key, as it does in a car
    yawRate = steer * 0.7 * (thr < -0.1 || vl < -0.1 ? clamp(vl / 0.5, -1, 1) : 1);
  } else {
    const ang = (steer * sp.steer) / (1 + Math.abs(vl) / 18);
    yawRate = (vl * Math.tan(ang)) / sp.wheelbase;
    if (handbrake) yawRate *= 1.5;
    if (v.kind === "snowmobile") {
      const cap = Math.min(1.5, 7.5 / Math.max(1, Math.abs(vl))) * (handbrake ? 1.4 : 1);
      yawRate = clamp(yawRate, -cap, cap);
    }
  }
  v.yaw -= yawRate * dt;

  fx = -Math.sin(v.yaw);
  fz = -Math.cos(v.yaw);
  rx = Math.cos(v.yaw);
  rz = -Math.sin(v.yaw);
  v.vx = fx * vl + rx * vs;
  v.vz = fz * vl + rz * vs;
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  finishDrive(s, v, w, vl, depth, dt, wrecked);
}

const SINK_MAX: Record<VehicleKind, number> = { car: 0.42, taxi: 0.42, van: 0.4, police: 0.4, pickup: 0.3, snowmobile: 0.08, kicksled: 0.12, snowcat: 0.04 };

function updateSink(v: VehicleState, depth: number, vl: number, dt: number): void {
  const stuck = Math.min(1, v.stuckT / 3);
  const moving = Math.min(1, Math.abs(vl) / 6);
  const max = SINK_MAX[v.kind] ?? 0.3;
  const target = depth > 0 ? max * (0.15 + 0.35 * depth + 0.5 * stuck) * (1 - 0.4 * moving) : 0;
  const cur = v.sink ?? 0;
  v.sink = cur + (target - cur) * (1 - Math.exp(-(target > cur ? 1.6 : 0.8) * dt));
  if (v.sink < 0.002) v.sink = 0;
}

export function vehicleSink(v: VehicleState): number {
  return v.sink ?? 0;
}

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
  "The building is fine. Your ride is not.",
  "You parked. Abruptly. Into a wall.",
  "This wall is built for −40 °C and drivers like you.",
  "That's going to buff out. (It is not going to buff out.)",
];

let SOLID_W: SimWorld | null = null;
const inWall = (pos: Vec3, r: number): boolean => SOLID_W!.collide(pos, r);
/** Moves a vehicle out of every wall that its drawn outline reaches into. */
function outOfWalls(v: Standing, o: Outline, w: SimWorld, pushed?: Pushed): boolean {
  SOLID_W = w;
  return pushOutline(v, o, inWall, pushed);
}

const KNOCK = { v: null as VehicleState | null, worst: 0, nx: 0, nz: 0 };
const knock: Pushed = (nx, nz, _by, along, right) => {
  const v = KNOCK.v!;
  const vn = v.vx * nx + v.vz * nz;
  if (vn >= 0) return;
  if (-vn > KNOCK.worst) {
    KNOCK.worst = -vn;
    KNOCK.nx = nx;
    KNOCK.nz = nz;
  }
  v.vx -= 1.3 * vn * nx;
  v.vz -= 1.3 * vn * nz;
  v.vx *= 0.75;
  v.vz *= 0.75;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  v.yaw += (along * (fx * nz - fz * nx) - right * (fz * nz + fx * nx)) * -vn * 0.01;
};

export function collideVehicle(s: SimState, v: VehicleState, w: SimWorld): void {
  KNOCK.v = v;
  KNOCK.worst = KNOCK.nx = KNOCK.nz = 0;
  const outline = outlineOf(v.kind, v.color);
  // the knock turns the vehicle, which can turn a corner back into the wall
  if (outOfWalls(v, outline, w, knock)) outOfWalls(v, outline, w);
  let worst = KNOCK.worst,
    wnx = KNOCK.nx,
    wnz = KNOCK.nz,
    wcx: number | undefined,
    wcz: number | undefined;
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
    if (q.id !== d.current && (imp > 0.4 || isMoving(q))) q.loose = true;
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
      else q.damage += dvb * 0.15;
      // an unattended car takes a knock: the alarm goes off (a parked one you never sat in)
      if (q.id !== d.current && !q.entered && imp > 1.5 && !(q.alarm && q.alarm > 0)) q.alarm = 6 + Math.min(6, imp);
    }
  }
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

export function bodyOf(v: VehicleState, b: Body): Body {
  b.yaw = v.yaw;
  b.vx = v.vx;
  b.vz = v.vz;
  b.w = v.spinV ?? 0;
  b.m = MASS[v.kind] ?? 1400;
  return bodyFills(b, v.x, v.z, outlineOf(v.kind, v.color));
}
export function setBody(v: VehicleState, b: Body): void {
  bodyStands(b, outlineOf(v.kind, v.color), v);
  v.vx = b.vx;
  v.vz = b.vz;
  v.spinV = b.w;
  v.speed = v.vx * -Math.sin(v.yaw) + v.vz * -Math.cos(v.yaw);
}
function policeBody(c: PoliceState, b: Body): Body {
  const fx = -Math.sin(c.yaw),
    fz = -Math.cos(c.yaw);
  b.yaw = c.yaw;
  b.vx = fx * c.speed + (c.svx ?? 0);
  b.vz = fz * c.speed + (c.svz ?? 0);
  b.w = c.w ?? 0;
  b.m = MASS.police;
  return bodyFills(b, c.x, c.z, outlineOf("police", ""));
}
function setPolice(c: PoliceState, b: Body): void {
  const fx = -Math.sin(c.yaw),
    fz = -Math.cos(c.yaw);
  bodyStands(b, outlineOf("police", ""), c);
  const vl = b.vx * fx + b.vz * fz;
  c.speed = Math.max(0, vl);
  c.svx = b.vx - fx * c.speed;
  c.svz = b.vz - fz * c.speed;
  c.w = b.w;
}

function stepLoose(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  const onRoad = w.isOnRoad(v.x, v.z);
  const piste = !onRoad && !!w.pisteAt(v.x, v.z);
  POS.x = v.x;
  POS.z = v.z;
  const yard = !onRoad && !piste && w.collide(POS, 9);
  const mu = onRoad || yard ? 0.32 : piste ? 0.26 : 0.55;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw),
    rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  let vl = v.vx * fx + v.vz * fz,
    vs = v.vx * rx + v.vz * rz;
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
  const ox = v.x,
    oz = v.z;
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  collideVehicle(s, v, w);
  blockLedge(w, v, ox, oz, CAR_LEDGE_M);
  v.y = w.heightAt(v.x, v.z);
  v.speed = v.vx * fx + v.vz * fz;
  if (Math.hypot(v.vx, v.vz) < 0.03 && Math.abs(v.spinV ?? 0) < 0.02) {
    v.vx = v.vz = v.speed = 0;
    v.spinV = 0;
    v.loose = false;
  }
}

function rollDriverless(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  if (v.flip || v.air) return;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let sp = v.vx * fx + v.vz * fz;
  const deep = !w.isOnRoad(v.x, v.z) && !w.pisteAt(v.x, v.z);
  const dec = (deep ? 7 : 1.6) * dt;
  sp = Math.abs(sp) <= dec ? 0 : sp - Math.sign(sp) * dec;
  v.yaw += Math.sin(s.time * 0.9 + v.id) * 0.12 * dt * Math.min(1, Math.abs(sp) / 5);
  const nfx = -Math.sin(v.yaw),
    nfz = -Math.cos(v.yaw);
  v.vx = nfx * sp;
  v.vz = nfz * sp;
  const ox = v.x,
    oz = v.z;
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  collideVehicle(s, v, w);
  blockLedge(w, v, ox, oz, CAR_LEDGE_M);
  v.y = w.heightAt(v.x, v.z);
  v.speed = v.vx * nfx + v.vz * nfz;
  if (Math.abs(v.speed) < 0.05) {
    v.vx = v.vz = v.speed = 0;
    v.rolling = false;
  }
}

function hitDamage(v: VehicleState, speed: number): number {
  const e = Math.max(0, speed - 4);
  return e * Math.sqrt(e) * (v.kind === "snowcat" ? 0.06 : 0.55);
}

export function registerImpact(s: SimState, v: VehicleState, speed: number, nx?: number, nz?: number, cx?: number, cz?: number): void {
  if (speed < 2.5) return;
  if (nx === undefined || nz === undefined || (nx === 0 && nz === 0)) {
    const l = Math.hypot(v.vx, v.vz);
    const sg = v.speed < 0 ? -1 : 1;
    nx = l > 0.5 ? -v.vx / l : Math.sin(v.yaw) * sg;
    nz = l > 0.5 ? -v.vz / l : Math.cos(v.yaw) * sg;
  }
  crashHit(s, v, speed, nx, nz, cx, cz);
  if (v.id !== driveOf(s).current) {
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

const KEEP_HIJACKED = 8;
const FORGET_M = 400;

const forgettable = (v: VehicleState, d: DriveState): boolean =>
  v.propId < 0 &&
  !!v.entered &&
  !v.own &&
  !v.fixture &&
  !v.leftBy &&
  !v.impounded &&
  !v.rolling &&
  !v.loose &&
  (!v.flip || v.flip.rest) &&
  v.id !== d.current &&
  v.id !== d.tow?.id &&
  !isKeptForVillage(v, d.vehicles);

const STREET_KINDS: ReadonlySet<VehicleKind> = new Set(["car", "van", "pickup", "taxi", "police"]);

/** A street vehicle that nobody uses: a parked one goes back to its own place, one from traffic is forgotten. */
export const canClear = (v: VehicleState, d: DriveState): boolean =>
  STREET_KINDS.has(v.kind) &&
  (v.propId < 0 ? forgettable(v, d) : !v.impounded && !v.rolling && !v.loose && (!v.flip || v.flip.rest) && v.id !== d.current && v.id !== d.tow?.id);

/** `vehicles` is in the order they became mine or were last entered. A parked car stays: its prop is gone from the world for good. */
function forgetHijacked(d: DriveState, p: { x: number; z: number }): void {
  let extra = -KEEP_HIJACKED;
  for (const v of d.vehicles) if (forgettable(v, d)) extra++;
  for (let i = 0; i < d.vehicles.length && extra > 0; i++) {
    const v = d.vehicles[i];
    if (!forgettable(v, d) || Math.hypot(v.x - p.x, v.z - p.z) < FORGET_M) continue;
    d.vehicles.splice(i--, 1);
    extra--;
  }
}

export function tickDrive(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  if (!d.seeded) seed(s, w);
  d.msgCd -= dt;
  d.policeCd -= dt;
  returnLicence(s, d);
  d.heat = Math.max(0, d.heat - 0.12 * dt);

  if (p.mode !== "drive" && d.current >= 0) {
    const v = currentVehicle(s);
    if (v) {
      v.vx = v.vz = v.speed = 0;
    }
    d.current = -1;
  }
  if (p.mode !== "drive" && d.taxi && d.taxi.phase === "riding") d.taxi = null;
  if (p.mode !== "drive" && d.ride) d.ride = null;

  for (const q of d.vehicles) if (q.rolling && q.id !== d.current) rollDriverless(s, q, w, dt);
  tickCrash(s, w, dt);
  for (const q of d.vehicles) {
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
        if (d.police && d.police.seenN) d.police.seenN = Math.max(0, d.police.seenN - 1);
      }
    }
    maybeSpawnPolice(s, w, v, dt);
  } else if (!d.police) d.trail.length = 0;

  for (let i = d.vehicles.length - 1; i >= 0; i--) {
    const q = d.vehicles[i];
    if (q.impounded && q.id !== d.current && Math.hypot(q.x - p.x, q.z - p.z) > 700) d.vehicles.splice(i, 1);
  }
  forgetHijacked(d, p);
  if (d.police) stepPolice(s, w, dt);
  if (d.taxi) stepTaxi(s, w, dt);
  if (d.chaser) stepChaser(s, dt);

  if (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed") {
    for (const q of d.vehicles) {
      if (Math.abs(p.x - q.x) > 5 || Math.abs(p.z - q.z) > 5) continue;
      if (aboveVehicle(s, q.y, q.kind)) continue;
      if (!pushOffVehicle(q, p, VEHICLE_PAD_M)) continue;
      if (p.mode === "ski" && p.speed > 8) p.vx = p.vz = 0;
    }
    const pc = d.police;
    if (pc && !aboveVehicle(s, w.heightAt(p.x, p.z), "police")) {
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

  if (d.skis) {
    if (!s.stats.hasSkis) d.skis = null;
    else if (p.mode === "ski" && p.grounded && p.speed > 2) {
      const sp = Math.hypot(p.vx, p.vy, p.vz) || 1;
      let k = 1;
      if (d.skis.kind === "race") k = 1 + (0.3 * dt) / sp;
      else if (d.skis.kind === "kids") k = Math.exp(-0.35 * dt);
      p.vx *= k;
      p.vy *= k;
      p.vz *= k;
      if (d.skis.kind === "kids" && rand(s) < dt * 0.01 && d.msgCd <= 0) {
        d.msgCd = 30;
        toast(s, "These skis were made for a six-year-old.", "drunk");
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
          `Rental guy: "Someone reported those ${d.skis.label} stolen an hour ago."`,
          `Rental guy: "Want those ${d.skis.label} waxed, no questions asked?"`,
          `Rental guy squints at your ${d.skis.label}: "Those are not YOURS, are they?"`,
        ]),
        "bad",
      );
    }
  } else if (p.mode !== "inside") d.rentalNagged = false;
  void inp;
}

function maybeSpawnPolice(s: SimState, w: SimWorld, v: VehicleState, dt: number): void {
  const d = driveOf(s);
  if (d.police) return;
  if (d.trail.length < 16) return;
  const n = d.trail.length / 2;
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
  if (pursuitActive(s) && wantedStars(s) >= 2) {
    if (!policeSee(s)) return;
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
    };
    toast(s, "The poliisi are on your tail. Lose them or stop (S) and give up.", "bad");
    return;
  }
  if (d.policeCd > 0) return;
  const sp = VEHICLE_SPECS[v.kind];
  if (!sp.licence) return;
  const rate = roadCheckRate({
    heat: d.heat,
    intox,
    snowy: (v.snow ?? 0) > 0.5 || (v.screen ?? 0) > 0.5,
    speed: v.speed,
    banned: licenceBanned(s) && w.isOnRoad(v.x, v.z),
  });
  if (rand(s) >= rate * dt) return;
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
  toast(s, "POLIISI! Pull over: stop the vehicle (S).", intox > 15 ? "bad" : "info");
}

const LOOK_BACK_S = 0.5;
/** Slower than `least` m/s over the last half second. Trees push once a frame, after any number of steps, so one step alone does not show it. */
function heldBack(c: { x: number; z: number; back?: { x: number; z: number; t: number; slow: boolean } }, least: number, dt: number): boolean {
  const b = (c.back ??= { x: c.x, z: c.z, t: 0, slow: false });
  b.t += dt;
  if (b.t < LOOK_BACK_S) return b.slow;
  b.slow = Math.hypot(c.x - b.x, c.z - b.z) < least * b.t;
  b.x = c.x;
  b.z = c.z;
  b.t = 0;
  return b.slow;
}

function stepPoliceLeave(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  if (pursuitActive(s) && wantedStars(s) >= 2 && p.mode === "drive" && !wantedOf(s).bust) {
    c.phase = "chase";
    c.t = 0;
    c.pursuit = true;
    c.seq = null;
    c.seenN = c.idx;
    return;
  }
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
    ty = c.yaw - away * 0.8;
  } else if (blocked && (c.waitT < 2.5 || (ahead < 5.5 && side < 1.6))) c.speed = Math.max(0, c.speed - 8 * dt);
  else if (blocked && c.waitT > 4) {
    ty = c.yaw + away * 1.1;
    c.speed = Math.min(c.speed + 1.5 * dt, 2);
  } else {
    if (blocked) ty = c.yaw + away * 0.6;
    c.speed = Math.min(c.speed + (blocked ? 1.5 : 3) * dt, blocked ? 2.5 : 14);
  }
  if ((c.revT ?? 0) > 0) {
    c.revT! -= dt;
    c.speed = Math.max(c.speed - 4 * dt, -2);
    ty = c.yaw - away * 0.9;
  } else if (!(blocked && ahead < 5.5 && side < 1.6)) {
    const ox = c.x,
      oz = c.z;
    movePolice(s, c, w, ty, dt);
    const slow = heldBack(c, Math.max(0.4, c.speed * 0.4), dt) || Math.hypot(c.x - ox, c.z - oz) < 0.4 * dt;
    c.stuckT = slow ? (c.stuckT ?? 0) + dt : 0;
    if (c.stuckT > 1.5) {
      c.stuckT = 0;
      c.back = undefined;
      c.revT = 2.2;
    }
    ty = NaN;
  }
  if (Number.isFinite(ty)) movePolice(s, c, w, ty, dt);
  if (Math.hypot(p.x - c.x, p.z - c.z) > 700 || c.t > 180) d.police = null;
}

const PT = { tx: 0, tz: 0 };

function followTrail(s: SimState, w: SimWorld, sees: boolean, dist: number): number {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  let tx = p.x,
    tz = p.z;
  const n = sees ? d.trail.length / 2 : Math.min(d.trail.length / 2, (c.seenN ?? 0) + TRAIL_PEEK);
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
  if (sees && c.idx < n && dist > 14) {
    let rem = Math.hypot(d.trail[c.idx * 2] - c.x, d.trail[c.idx * 2 + 1] - c.z);
    for (let j = c.idx + 1; j < n && rem < 1e4; j++) rem += Math.hypot(d.trail[j * 2] - d.trail[j * 2 - 2], d.trail[j * 2 + 1] - d.trail[j * 2 - 1]);
    if (dist < 25 || rem > dist * 1.5 + 30) c.idx = n;
  }
  if (c.idx < n && (dist > 14 || !sees)) {
    tx = d.trail[c.idx * 2];
    tz = d.trail[c.idx * 2 + 1];
  } else if (!sees) {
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
  PT.tx = tx;
  PT.tz = tz;
  return n;
}

function policeWant(s: SimState, w: SimWorld, dist: number, playerSpeed: number, searching: boolean, n: number, dt: number): number {
  const d = driveOf(s);
  const c = d.police!;
  let want = Math.min(42, Math.max(dist > 30 ? 16 : 6, playerSpeed + 9));
  // stopped: creep up and brake to a stop ~7 m (centre to centre) behind / beside you, never into you
  if (dist < 16 && playerSpeed < 2.5) want = Math.min(want, clamp((dist - 7) * 0.9, 0, 6));
  else if (dist < 11) want = Math.min(want, Math.max(0, playerSpeed - 0.5 - (9 - dist)));
  // never faster than it can brake (~6 of its 8 m/s²) to a stop ~7.5 m behind you: tails you, doesn't ram you
  if (dist < 60) want = Math.min(want, playerSpeed + Math.sqrt(2 * 6 * Math.max(0, dist - 7.5)));
  if (searching) want = Math.min(want, c.idx < n ? 12 : 7);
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
      toast(s, "The poliisi van is stuck in a snowdrift. An officer shakes a fist.", "good");
    }
  }
  return want;
}

const PULL_OVER_GRACE_S = 1.5;
const SLOWING_MS2 = 0.2;

/** Standing still or slowing down counts as pulling over; driving on for a moment does not. */
function drivesOn(c: PoliceState, driving: boolean, speed: number, dt: number): boolean {
  const slowing = speed < (c.sawSpeed ?? speed) - SLOWING_MS2 * dt;
  c.sawSpeed = speed;
  if (speed >= (driving ? 2.5 : 1.5) && !slowing) c.driveOnT = (c.driveOnT ?? 0) + dt;
  return (c.driveOnT ?? 0) > PULL_OVER_GRACE_S;
}

function policeAftermath(s: SimState, pv: VehicleState | null, playerSpeed: number, dist: number, wanted: boolean, sees: boolean, dt: number): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  if (dist < 25) {
    c.nearT += dt;
    if (!c.warned) {
      c.warned = true;
      toast(s, '"POLIISI! Pysähdy!" Stop the vehicle and face the music.', "bad");
    }
    if (drivesOn(c, !!pv, playerSpeed, dt) && s.stats.intox > 15 && wantedStars(s) < 2)
      addHeat(s, Math.max(0, POLICE_HEAT + 1 - (s.brawl?.heat ?? 0)), "drunk driving");
  }
  if (p.mode === "drive" && pv) {
    c.lastCar = pv.id;
    if (playerSpeed < 2.5 && (dist < 12 || (dist < 35 && Math.abs(c.speed) < 1))) {
      c.stopT += dt;
      if (c.stopT > (dist < 12 ? 1.6 : 2.5)) return beginStop(s, pv);
    } else c.stopT = Math.max(0, c.stopT - dt);
    if (c.warned && playerSpeed > 6 && dist < 90 && sees) {
      c.fleeT = (c.fleeT ?? 0) + dt;
      if (c.fleeT > 7 && wantedStars(s) < 3) escalate(s, "Ran from the poliisi", "★★★ Now it's a proper pursuit. Lose the poliisi!");
    }
  } else if (p.mode !== "drive") {
    const still = p.speed < 1.5 && (p.mode === "walk" || p.mode === "ski") && !s.blackout;
    c.footT = still && dist < 35 && (wanted ? sees : c.warned) ? (c.footT ?? 0) + dt : 0;
    if (c.footT > 1.2) {
      c.footT = 0;
      return beginStop(s, null);
    }
    if (dist < 150 && c.t > 1 && wanted && sees && p.mode !== "inside" && !s.blackout && (!still || dist >= 35)) {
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
    toast(s, "You lost the poliisi! They wrote down your plate though. And your hat.", "drunk");
    addHeat(s, 20, "ran from the poliisi");
    d.police = null;
    d.policeCd = 40;
  }
}

function stepPolice(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  c.t += dt;
  if (c.phase === "leave") return stepPoliceLeave(s, w, dt);
  if (c.phase === "stop") return stepStop(s, w, dt);
  const dist = Math.hypot(p.x - c.x, p.z - c.z);
  const wanted = pursuitActive(s);
  if (wanted) c.pursuit = true;
  else if (c.pursuit) {
    c.phase = "leave";
    c.t = 0;
    d.policeCd = 40;
    return;
  }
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
  const searching = wanted && (wantedOf(s).phase === "search" || !sees);
  const n = followTrail(s, w, sees, dist);
  const tx = PT.tx,
    tz = PT.tz;
  const pv = currentVehicle(s);
  const playerSpeed = pv ? Math.abs(pv.speed) : p.speed;
  let want = policeWant(s, w, dist, playerSpeed, searching, n, dt);
  const dx = tx - c.x,
    dz = tz - c.z;
  const dl = Math.hypot(dx, dz);
  if (dl > 0.5 && dist > 7.5) {
    let da = Math.atan2(-dx, -dz) - c.yaw;
    da = Math.abs(Math.atan2(Math.sin(da), Math.cos(da)));
    if (da > 1.4) want = Math.min(want, 5);
    else if (da > 0.7) want = Math.min(want, 9);
  }
  c.speed += clamp(want - c.speed, -8 * dt, 5 * dt);
  movePolice(s, c, w, dl > 0.5 && dist > 7.5 ? Math.atan2(-dx, -dz) : c.yaw, dt);
  policeAftermath(s, pv, playerSpeed, dist, wanted, sees, dt);
}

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
  outOfWalls(c, outlineOf("police", ""), w);
  const moved = Math.hypot(c.x - ox, c.z - oz);
  if (c.speed * dt > 0.01 && moved < c.speed * dt * 0.4) c.speed *= 0.9;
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
    if (q.id !== d.current && (imp > 0.4 || isMoving(q))) q.loose = true;
    const dvb = Math.hypot(B.vx - bx, B.vz - bz);
    if (dvb > 2) registerImpact(s, q, dvb, -ct.nx, -ct.nz, ct.cx, ct.cz);
    if (q.id !== d.current && !q.entered && imp > 1.5 && !(q.alarm && q.alarm > 0)) q.alarm = 6 + Math.min(6, imp);
  }
}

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
  const lc = p.mode !== "drive" && c.seq?.carId !== undefined ? (d.vehicles.find((q) => q.id === c.seq!.carId) ?? null) : null;
  const v = p.mode === "drive" ? currentVehicle(s) : lc && Math.hypot(lc.x - p.x, lc.z - p.z) < 20 ? lc : null;
  const promille = (st.intox * 0.025).toFixed(2);
  const stars = wantedStars(s);
  const reason = wantedOf(s).reason || "fleeing the poliisi";
  if (!c.seq) c.phase = "leave";
  c.t = 0;
  c.speed = 0;
  d.policeCd = 60;
  const sober = st.intox < 15 && !fled && stars < 2;
  if (sober && v && VEHICLE_SPECS[v.kind].licence && licenceBanned(s) && !(v.stolen && d.heat > 40)) {
    const fine = Math.min(Math.floor(st.money), NO_LICENCE_FINE);
    st.money -= fine;
    d.policeCd = NO_LICENCE_REST_S;
    if (c.seq) c.seq.noLicence = true;
    toast(s, `Driving with no licence: €${fine} fine. It is gone until ${reopens(s, d.licenceUntil!)}.`, "bad");
    return;
  }
  if (sober && v && ((v.snow ?? 0) > 0.5 || (v.screen ?? 0) > 0.5)) {
    const fine = Math.min(st.money, 100);
    st.money -= fine;
    d.heat = Math.max(0, d.heat - 10);
    toast(s, `Breath test: ${promille} ‰. Driving with snow on the windows: €${fine} fine. Brush it off (hold E next to it).`, "bad");
    return;
  }
  if (sober) {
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
    toast(s, `Breath test: ${promille} ‰. "Kiitos, hyvää matkaa!" You may continue.`, "good");
    return;
  }
  const drunk = st.intox >= 15;
  const what = drunk ? `RATTIJUOPPO, ${promille} ‰` : `Wanted ${"★".repeat(Math.max(1, stars))} (${reason.toLowerCase()})`;
  let fine = Math.round(300 + st.intox * 15 + (fled ? 250 : 0) + (v?.stolen ? 150 : 0) + stars * 50);
  const paid = Math.min(Math.floor(st.money * 0.7), fine);
  st.money -= paid;
  const unpaid = fine - paid;
  fine = paid;
  if (v) impoundLater(s, v, w, c);
  d.heat = 0;
  clearWanted(s);
  const losesLicence = drunk && (!v || VEHICLE_SPECS[v.kind].licence);
  if (losesLicence) {
    d.licenceBanDay = day(s);
    d.licenceUntil = s.time + LICENCE_BAN_MIN;
  }
  toast(
    s,
    `${what}. Fine €${fine}${unpaid ? ` (+€${unpaid} invoiced)` : ""}${losesLicence ? `, licence gone until ${reopens(s, d.licenceUntil!)}` : ""}. Car impounded.`,
    "bad",
  );
  void hourOfDay;
}

function beginStop(s: SimState, v: VehicleState | null): void {
  const d = driveOf(s);
  const c = d.police!;
  const p = s.player;
  c.phase = "stop";
  c.t = 0;
  c.speed = 0;
  c.stopT = 0;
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

const STOP_TALK = 5;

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
  if (q.stage !== "back" && pv && Math.abs(pv.speed) > 6) {
    c.phase = "chase";
    c.seq = null;
    c.warned = true;
    escalate(s, "Ran from the poliisi", "★★★ You drive off mid-stop. The officer is very annoyed.");
    return;
  }
  if (p.mode !== "drive" && q.stage !== "back") {
    q.foot = true;
    q.carX = p.x;
    q.carZ = p.z;
    q.carYaw = p.yaw;
  }
  if (q.stage === "walk") {
    const away = Math.hypot(p.x - c.x, p.z - c.z);
    if (p.mode !== "drive" && pursuitActive(s) && p.mode !== "inside" && away > 12 && p.speed > 2.5) {
      fledOnFoot(s, c.x, c.z, c.yaw);
      d.police = null;
      d.policeCd = 60;
      return;
    }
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

function impoundLater(s: SimState, v: VehicleState, w: SimWorld, c: PoliceState): void {
  if (c.seq) {
    c.seq.impound = v.id;
    v.vx = v.vz = v.speed = 0;
  } else impound(s, v, w);
}

function impound(s: SimState, v: VehicleState, w: SimWorld): void {
  const d = driveOf(s);
  if (d.current === v.id) exitVehicle(s, v, w);
  v.impounded = true;
  v.vx = v.vz = v.speed = 0;
}

export function taxiFee(s: SimState, fromX: number, fromZ: number, x: number, z: number): number {
  const km = Math.hypot(x - fromX, z - fromZ) / 1000;
  const h = hourOfDay(s);
  const night = h < 6 || h >= 22;
  return Math.round(9 + km * 3.4 * 1.3 + (night ? 5 : 0));
}

export function taxiDropOpen(t: TaxiState): boolean {
  return t.phase === "coming" || t.phase === "waiting" || (t.phase === "riding" && t.t < TAXI_FADE_S);
}

function callTaxi(s: SimState, name: string, x: number, z: number, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski") return toast(s, "Call a taxi when you're standing on your own two feet.", "bad");
  if (d.taxi) return toast(s, "A taxi is already on its way.");
  const fee = taxiFee(s, p.x, p.z, x, z);
  if (s.stats.money < fee) return toast(s, `Taxi to ${name} costs about €${fee}. You have €${Math.floor(s.stats.money)}. Walking is free.`, "bad");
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
  const at = best ?? freeSpot(w, p.x, p.z, 2.6, 8, 40) ?? [p.x + 8, p.z + 8];
  d.taxi = { phase: "coming", x: at[0], z: at[1], yaw: Math.atan2(-(p.x - at[0]), -(p.z - at[1])), speed: 9, t: 0, dest: { name, x, z }, fee };
  toast(s, `Taxi to ${name} ordered (about €${fee}). "Five minutes." It takes 20 seconds.`, "good");
}

function arriveTaxi(s: SimState, name: string, x: number, z: number, w: SimWorld): void {
  const d = driveOf(s);
  const p = s.player;
  if (d.current >= 0 || d.ride || (p.mode !== "walk" && p.mode !== "ski")) return;
  const dest = freeSpot(w, x, z, 2.6, 4, 40) ?? [x, z];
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
  const at = best ?? freeSpot(w, dest[0], dest[1], 2.6, 0, 40) ?? [dest[0] + 20, dest[1]];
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
  toast(s, `Your taxi pulls up next to ${name}. The ride is on the house.${s.stats.hasSkis ? "" : ` No skis? Phone → SkiBuddy brings them.`}`, "good");
}

const TAXI = outlineOf("taxi", "");
const TAXI_STUCK_S = 1.2;
const TAXI_LOST_S = 6;
const TAXI_NEAR_M = 30;
const TAXI_AT = { x: 0, z: 0, yaw: 0 };

function taxiOffCars(d: DriveState, t: Standing): boolean {
  let hit = false;
  for (const q of d.vehicles) {
    if (Math.abs(q.x - t.x) > 8 || Math.abs(q.z - t.z) > 8) continue;
    BP.yaw = t.yaw;
    const c = obbContact(bodyFills(BP, t.x, t.z, TAXI), bodyOf(q, BB));
    if (!c) continue;
    t.x += c.nx * c.depth;
    t.z += c.nz * c.depth;
    hit = true;
  }
  return hit;
}

/** Drives the taxi on in the way it is given, unless something solid is there. */
function taxiMoves(d: DriveState, t: TaxiState, w: SimWorld, yaw: number, dt: number): boolean {
  TAXI_AT.yaw = yaw;
  const x = (TAXI_AT.x = t.x - Math.sin(yaw) * t.speed * dt),
    z = (TAXI_AT.z = t.z - Math.cos(yaw) * t.speed * dt);
  if (outOfWalls(TAXI_AT, TAXI, w) || taxiOffCars(d, TAXI_AT)) return false;
  t.x = x;
  t.z = z;
  t.yaw = yaw;
  return true;
}

/** Drives the taxi on along whatever it touches; false when that holds it up. */
function taxiSlides(d: DriveState, t: TaxiState, w: SimWorld, dt: number): boolean {
  const ox = t.x,
    oz = t.z,
    step = t.speed * dt;
  t.x -= Math.sin(t.yaw) * step;
  t.z -= Math.cos(t.yaw) * step;
  const hit = outOfWalls(t, TAXI, w);
  if (hit) {
    t.speed = Math.min(t.speed, 4);
    for (let i = 0; i < 3 && outOfWalls(t, TAXI, w); i++);
  }
  return !(taxiOffCars(d, t) || hit) || Math.hypot(t.x - ox, t.z - oz) > step * 0.4;
}

function stepTaxi(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const t = d.taxi!;
  const p = s.player;
  t.t += dt;
  switch (t.phase) {
    case "coming": {
      const dx = p.x - t.x,
        dz = p.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 6 || t.stop) {
        t.stop = false;
        t.stuck = 0;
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
      const held = !taxiSlides(d, t, w, dt);
      const pushedBack = heldBack(t, t.speed > 1 ? t.speed * 0.4 : 0, dt);
      t.stuck = held || pushedBack ? (t.stuck ?? 0) + dt : 0;
      if (t.stuck > TAXI_STUCK_S && dist < TAXI_NEAR_M) t.stop = true;
      else if (t.stuck > TAXI_LOST_S || t.t > 60) {
        [t.x, t.z] = freeSpot(w, p.x, p.z, 2.6, 4, 40) ?? [p.x + 5, p.z];
        t.stop = true;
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
        if (taxiMoves(d, t, w, t.yaw, dt)) t.stuck = 0;
        else {
          t.speed *= 0.5;
          t.stuck = (t.stuck ?? 0) + dt;
        }
        if ((dist < 4.5 && t.speed < 0.6) || t.t > ARRIVE_MAX_S || (t.stuck ?? 0) > ARRIVE_STUCK_S) {
          if (dist >= 4.5) {
            const at = freeSpot(w, t.dest.x, t.dest.z, 2.6, 0, 40) ?? [t.dest.x, t.dest.z];
            t.x = at[0];
            t.z = at[1];
          }
          t.arrive = false;
          t.speed = 0;
          t.dest.x = t.x;
          t.dest.z = t.z;
          t.t = 3.61;
        } else break;
      }
      if (t.t < TAXI_BOARD_S) break;
      if (t.t < TAXI_FADE_S) {
        const da = Math.atan2(-(t.dest.x - t.x), -(t.dest.z - t.z)) - t.yaw;
        t.yaw += Math.atan2(Math.sin(da), Math.cos(da)) * Math.min(1, 1.2 * dt);
        t.speed = Math.min(t.speed + 4 * dt, 12);
        if (!taxiMoves(d, t, w, t.yaw, dt)) t.speed = 0;
      } else if (t.dest.x !== t.x || t.dest.z !== t.z) {
        const at = freeSpot(w, t.dest.x, t.dest.z, 2.6, 4, 60) ?? [t.dest.x, t.dest.z];
        const km = Math.hypot(at[0] - t.x, at[1] - t.z) / 1000;
        skipTime(s, Math.max(2, km / 0.6));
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
        const back = besideDoor("taxi", TAXI_LET_OUT_SEAT),
          same = 1.8 * (t.side ?? -1);
        for (const [out, along] of [
          [same, back],
          [same, 0],
          [-same, back],
        ]) {
          POS.x = t.x + rx * out + Math.sin(t.yaw) * along;
          POS.z = t.z + rz * out + Math.cos(t.yaw) * along;
          if (!w.collide(POS, 0.4)) break;
        }
        p.x = POS.x;
        p.z = POS.z;
        p.y = w.heightAt(p.x, p.z);
        p.yaw = t.yaw;
        p.vx = p.vy = p.vz = 0;
        s.stats.warmth = clamp(s.stats.warmth + 15, 0, 100);
        toast(s, pick(s, [`Arrived at ${t.dest.name}. The driver says "Kiitos."`, `${t.dest.name}. Safe, warm and sober-ish.`]), "good");
        t.phase = "leaving";
        t.t = -TAXI_BOARD_S;
      }
      break;
    }
    case "leaving":
      if (t.t < 0) break;
      t.speed = Math.min(t.speed + 3 * dt, 12);
      if (t.stuck) t.yaw += dt * 1.5;
      t.stuck = taxiSlides(d, t, w, dt) ? 0 : 1;
      if (t.t > 6) d.taxi = null;
      break;
  }
}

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
export const STOLEN_MODELS: readonly StolenLabel[] = [...SKI_MODELS, ...BOARD_MODELS.map((label) => ({ label, kind: "board" as const }))];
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
  if (p.mode !== "walk") return toast(s, `Take your own skis off first (${SKIS_KEY}).`, "bad");
  if (Math.hypot(x - p.x, z - p.z) > 4 || d.taken.includes(itemId)) return;
  if (s.stats.hasSkis) return toast(s, "Two pairs would be greedy, even for a thief.", "bad");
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
          ? " Nobody will notice. (Everybody will notice.)"
          : "";
  toast(s, `You "borrow" a pair of ${m.label}.${extra} ${SKIS_KEY} to put them on.`, m.kind === "race" ? "good" : "drunk");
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
    toast(s, `${shout} The owner just walked out. RUN!`, "bad");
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
  toast(s, pick(s, [`You put the ${label} back. Somewhere a ski god smiles.`, `${label} returned. Your inner criminal is disappointed.`]), "good");
}

export const CHASE_AFTER_S = 0.8;
export const CHASE_MS = 5.4;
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
      toast(s, `Caught! The owner takes the skis and €${fine} "for emotional damage".`, "bad");
    } else {
      s.stats.warmth = clamp(s.stats.warmth - 20, 0, 100);
      s.stats.fun += 3;
      toast(s, "Caught! The owner takes the skis and stuffs a snowball down your collar.", "bad");
    }
    d.chaser = null;
    return;
  }
  if (c.t > 22 || dist > 50) {
    toast(s, "The owner gives up, wheezing in their après-ski boots.", "drunk");
    d.chaser = null;
    return;
  }
  const sp = c.t < CHASE_AFTER_S ? 0 : CHASE_MS;
  if (dist > 0.01) {
    c.x += (dx / dist) * Math.min(dist, sp * dt);
    c.z += (dz / dist) * Math.min(dist, sp * dt);
  }
}

export function propSnow(propId: number, kind: string): number {
  const h = Math.abs(Math.sin(propId * 12.9898 + 4.1) * 43758.5453) % 1;
  if (kind === "mound") return 1;
  if (kind === "car" || kind === "van") return 0.6 + 0.4 * h;
  if (kind === "snowmobile") return 0.35 + 0.4 * h;
  return 0.15 + 0.25 * h;
}

export function visibilityLoss(v: VehicleState): number {
  const frost = VEHICLE_SPECS[v.kind].enclosed ? (v.frost ?? 0) : 0;
  return Math.min(1, Math.max(v.screen ?? 0, frost * 0.85));
}

const SNOW_RATE = 1 / 2400;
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
    v.snow = Math.min(1, (v.snow ?? 0) + SNOW_RATE * wx.carSnow * dt);
    v.screen = Math.min(1, (v.screen ?? 0) + SNOW_RATE * wx.carSnow * dt);
    if (VEHICLE_SPECS[v.kind].enclosed) v.frost = Math.min(1, (v.frost ?? 0) + FROST_RATE * wx.carFrost * dt);
    if (wx.kind === "blizzard" && wx.k > 0.6 && !v.buried && (v.snow ?? 0) >= 1 && VEHICLE_SPECS[v.kind].enclosed) v.buried = true;
  }
  if (cur) {
    const spd = Math.abs(cur.speed);
    cur.frost = Math.max(0, (cur.frost ?? 0) - dt / 20);
    const snow = cur.snow ?? 0;
    if (spd > 11 && snow > 0) cur.snow = Math.max(0, snow - dt * 0.012 * (spd / 11));
    const floor = Math.min(cur.screen ?? 0, 0.15 + 0.45 * (cur.snow ?? 0));
    if (spd > 1) cur.screen = Math.max(floor, (cur.screen ?? 0) - dt * 0.015);
    const wasLean = d.leanOut ?? 0;
    d.leanOut = inp.brush ? Math.min(1, wasLean + dt * 3) : Math.max(0, wasLean - dt * 4);
    if (inp.brush) {
      cur.screen = Math.max(0, (cur.screen ?? 0) - dt * 0.38);
      cur.frost = Math.max(0, (cur.frost ?? 0) - dt * 0.45);
      cur.snow = Math.max(0, (cur.snow ?? 0) - dt * (spd < 8 ? 0.2 : 0.07));
      if (wasLean === 0 && (cur.screen > 0.05 || cur.frost > 0.05 || cur.snow > 0.05)) {
        s.stats.fun += spd > 14 ? 2 : 0.5;
        toast(
          s,
          spd > 14
            ? pick(s, [`Wipers on maximum at ${Math.round(spd * 3.6)} km/h. Steering: optional.`, "Wipers on maximum. A rally driver would be proud."])
            : pick(s, ["Car wash, drive-through edition.", "The snow fights back. You win, mostly."]),
          "info",
        );
      }
      if (Math.max(cur.screen ?? 0, VEHICLE_SPECS[cur.kind].enclosed ? (cur.frost ?? 0) : 0) < 0.02 && wasLean > 0.9 && d.snowMsgCd <= 0) {
        d.snowMsgCd = 30;
        toast(s, "You can see the road again. It's mostly dark.", "good");
      }
    }
    if (visibilityLoss(cur) > 0.55 && spd > 8 && d.snowMsgCd <= 0) {
      d.snowMsgCd = 30;
      toast(
        s,
        cur.kind === "snowmobile"
          ? "You ride with your head stuck out to the side like a dog."
          : pick(s, ["You can't see a thing.", "Driving by Braille. Hold Q for max wipers.", "You see one wiper-shaped slice of road. Hold Q for max wipers."]),
        "bad",
      );
    }
  }
  d.brushing = -1;
  if (pushFlipped(s, inp, dt)) return;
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
  if ((v.screen ?? 0) < 0.25) v.frost = Math.max(0, (v.frost ?? 0) - dt * 0.6);
  s.stats.warmth = clamp(s.stats.warmth - 0.9 * dt, 0, 100);
  if (v.buried && (v.snow ?? 0) < 0.35) {
    v.buried = false;
    s.stats.fun += 3;
    toast(s, `Dug out: a ${v.name}. Keep brushing, or E to drive off half-buried.`, "good");
  }
  if (Math.max(v.snow ?? 0, v.screen ?? 0, v.frost ?? 0) < 0.02) {
    v.snow = v.screen = v.frost = 0;
    d.brushing = -1;
    s.stats.fun += 1;
    toast(s, pick(s, ["Car wash complete.", "Spotless. For about forty minutes.", "All windows clear. The poliisi would be proud."]), "good");
  }
  void w;
}

vehicleHooks.collide = collideVehicle;
vehicleHooks.exit = exitVehicle;
