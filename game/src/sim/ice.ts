import { BLACKOUT_FADE } from "./stats";
import { brawlState } from "./brawl";
import { currentVehicle, driveOf } from "./vehicle";
import { clamp, pick, rand, toast, skipTime, TIME_SCALE } from "./state";
import { lakeAt, thicknessAt, type IceSample, type LakeInfo } from "./iceField";
import type { VehicleKind } from "./driveTypes";
import type { SimInput, SimState, SimWorld } from "./types";
import { onBoard } from "./board";
import type { IceHole, IceState, SwimState } from "./iceTypes";
export type { IceHole, IceState, IceWreck, SwimState } from "./iceTypes";

export function iceOf(s: SimState): IceState {
  if (!s.ice) {
    s.ice = {
      stress: 0,
      crackSeq: 0,
      crackX: 0,
      crackZ: 0,
      crackHard: 0,
      crackCd: 0,
      warned: 0,
      plungeSeq: 0,
      plungeHeavy: false,
      climbSeq: 0,
      climbOk: false,
      swim: null,
      wet: 0,
      wetMsgCd: 0,
      skim: null,
      holes: [],
      wrecks: [],
      nextId: 1,
      rescue: null,
      air: false,
      spike: 0,
      metFisher: false,
      plunges: 0,
      lakeId: "",
      thick: 0,
      need: 0,
    };
  }
  return s.ice;
}

const VEHICLE_LOAD: Record<VehicleKind, number> = {
  kicksled: 1.1,
  snowmobile: 1.9,
  car: 4.6,
  taxi: 4.8,
  van: 6,
  pickup: 6,
  police: 6.2,
  snowcat: 9,
};
const HOLE_R: Record<VehicleKind, number> = {
  kicksled: 1.6,
  snowmobile: 2.2,
  car: 3.2,
  taxi: 3.2,
  van: 3.6,
  pickup: 3.6,
  police: 3.6,
  snowcat: 4.5,
};
export const SKIM_SPEED = 8;
const MAX_FAILS = 4;
export const SWIM_LIMIT = 28;

const SAMPLE: IceSample = { t: 0, why: "solid" };

function holeAt(ice: IceState, x: number, z: number, pad: number): IceHole | null {
  for (const h of ice.holes) if (Math.hypot(x - h.x, z - h.z) < h.r - pad) return h;
  return null;
}

function iceThick(s: SimState, L: LakeInfo, x: number, z: number): IceSample {
  thicknessAt(L, x, z, SAMPLE);
  const ice = iceOf(s);
  for (const h of ice.holes) {
    const d = Math.hypot(x - h.x, z - h.z);
    if (d > h.r + 3) continue;
    const age = (s.time - h.t0) / TIME_SCALE; // real seconds
    const fresh = age < 120 ? 0 : Math.min(8, (age - 120) / 20);
    const edge = d < h.r ? fresh : fresh + (SAMPLE.t - fresh) * Math.min(1, 0.3 + (d - h.r) / 2);
    if (edge < SAMPLE.t) {
      SAMPLE.t = edge;
      SAMPLE.why = "patch";
    }
  }
  return SAMPLE;
}

const HOLE_OPEN_S = 600;
const LEAD_OPEN_S = 180;

function addHole(s: SimState, x: number, z: number, r: number, level: number, kind: IceHole["kind"]): IceHole {
  const ice = iceOf(s);
  const h: IceHole = { id: ice.nextId++, x, z, r, t0: s.time, level, kind };
  ice.holes.push(h);
  if (ice.holes.length > 40) ice.holes.splice(0, ice.holes.length - 40);
  return h;
}

export function stepIce(s: SimState, inp: SimInput, w: SimWorld, dt: number): boolean {
  const ice = s.ice;
  if (!ice) return false;
  const p = s.player;
  for (let i = 0; i < ice.holes.length; i++)
    if ((s.time - ice.holes[i].t0) / TIME_SCALE > (ice.holes[i].kind === "lead" ? LEAD_OPEN_S : HOLE_OPEN_S)) {
      ice.holes.splice(i, 1);
      break;
    }

  if (ice.rescue) {
    if (!ice.rescue.applied && (!s.blackout || s.blackout.t >= BLACKOUT_FADE)) {
      ice.rescue.applied = true;
      wakeRescued(s, w);
    }
    if (ice.rescue.applied && !s.blackout) ice.rescue = null;
    return !!ice.rescue;
  }

  const sw = ice.swim;
  if (!sw) return false;
  if (s.blackout || p.mode === "inside" || p.mode === "lift" || Math.hypot(p.x - sw.x, p.z - sw.z) > 6) {
    ice.swim = null;
    return false;
  }
  return swim(s, sw, inp, w, dt);
}

function swim(s: SimState, sw: SwimState, inp: SimInput, w: SimWorld, dt: number): boolean {
  const ice = iceOf(s);
  const p = s.player;
  const st = s.stats;
  const ease = (sw.ease = inp.ease ?? 1);
  sw.t += dt;
  sw.msgCd -= dt;
  p.mode = "walk";
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.grounded = true;
  p.trick = null;
  p.tuck = p.plough = false;
  const wob = Math.sin(sw.t * 2.3) * 0.25;
  p.x = sw.x + Math.sin(sw.yaw) * -0.2 + Math.cos(sw.t * 1.7) * 0.15;
  p.z = sw.z + Math.cos(sw.yaw) * -0.2 + Math.sin(sw.t * 1.3) * 0.15;
  p.yaw = sw.yaw + wob * 0.3;
  p.y = sw.level - 1.32 + Math.sin(sw.t * 3.1) * 0.07 + Math.min(0.35, sw.grip * 0.4);
  p.walkPhase += dt * 6;

  st.intox = clamp(st.intox - 0.5 * dt, 0, 100);

  const side = inp.right > 0.5 ? 1 : inp.right < -0.5 ? -1 : 0;
  const drunk = st.intox / 100;
  const weak = sw.t > SWIM_LIMIT * ease * 0.6 ? 0.75 : 1;
  if (side !== 0 && side !== sw.lastSide) {
    if (rand(s) > drunk * 0.45) sw.grip += 0.11 * weak * ease;
    sw.lastSide = side;
  }
  if (inp.forward > 0.5) sw.grip += 0.07 * weak * dt;
  if (inp.jump) sw.grip += 0.05 * weak * dt;
  sw.grip = Math.max(0, sw.grip - (0.22 / ease) * dt);
  if (sw.msgCd <= 0 && sw.t > 1.2 && sw.grip < 0.15) {
    toast(
      s,
      pick(s, [
        "Alternate A / D to claw at the ice edge.",
        "Every Finn has ice claws round their neck. You have a lanyard from the bar.",
        "Get flat, claw forward. A / D, A / D!",
      ]),
      "bad",
    );
    sw.msgCd = 7;
  }
  if (sw.grip >= 1) {
    sw.attempts++;
    const chance = clamp(0.75 - drunk * 0.35 + sw.attempts * 0.08, 0.15, 0.95);
    if (sw.attempts >= MAX_FAILS || rand(s) < chance) climbOut(s, sw, w);
    else {
      sw.grip = 0.25;
      ice.climbSeq++;
      ice.climbOk = false;
      const h = ice.holes.find((q) => q.id === sw.holeId);
      if (h) h.r = Math.min(h.r + 0.3, 6);
      toast(
        s,
        pick(s, ["You get an elbow out… the edge snaps off.", "Halfway out! The ice disagrees.", "You slide back in like a seal that skipped leg day."]),
        "bad",
      );
    }
    if (!ice.swim) return false;
  }

  if (sw.t > SWIM_LIMIT * ease) {
    ice.swim = null;
    ice.rescue = { applied: false };
    if (!s.blackout) s.blackout = { t: 0, applied: true };
    toast(s, "The world goes very quiet and very blue…", "bad");
    return true;
  }
  return true;
}

function climbOut(s: SimState, sw: SwimState, w: SimWorld): void {
  const ice = iceOf(s);
  const p = s.player;
  const st = s.stats;
  const h = ice.holes.find((q) => q.id === sw.holeId);
  const r = (h?.r ?? 1.5) + 1.3;
  const fx = -Math.sin(sw.yaw),
    fz = -Math.cos(sw.yaw);
  p.x = sw.x + fx * r;
  p.z = sw.z + fz * r;
  p.y = w.heightAt(p.x, p.z);
  delete p.fallWearingSkis;
  p.mode = "crashed";
  p.crashT = 2.5;
  p.vx = fx * 0.6;
  p.vz = fz * 0.6;
  p.vy = 0;
  ice.swim = null;
  ice.stress = 0;
  ice.grace = 4;
  ice.climbSeq++;
  ice.climbOk = true;
  ice.wet = 90;
  ice.wetMsgCd = 20;
  st.fun += 15;
  st.intox = clamp(st.intox - 12, 0, 100);
  const b = brawlState(s);
  b.dignity = clamp(b.dignity - 8, 0, 100);
  toast(
    s,
    pick(s, [
      "You flop out like a freshly landed whitefish. Find a sauna to dry off.",
      "Out! Your trousers are already freezing. Find a sauna to dry off.",
      "Freedom! You steam like a fresh karjalanpiirakka.",
    ]),
    "good",
  );
}

function wakeRescued(s: SimState, w: SimWorld): void {
  const ice = iceOf(s);
  const p = s.player;
  const st = s.stats;
  const f = w.features;
  skipTime(s, 90 + Math.floor(rand(s) * 60));
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  p.x = sp.x;
  p.z = sp.z;
  p.y = w.heightAt(p.x, p.z);
  p.mode = "walk";
  p.vx = p.vy = p.vz = 0;
  p.liftId = null;
  p.venueId = null;
  p.trick = null;
  s.interior = null;
  ice.swim = null;
  ice.stress = 0;
  ice.wet = 0;
  ice.skim = null;
  const bill = Math.min(st.money, 180);
  st.money -= bill;
  st.intox = clamp(st.intox - 30, 0, 100);
  st.fun += 10;
  const b = brawlState(s);
  b.dignity = clamp(b.dignity - 15, 0, 100);
  toast(s, "You wake up at your hotel in a foil blanket. An ice fisherman hauled you out with his pilkki rod.", "drunk");
  if (bill > 0) toast(s, `Health centre bill and "fishing-rod rescue fee": €${bill}.`, "bad");
}

function plunge(s: SimState, w: SimWorld, L: LakeInfo, x: number, z: number, r: number, heavy: boolean, line: string, existing?: IceHole | null): void {
  const ice = iceOf(s);
  const p = s.player;
  const st = s.stats;
  const h = existing ?? addHole(s, x, z, r, L.lake.level, heavy ? "vehicle" : "player");
  if (h.kind === "lead") h.kind = heavy ? "vehicle" : "player";
  const v = Math.hypot(p.vx, p.vz);
  const yaw = v > 0.3 ? Math.atan2(p.vx, p.vz) : p.yaw + Math.PI;
  ice.swim = {
    x: h.x + (x - h.x) * 0.3,
    z: h.z + (z - h.z) * 0.3,
    level: L.lake.level,
    t: 0,
    grip: 0,
    lastSide: 0,
    attempts: 0,
    yaw,
    holeId: h.id,
    msgCd: 2.5,
  };
  ice.stress = 0;
  ice.skim = null;
  ice.plungeSeq++;
  ice.plungeHeavy = heavy;
  ice.plunges++;
  s.record.crashes++;
  p.mode = "walk";
  p.trick = null;
  p.vx = p.vy = p.vz = 0;
  st.fun += 8;
  if (st.hasSkis && rand(s) < 0.5) {
    const board = onBoard(s);
    st.hasSkis = false;
    toast(s, `Your ${board ? "snowboard sinks" : "rental skis sink"} to the bottom.`, "bad");
  }
  toast(s, line, "bad");
}

function tickWet(s: SimState, dt: number): void {
  const p = s.player;
  if (s.ice && s.ice.wet > 0) {
    const ice = s.ice;
    if (p.mode === "inside") {
      ice.wet = Math.max(0, ice.wet - 12 * dt);
      if (ice.wet <= 0) toast(s, "Your clothes are finally dry.", "good");
    } else if (!ice.swim) {
      ice.wet = Math.max(0, ice.wet - dt);
      ice.wetMsgCd -= dt;
      if (ice.wetMsgCd <= 0) {
        toast(
          s,
          pick(s, [
            "Your jeans have frozen solid. You walk like a nutcracker soldier.",
            "Your hair is now icicles. Very metal.",
            "You squelch with every step. A sauna would dry you off.",
          ]),
          "bad",
        );
        ice.wetMsgCd = 30;
      }
    }
  }
}

function tickSkim(s: SimState, w: SimWorld, L: LakeInfo, x: number, z: number, hole: IceHole | null, S: IceSample, need: number, dt: number): boolean {
  const p = s.player;
  const st = s.stats;
  const ice = iceOf(s);
  if (ice.skim) {
    const sk = ice.skim;
    sk.t += dt;
    sk.dist += Math.hypot(x - sk.lastX, z - sk.lastZ);
    const sp = p.speed;
    if (p.mode !== "ski") ice.skim = null;
    else if (S.t >= need && !hole) {
      ice.skim = null;
      if (sk.dist > 3) {
        st.fun += 12 + Math.min(20, sk.dist);
        toast(s, `WATER SKIMMING! ${Math.round(sk.dist)} m across open water and you're still dry.`, "good");
      }
    } else {
      const k = Math.exp(-0.35 * dt);
      p.vx *= k;
      p.vz *= k;
      if (sk.dist - sk.lead > 2.2) {
        sk.lead = sk.dist;
        if (!hole) addHole(s, x, z, 1.4, L.lake.level, "lead");
      }
      sk.lastX = x;
      sk.lastZ = z;
      if (sp < SKIM_SPEED * 0.6) {
        plunge(s, w, L, x, z, 1.7, false, "Your skim runs out of speed. SPLASH.", holeAt(ice, x, z, 0));
      }
      return true;
    }
  }
  return false;
}

function tickStress(s: SimState, x: number, z: number, vehicle: boolean, S: IceSample, need: number, dt: number): void {
  const p = s.player;
  const ice = iceOf(s);
  if (ice.grace && ice.grace > 0) {
    ice.grace -= dt;
    ice.stress = 0;
  } else if (S.t < need) {
    const short = (need - S.t) / need;
    const fast = p.mode === "ski" ? 1 + p.speed * 0.5 : 1;
    ice.stress += (0.08 + 0.6 * short) * fast * dt;
    ice.crackCd -= dt;
    if (ice.crackCd <= 0) {
      ice.crackSeq++;
      ice.crackX = x;
      ice.crackZ = z;
      ice.crackHard = clamp(ice.stress, 0, 1);
      ice.crackCd = (0.18 + rand(s) * 0.4) / (0.6 + ice.stress);
      if (ice.warned === 0 && ice.stress > 0.12) warn(s, vehicle, S.why);
      else if (ice.warned === 1 && ice.stress > 0.6) warn(s, vehicle, S.why);
    }
  } else {
    ice.stress = Math.max(0, ice.stress - 0.45 * dt);
    if (ice.stress <= 0) ice.warned = 0;
  }
}

export function tickIce(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const f = w.features;
  if (!f.lakes?.length && !s.ice) return;
  const p = s.player;

  if (s.ice && s.ice.wet > 0) tickWet(s, dt);

  if (!f.lakes?.length || s.blackout) return;
  const ice = iceOf(s);
  if (ice.swim || ice.rescue) return;

  let x = p.x,
    z = p.z,
    load = 0,
    vehicle = false;
  let vkind: VehicleKind | null = null;
  const d = s.drive;
  if (p.mode === "drive") {
    const v = d && d.current >= 0 ? currentVehicle(s) : null;
    if (!v) {
      ice.stress = Math.max(0, ice.stress - dt);
      return;
    }
    x = v.x;
    z = v.z;
    vkind = v.kind;
    load = VEHICLE_LOAD[v.kind] ?? 5;
    vehicle = true;
  } else if (p.mode === "walk") load = p.speed > 4.5 ? 1.4 : 1;
  else if (p.mode === "ski") load = 0.85;
  else if (p.mode === "crashed") load = 0.6;
  else {
    ice.stress = 0;
    ice.lakeId = "";
    return;
  }
  const L = lakeAt(f, x, z);
  ice.lakeId = L ? L.lake.id : "";
  if (!L) {
    ice.stress = Math.max(0, ice.stress - dt);
    ice.skim = null;
    ice.spike = 0;
    ice.air = !p.grounded;
    return;
  }

  const air = !vehicle && !p.grounded;
  if (ice.air && !air) ice.spike = 0.5;
  ice.air = air;
  if (air) return;
  if (ice.spike > 0) {
    ice.spike -= dt;
    load += p.mode === "ski" ? 1.2 : 1.6;
  }

  if (!ice.metFisher && L.camp && Math.hypot(x - L.camp.x, z - L.camp.z) < 7) {
    ice.metFisher = true;
    toast(s, "The ice fisherman has not caught anything since 1987 and has never been happier.", "info");
  }

  const S = iceThick(s, L, x, z);
  const need = load * 10;
  ice.thick = S.t;
  ice.need = need;
  const hole = holeAt(ice, x, z, vehicle ? 0.8 : 0.35);

  if (ice.skim && tickSkim(s, w, L, x, z, hole, S, need, dt)) return;

  if (hole) {
    if (p.mode === "ski" && p.speed >= SKIM_SPEED) return startSkim(s, x, z);
    if (vehicle) return vehicleThrough(s, w, L, vkind!, hole);
    plunge(
      s,
      w,
      L,
      x,
      z,
      hole.r,
      false,
      hole.kind === "player" && !hole.theirs ? "You walk straight back into the hole you made earlier." : "Open water. Dark, round, obviously a hole.",
      hole,
    );
    return;
  }

  tickStress(s, x, z, vehicle, S, need, dt);

  if (ice.stress >= 1) {
    if (p.mode === "ski" && p.speed >= SKIM_SPEED) return startSkim(s, x, z);
    if (vehicle) return vehicleThrough(s, w, L, vkind!, null);
    plunge(
      s,
      w,
      L,
      x,
      z,
      1.5 + rand(s) * 0.5,
      false,
      pick(s, ["CRACK! Lapland swallows you whole.", "SPLOOSH. A free avanto. Nobody is impressed.", "The water is so cold it feels hot. That's bad."]),
    );
  }
}

function warn(s: SimState, vehicle: boolean, why: string): void {
  const ice = iceOf(s);
  const drunk = s.stats.intox > 55;
  if (ice.warned === 0) {
    if (drunk) toast(s, pick(s, ["The ice goes 'pew pew'. Probably a reindeer.", "The ice makes funny noises. You laugh."]), "drunk");
    else if (vehicle) toast(s, "The ice is making noises. Back off, slowly. Or floor it and pray.", "bad");
    else
      toast(
        s,
        `The ice is making noises. Go back.${why === "inlet" || why === "outlet" ? " (It never gets thick by a stream.)" : why === "reeds" ? " (Reeds keep it thin.)" : ""}`,
        "bad",
      );
  } else if (!drunk) toast(s, vehicle ? "Cracks around the wheels. The car is suddenly very quiet." : "CRACK. Go back the way you came. Gently.", "bad");
  ice.warned++;
}

function startSkim(s: SimState, x: number, z: number): void {
  const ice = iceOf(s);
  ice.stress = 0;
  ice.skim = { t: 0, dist: 0, lastX: x, lastZ: z, lead: -99 };
  ice.crackSeq++;
  ice.crackX = x;
  ice.crackZ = z;
  ice.crackHard = 1;
  toast(s, "The ice breaks, but you're too fast to sink. KEEP GOING!", "drunk");
}

function vehicleThrough(s: SimState, w: SimWorld, L: LakeInfo, kind: VehicleKind, hole: IceHole | null): void {
  const d = driveOf(s);
  const p = s.player;
  const v = currentVehicle(s);
  if (!v) return;
  const ice = iceOf(s);
  const r = HOLE_R[kind] ?? 3;
  const h = hole ?? addHole(s, v.x, v.z, r, L.lake.level, "vehicle");
  if (h.r < r) h.r = r;
  ice.wrecks.push({ kind: v.kind, color: v.color, x: v.x, z: v.z, yaw: v.yaw, level: L.lake.level, t0: s.time });
  if (ice.wrecks.length > 6) ice.wrecks.shift();
  d.vehicles = d.vehicles.filter((q) => q !== v);
  d.current = -1;
  p.vx = v.vx;
  p.vz = v.vz;
  p.x = v.x;
  p.z = v.z;
  const small = kind === "kicksled" || kind === "snowmobile";
  plunge(
    s,
    w,
    L,
    v.x,
    v.z,
    h.r,
    true,
    small
      ? `The ${v.name || kind} breaks through and drags you in with it.`
      : pick(s, [
          `The ${v.name || "car"} noses into ${L.lake.name}. You swim out of the window like a stunt double.`,
          `The ${v.name || "car"} is now a submarine. Insurance does not cover "drove onto ${L.lake.name}".`,
        ]),
    h,
  );
  if (!small) s.stats.fun += 10;
}
