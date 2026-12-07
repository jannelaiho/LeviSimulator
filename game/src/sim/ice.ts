/**
 * Frozen lakes: cracking ice, falling through, swimming in an avanto you didn't pay for, climbing out,
 * soaking wet clothes, hypothermia rescue, cars going under, and water skimming on skis.
 * Plain TS over SimState; no three.js. The renderer (src/player/ice.ts) draws holes / cracks / wrecks
 * from `s.ice` and plays the sounds when `crackSeq` / `plungeSeq` change.
 *
 * Load model: every surface you put on the ice "needs" `load * 10` cm of ice. Where the ice is thinner
 * than that, stress builds (faster the bigger the shortfall); on thick enough ice it relaxes. Stress 1 = you're in.
 */
import { BLACKOUT_FADE } from "./stats";
import { brawlState } from "./brawl";
import { currentVehicle, driveOf } from "./vehicle";
import { clamp, pick, rand, toast, skipTime } from "./state"; // (clock) skipTime
import { lakeAt, thicknessAt, type IceSample, type LakeInfo } from "./iceField";
import type { VehicleKind } from "./driveTypes";
import type { SimInput, SimState, SimWorld } from "./types";

export interface IceHole {
  id: number;
  x: number;
  z: number;
  r: number;
  /** game minute it was opened (refreezes after a while) */
  t0: number;
  level: number;
  kind: "player" | "vehicle" | "lead";
}

/** A vehicle that went through (sinks, then its roof stays frozen in as a monument). */
export interface IceWreck {
  kind: VehicleKind;
  color: string;
  x: number;
  z: number;
  yaw: number;
  level: number;
  /** game minute it broke through */
  t0: number;
}

export interface SwimState {
  x: number;
  z: number;
  level: number;
  /** seconds in the water */
  t: number;
  /** climb-out progress 0..1 (alternate A/D, or hold W) */
  grip: number;
  lastSide: number;
  attempts: number;
  /** facing / climbing-out direction */
  yaw: number;
  holeId: number;
  msgCd: number;
}

export interface IceState {
  /** 0..1, 1 = through */
  stress: number;
  /** increments on every crack (renderer: sound + decal at crackX/Z, crackHard 0..1) */
  crackSeq: number;
  crackX: number;
  crackZ: number;
  crackHard: number;
  crackCd: number;
  warned: number;
  /** increments on every plunge (renderer: splash), plungeHeavy = a vehicle */
  plungeSeq: number;
  plungeHeavy: boolean;
  /** increments on every failed climb (small splash) and successful one */
  climbSeq: number;
  climbOk: boolean;
  swim: SwimState | null;
  /** game minutes of soaking-wet clothes left (cosmetic) */
  wet: number;
  wetMsgCd: number;
  skim: { t: number; dist: number; lastX: number; lastZ: number; lead: number } | null;
  holes: IceHole[];
  wrecks: IceWreck[];
  nextId: number;
  /** hypothermia rescue (fade handled through SimState.blackout) */
  rescue: { applied: boolean } | null;
  /** seconds after climbing out during which the ice doesn't crack (optional: old saves) */
  grace?: number;
  /** in the air last tick (landing = load spike) */
  air: boolean;
  spike: number;
  metFisher: boolean;
  plunges: number;
  /** lake id we are on (render hint / toasts), "" = none */
  lakeId: string;
  /** current thickness (cm) and need (cm) under the player (render / debug) */
  thick: number;
  need: number;
}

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

/** Surface load (ice needed = load * 10 cm). */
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
/** Minimum ski speed (m/s) to skim over open water instead of going in. */
export const SKIM_SPEED = 8;
/** Climbing out when the climb fails this many times in a row stops being fun: the next one works. */
const MAX_FAILS = 4;
/** Seconds in the water before the lights go out (rescue + wake-up). */
export const SWIM_LIMIT = 28;

const SAMPLE: IceSample = { t: 0, why: "solid" };

function holeAt(ice: IceState, x: number, z: number, pad: number): IceHole | null {
  for (const h of ice.holes) if (Math.hypot(x - h.x, z - h.z) < h.r - pad) return h;
  return null;
}

/** Thickness under x,z, counting holes (open water = 0, refreezing hole = thin). */
function iceThick(s: SimState, L: LakeInfo, x: number, z: number): IceSample {
  thicknessAt(L, x, z, SAMPLE);
  const ice = iceOf(s);
  for (const h of ice.holes) {
    const d = Math.hypot(x - h.x, z - h.z);
    if (d > h.r + 3) continue;
    const age = s.time - h.t0; // game minutes
    const fresh = age < 120 ? 0 : Math.min(8, (age - 120) / 20); // new ice forming
    const edge = d < h.r ? fresh : fresh + (SAMPLE.t - fresh) * Math.min(1, 0.3 + (d - h.r) / 2); // broken edges are weak
    if (edge < SAMPLE.t) {
      SAMPLE.t = edge;
      SAMPLE.why = "patch";
    }
  }
  return SAMPLE;
}

function addHole(s: SimState, x: number, z: number, r: number, level: number, kind: IceHole["kind"]): IceHole {
  const ice = iceOf(s);
  const h: IceHole = { id: ice.nextId++, x, z, r, t0: s.time, level, kind };
  ice.holes.push(h);
  if (ice.holes.length > 40) ice.holes.splice(0, ice.holes.length - 40);
  return h;
}

/**
 * Before the movement step. Returns true while the player is in the water (the caller then skips
 * the normal movement step for this tick).
 */
export function stepIce(s: SimState, inp: SimInput, w: SimWorld, dt: number): boolean {
  const ice = s.ice;
  if (!ice) return false;
  const p = s.player;
  // refreeze old holes
  if (ice.holes.length && ice.holes[0] && s.time - ice.holes[0].t0 > (ice.holes[0].kind === "lead" ? 180 : 600)) ice.holes.shift();

  // hypothermia rescue: teleport once the screen is black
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
  // pulled out some other way (drunk blackout, putka, teleport)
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
  sw.t += dt;
  sw.msgCd -= dt;
  p.mode = "walk";
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  p.grounded = true;
  p.trick = null;
  p.tuck = p.plough = false;
  // flail around in the hole
  const wob = Math.sin(sw.t * 2.3) * 0.25;
  p.x = sw.x + Math.sin(sw.yaw) * -0.2 + Math.cos(sw.t * 1.7) * 0.15;
  p.z = sw.z + Math.cos(sw.yaw) * -0.2 + Math.sin(sw.t * 1.3) * 0.15;
  p.yaw = sw.yaw + wob * 0.3;
  p.y = sw.level - 1.32 + Math.sin(sw.t * 3.1) * 0.07 + Math.min(0.35, sw.grip * 0.4);
  p.walkPhase += dt * 6; // legs kicking

  // the cold shock sobers you up a bit
  st.intox = clamp(st.intox - 0.5 * dt, 0, 100);

  // climbing out: alternate A / D (claw left, claw right) or just hold W and hope
  const side = inp.right > 0.5 ? 1 : inp.right < -0.5 ? -1 : 0;
  const drunk = st.intox / 100;
  const weak = sw.t > SWIM_LIMIT * 0.6 ? 0.75 : 1; // arms going numb
  if (side !== 0 && side !== sw.lastSide) {
    if (rand(s) > drunk * 0.45) sw.grip += 0.11 * weak; // drunk: some claws grab nothing
    sw.lastSide = side;
  }
  if (inp.forward > 0.5) sw.grip += 0.07 * weak * dt;
  if (inp.jump) sw.grip += 0.05 * weak * dt;
  sw.grip = Math.max(0, sw.grip - 0.22 * dt);
  if (sw.msgCd <= 0 && sw.t > 1.2 && sw.grip < 0.15) {
    toast(
      s,
      pick(s, [
        "Alternate A / D to claw at the ice edge. (Hold W if you believe in miracles.)",
        "Ice claws! Should have bought ice claws. Every Finn has a pair round their neck. You have a lanyard from the bar.",
        "Kick your legs, get flat, claw forward. A / D, A / D!",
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
      if (h) h.r = Math.min(h.r + 0.3, 6); // the edge breaks off
      toast(
        s,
        pick(s, [
          "You get an elbow out… the edge snaps off. Back in. Splash.",
          "Halfway out! The ice disagrees. Splash.",
          "You slide back in like a seal that skipped leg day.",
        ]),
        "bad",
      );
    }
    if (!ice.swim) return false;
  }

  if (sw.t > SWIM_LIMIT) {
    // hypothermia: lights out, wake up somewhere warm with a bill
    ice.swim = null;
    ice.rescue = { applied: false };
    if (!s.blackout) s.blackout = { t: 0, applied: true }; // reuse the blackout fade; we do the teleport ourselves
    toast(s, "Your arms stop answering. The world goes very quiet and very blue…", "bad");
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
  p.mode = "crashed"; // lying flat on the ice, gasping (lying flat spreads your weight: accidentally correct)
  p.crashT = 2.5;
  p.vx = fx * 0.6;
  p.vz = fz * 0.6;
  p.vy = 0;
  ice.swim = null;
  ice.stress = 0;
  ice.grace = 4; // a moment to roll away before the ice gets a vote again
  ice.climbSeq++;
  ice.climbOk = true;
  ice.wet = 90; // game minutes of dripping / steaming (cosmetic + toasts)
  ice.wetMsgCd = 20;
  st.fun += 15;
  st.intox = clamp(st.intox - 12, 0, 100); // cold shock: the most expensive sobering-up in Lapland
  const b = brawlState(s);
  b.dignity = clamp(b.dignity - 8, 0, 100);
  toast(
    s,
    pick(s, [
      "You flop out onto the ice like a freshly landed whitefish. Roll away from the hole. Then find a sauna to dry off.",
      "Out! You are alive, steaming and wetter than you have ever been. Your trousers are already freezing into a sculpture.",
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
  skipTime(s, 90 + Math.floor(rand(s) * 60)); // (clock) no-op online (rand still drawn: same sequence)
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
  toast(
    s,
    "You wake up at your hotel wrapped in a foil blanket like a burrito. An ice fisherman hauled you out with his pilkki rod and the terveyskeskus (health centre) thawed you.",
    "drunk",
  );
  if (bill > 0) toast(s, `Health centre bill, foil blanket and "fishing-rod rescue fee": €${bill}.`, "bad");
}

/** Put the player in the water at x,z (hole radius r). */
function plunge(s: SimState, w: SimWorld, L: LakeInfo, x: number, z: number, r: number, heavy: boolean, line: string, existing?: IceHole | null): void {
  const ice = iceOf(s);
  const p = s.player;
  const st = s.stats;
  const h = existing ?? addHole(s, x, z, r, L.lake.level, heavy ? "vehicle" : "player");
  // face back the way we came (that ice held us)
  const v = Math.hypot(p.vx, p.vz);
  const yaw = v > 0.3 ? Math.atan2(p.vx, p.vz) : p.yaw + Math.PI; // forward = (-sin, -cos): yaw pointing backwards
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
    st.hasSkis = false;
    toast(s, "Your rental skis sink gracefully to the bottom. The rental shop will be thrilled.", "bad");
  }
  toast(s, line, "bad");
}

/** After the movement step: load on the ice, cracks, breaking through, skimming, wet clothes. */
export function tickIce(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const f = w.features;
  if (!f.lakes?.length && !s.ice) return;
  const p = s.player;
  const st = s.stats;

  // soaked clothes: steam, drips and nagging until dried indoors (cosmetic, no stat drain)
  if (s.ice && s.ice.wet > 0) {
    const ice = s.ice;
    if (p.mode === "inside") {
      ice.wet = Math.max(0, ice.wet - 12 * dt);
      if (ice.wet <= 0) toast(s, "Your clothes are finally dry. They smell faintly of lake.", "good");
    } else if (!ice.swim) {
      ice.wet = Math.max(0, ice.wet - dt);
      ice.wetMsgCd -= dt;
      if (ice.wetMsgCd <= 0) {
        toast(
          s,
          pick(s, [
            "Your jeans have frozen solid. You walk like a nutcracker soldier.",
            "Your hair is now icicles. Very metal.",
            "You squelch with every step. A passing reindeer looks at you with pity. A sauna would dry you off.",
          ]),
          "bad",
        );
        ice.wetMsgCd = 30;
      }
    }
  }

  if (!f.lakes?.length || s.blackout) return;
  const ice = iceOf(s);
  if (ice.swim || ice.rescue) return;

  // what is on the ice and how heavy it is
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

  // landing from a jump: a load spike
  const air = !vehicle && !p.grounded;
  if (ice.air && !air) ice.spike = 0.5;
  ice.air = air;
  if (air) return; // nothing on the ice right now
  if (ice.spike > 0) {
    ice.spike -= dt;
    load += p.mode === "ski" ? 1.2 : 1.6;
  }

  // the fisherman
  if (!ice.metFisher && L.camp && Math.hypot(x - L.camp.x, z - L.camp.z) < 7) {
    ice.metFisher = true;
    toast(
      s,
      "An ice fisherman on an upturned bucket. He has not caught anything since 1987 and has never been happier. He nods once. That's a long conversation up here.",
      "info",
    );
  }

  const S = iceThick(s, L, x, z);
  const need = load * 10;
  ice.thick = S.t;
  ice.need = need;
  const hole = holeAt(ice, x, z, vehicle ? 0.8 : 0.35);

  // ---- skimming on skis over open water / breaking ice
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
        toast(s, `WATER SKIMMING! ${Math.round(sk.dist)} m across open water and you're still dry. Somewhere, a terrace full of people goes wild.`, "good");
      }
    } else {
      // water drag, a lead of open water behind you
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
        plunge(s, w, L, x, z, 1.7, false, "Your skim runs out of speed. Physics catches up. SPLASH. Welcome to the avanto.", holeAt(ice, x, z, 0));
      }
      return;
    }
  }

  // ---- falling into an open hole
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
      hole.kind === "player"
        ? "You walk straight back into the hole you made earlier. A classic. The lake thanks you for your loyalty."
        : "You step into open water. It was right there. Dark, round, obviously a hole.",
      hole,
    );
    return;
  }

  // ---- stress
  if (ice.grace && ice.grace > 0) {
    ice.grace -= dt;
    ice.stress = 0;
  } else if (S.t < need) {
    const short = (need - S.t) / need;
    // fast skis hammer thin ice (and then hopefully outrun it: water skimming)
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
      pick(s, [
        "CRACK! The ice gives way and Lapland swallows you whole. −22 °C air, +1 °C water. Your body chooses violence.",
        "SPLOOSH. You are now doing an avanto. Nobody charged you for it. Nobody is impressed either.",
        "The ice says its one word, and you're in. The water is so cold it feels hot. That's bad.",
      ]),
    );
  }
}

function warn(s: SimState, vehicle: boolean, why: string): void {
  const ice = iceOf(s);
  const drunk = s.stats.intox > 55;
  if (ice.warned === 0) {
    if (drunk) toast(s, pick(s, ["Something under you is going 'pew pew'. Probably a reindeer.", "Funny noises. You laugh at them."]), "drunk");
    else if (vehicle)
      toast(
        s,
        "The ice under the car is making noises. Lapland ice speaks only one word, and it's not 'welcome'. Back off, slowly. Or floor it and pray.",
        "bad",
      );
    else
      toast(
        s,
        `The ice is making noises. Lapland ice speaks only one word, and it's not 'welcome'.${why === "inlet" || why === "outlet" ? " (Moving water under here: the ice never gets thick by a stream.)" : why === "reeds" ? " (Reeds near the shore keep the ice thin.)" : ""}`,
        "bad",
      );
  } else if (!drunk)
    toast(
      s,
      vehicle
        ? "Spider-web cracks around the wheels. The car is suddenly very, very quiet."
        : "CRACK. Cracks race out from your boots. Go back the way you came. Gently.",
      "bad",
    );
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
  toast(s, "The ice breaks under your skis but you're going too fast to sink. KEEP GOING!", "drunk");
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
  // the vehicle is gone (the drive renderer drops its model)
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
      ? `The ${v.name || kind} breaks through and drags you in with it. Ice roads are for people who check the ice first.`
      : pick(s, [
          `The ${v.name || "car"} breaks through with a long, sad CRUNCH and noses into ${L.lake.name}. You swim out of the window like a stunt double.`,
          `GLUG. The ${v.name || "car"} is now a submarine. Insurance does not cover "drove onto ${L.lake.name}".`,
        ]),
    h,
  );
  if (!small) s.stats.fun += 10;
}
