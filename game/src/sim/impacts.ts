/**
 * Consequences of crashing into people and things (slapstick: nobody dies). Plain TS over SimState.
 * The render side (src/drive/impacts.ts) detects the hits and calls these, the same way the vehicle
 * renderer calls registerImpact().
 *
 * Heat: in a vehicle it goes to the drive heat (makes the poliisi pull you over sooner); on foot / skis
 * it goes to the brawl heat (the poliisi van comes for you at POLICE_HEAT).
 */
import { applyBrawlCommand, brawlState } from "./brawl";
import { crash } from "./physics";
import { clamp, pick, toast } from "./state";
import { driveOf, exitVehicle } from "./vehicle";
import type { VehicleState } from "./driveTypes";
import type { SimState, SimWorld } from "./types";

export type HitWhat = "person" | "kid" | "deer" | "patrol" | "player";

export type CollisionMode = "ski" | "vehicle" | "ride";

export function seriousCollision(mode: CollisionMode, speed: number): boolean {
  if (!Number.isFinite(speed) || speed <= 0) return false;
  if (mode === "ski") return speed >= 7;
  if (mode === "ride") return speed >= 7;
  return speed >= 5;
}

const RUN_OVER = [
  "Human bowling: STRIKE! Somebody is already dialling 112.",
  "You hit a pedestrian. They bounce surprisingly well. Witnesses are filming.",
  'Vakuutus! (Insurance!) …does not cover "I was looking at the northern lights".',
  "A tourist goes for an unscheduled flight. The poliisi will want a word.",
  "That person is fine. Angry, cold and fine. The poliisi are less fine about it.",
  "Pedestrian launched. Style points: 9.5. Legal points: minus a lot.",
];
const RUN_OVER_KID = [
  "You bowled over a kid. They think it was AMAZING. Their parents do not.",
  "A small child goes flying into a snowbank, laughing. A mother does not laugh.",
];
const RUN_OVER_DEER = [
  "Poro-kolari! You hit a reindeer. It gets up, looks offended and trots off. Your bonnet does not.",
  "Reindeer vs. car: reindeer wins on points. The herder will send you an invoice.",
  "That reindeer weighs as much as a fridge and is twice as stubborn.",
];
const RUN_OVER_PLAYER = ["You ran over another tourist. Online. In front of everyone.", "Another player goes flying. The group chat will hear about this."];
const SKI_INTO_PERSON = [
  "You skied straight into somebody. Yard sale for two!",
  "STRIKE! You took out a fellow skier. Skis, poles and apologies everywhere.",
  "Two skiers, one line, zero brakes. YARD SALE!",
  '"Anteeksi!" (Sorry!) You and a stranger are now one tangled pile of Gore-Tex.',
];
const SKI_INTO_DEER = ["You skied into a reindeer. It did not move. You did. A lot.", "Reindeer: 1, You: 0. It looks at you like you owe it money."];
const SKI_INTO_PROP: Record<string, string> = {
  snowman: "You skied through a snowman. Somewhere a child is crying. The snowman is everywhere.",
  bin: "You took out a bin at full speed. Litter and dignity everywhere.",
  bench: "You skied into a bench. The bench was not impressed.",
  sign: "You hugged a signpost at speed. The sign now points at the sky.",
  rack: "You skied into a ski rack. Now there are a LOT of skis on the ground.",
  fence: "Through the fence. It hurt exactly as much as it looked.",
  lamp: "You hit a lamp post. Classic.",
  sledge: "You flattened a kid's sledge. It was a nice sledge.",
  heater: "You skied into an engine-heater post. Somebody's car won't start tomorrow.",
  tree: "You hugged a pine tree at speed. The pine dumps its snow on you as a thank-you.",
  tower: "You skied into a lift tower. The people on the chairlift above APPLAUD.",
};
const PROP_TOASTS = [
  "Municipal property: demolished. Fun: extremely high.",
  "That was street furniture. Now it's street furniture on the ground.",
  "The town's maintenance crew just got overtime.",
];
const FLATTENED = [
  "You get run over. You fly. You land. Lapland is very soft and very cold.",
  "Hit by a car! You roll over the bonnet into a snowbank. The judges give it a 6.",
  "You're on the bonnet, then you're not. Mostly bruised pride.",
];

export function runOver(s: SimState, what: HitWhat, kmh: number): void {
  const d = driveOf(s);
  const b = brawlState(s);
  const st = s.stats;
  const heat = what === "deer" ? 6 : what === "player" ? 10 : what === "patrol" ? 35 : 22;
  d.heat = clamp(d.heat + heat * (kmh > 30 ? 1.3 : 1), 0, 100);
  if (d.heat > 55) d.policeCd = Math.min(d.policeCd, 2);
  st.fun += what === "deer" ? 3 : 5;
  b.dignity = clamp(b.dignity - 2, 0, 100);
  if (d.msgCd <= 0 || what === "deer") {
    d.msgCd = 5;
    const lines = what === "deer" ? RUN_OVER_DEER : what === "kid" ? RUN_OVER_KID : what === "player" ? RUN_OVER_PLAYER : RUN_OVER;
    toast(s, pick(s, lines), "bad");
  }
}

export function smashProp(s: SimState, kind: string, kmh: number): void {
  const d = driveOf(s);
  s.stats.fun += kind === "snowman" ? 2 : 1;
  d.heat = clamp(d.heat + (kind === "lamp" ? 4 : 1.5), 0, 100);
  if (kmh > 25 && d.msgCd <= 0) {
    d.msgCd = 8;
    toast(
      s,
      kind === "snowman"
        ? "You drove through a snowman. Its carrot nose is on your windscreen."
        : kind === "lamp"
          ? "You knocked over a lamp post. That street is a little darker now."
          : pick(s, PROP_TOASTS),
      "info",
    );
  }
}

/**
 * Speed (m/s) at which running into a person takes you down too: about 50 km/h sober, 36 km/h very drunk.
 * Below it the person you hit still goes flying, but you only stagger.
 */
export function selfFallSpeed(drunk: number): number {
  return 14 - 4 * clamp(Number.isFinite(drunk) ? drunk : 0, 0, 1);
}

export function selfFalls(speed: number, drunk: number): boolean {
  return Number.isFinite(speed) && speed >= selfFallSpeed(drunk);
}

/** A bump you stay up through: a wobble on skis, a stumbling step on foot. (ux, uz) is the way you are pushed. */
export function staggerFromBump(s: SimState, ux: number, uz: number, speed: number): void {
  const p = s.player;
  if (p.mode === "ski") p.wobble = Math.max(p.wobble ?? 0, clamp(0.45 + speed * 0.035, 0.45, 0.95));
  else if (p.mode === "walk") {
    p.trip = { t: 0, dur: 0.42, ang: Math.atan2(ux || p.vx, uz || p.vz) };
    p.wobble = Math.max(p.wobble ?? 0, 0.55);
  }
}

/** Returns whether the player went down. */
export function skiCrash(s: SimState, into: string, vx: number, vz: number, person: boolean): boolean {
  const p = s.player;
  const b = brawlState(s);
  if (p.mode !== "ski" && p.mode !== "walk") return false;
  const line = person ? (into === "deer" ? pick(s, SKI_INTO_DEER) : pick(s, SKI_INTO_PERSON)) : (SKI_INTO_PROP[into] ?? "YARD SALE!");
  let fell = true;
  if (p.mode === "ski") {
    // a person gives way, unlike a tree or a reindeer standing its ground
    fell = !person || into === "deer" || selfFalls(Math.hypot(p.vx, p.vz), s.stats.intox / 100);
    if (fell) crash(s, line);
    else staggerFromBump(s, vx, vz, Math.hypot(p.vx, p.vz));
  } else {
    const down = walkCollisionDownTime(Math.max(Math.hypot(p.vx, p.vz), Math.hypot(vx, vz)));
    b.downT = b.downTotal = down;
    if (down > 0) {
      b.downBack = true;
      b.downHands = false;
    } else {
      staggerFromBump(s, vx, vz, 0);
      fell = false;
    }
    void line;
  }
  p.vx = vx;
  p.vz = vz;
  p.vy = 0;
  b.dignity = clamp(b.dignity - (person ? 6 : 4), 0, 100);
  s.stats.fun += person ? 4 : 2;
  if (person && into !== "deer") {
    b.heat = clamp(b.heat + (into === "patrol" ? 12 : 3), 0, 100);
    b.calm = 0;
  }
  return fell;
}

/** On foot a sprint (7.8 m/s) into a person only staggers you; a fall needs a real impact, such as a downhill run or ice. */
const WALK_FALL_SPEED = 9.5;

export function walkCollisionDownTime(speed: number): number {
  const impact = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  if (impact < WALK_FALL_SPEED) return 0;
  return 1.1 + clamp((impact - WALK_FALL_SPEED) * 0.55, 0, 1.1);
}

export function rideInto(s: SimState, what: HitWhat, k: number): void {
  const b = brawlState(s);
  b.dignity = clamp(b.dignity - 4 * k, 0, 100);
  s.stats.fun += 3 * k;
  if (what === "deer") return;
  b.heat = clamp(b.heat + (what === "patrol" ? 12 : 3) * k, 0, 100);
  b.calm = 0;
}

export function flattened(s: SimState, w: SimWorld, vx: number, vz: number, text?: string): void {
  const p = s.player;
  const b = brawlState(s);
  if (p.mode === "inside" || p.mode === "lift" || p.mode === "drive" || b.putka || s.blackout) return;
  const sp = Math.hypot(vx, vz) || 1;
  const line = text ?? pick(s, FLATTENED);
  if (p.mode === "ski" || p.mode === "crashed") {
    if (p.mode === "ski") crash(s, line);
    p.crashT = Math.max(p.crashT, 4.5);
    b.dignity = clamp(b.dignity - 12, 0, 100);
  } else {
    if (b.downT > 0) return;
    applyBrawlCommand(s, { a: "getHit", strength: 3, dx: vx / sp, dz: vz / sp, by: "car", text: line }, w);
    b.downT = b.downTotal = Math.max(b.downT, 3.5);
  }
  p.vx = vx;
  p.vz = vz;
  s.stats.fun += 3;
}

export type DeerOutcome = "nudge" | "down" | "bonnet" | "thrown" | "kick";
const DEER_LINES: Record<DeerOutcome, string[]> = {
  nudge: [
    "Poro! You nudge a reindeer with the bumper. It glares at you and stomps off.",
    "Poro! A gentle bump. The reindeer is unhurt and deeply unimpressed.",
  ],
  down: [
    "Poro! It goes down, gets back up and trots off, offended. Better check the front of the car.",
    "Poro! You knock a reindeer off its feet. It's fine, just furious. The bumper is less fine.",
  ],
  bonnet: [
    "Poro! Over the bonnet and into the windscreen. The reindeer limps off, furious. Your insurer will be too.",
    "Poro! 120 kg of reindeer on the bonnet at speed. It gets up and leaves. The car stays dented.",
  ],
  thrown: [
    "Poro! The sled stops dead, you don't. Over the handlebars into the snow.",
    "Poro! Snowmobile meets reindeer. You keep going without the snowmobile.",
  ],
  kick: ["Poro! You kick-sled into a reindeer. It barely notices. You notice a lot."],
};

/**
 * The player's vehicle struck a reindeer at `kmh`: heat (a reindeer collision must be reported to the
 * poliisi in Lapland), fun, and exactly one toast. Sets the drive message cooldown so no other crash line
 * follows it.
 */
export function hitDeer(s: SimState, kmh: number, outcome: DeerOutcome): void {
  const d = driveOf(s);
  d.heat = clamp(d.heat + 6 * (kmh > 30 ? 1.3 : 1), 0, 100);
  s.stats.fun += outcome === "nudge" ? 1 : 3;
  if (kmh > 20) s.record.crashes++;
  if (d.msgCd > 0 && outcome === "nudge") return;
  d.msgCd = 6;
  toast(s, pick(s, DEER_LINES[outcome]), outcome === "nudge" ? "info" : "bad");
}

export function deerThrowRider(s: SimState, w: SimWorld, v: VehicleState, vx: number, vz: number, svx: number, svz: number): void {
  const p = s.player;
  if (p.mode !== "drive") return;
  exitVehicle(s, v, w);
  v.vx = svx;
  v.vz = svz;
  v.speed = svx * -Math.sin(v.yaw) + svz * -Math.cos(v.yaw);
  v.rolling = true;
  const l = Math.hypot(vx, vz) || 1;
  p.x = v.x + (vx / l) * 1.2;
  p.z = v.z + (vz / l) * 1.2;
  p.vx = vx;
  p.vz = vz;
  p.vy = Math.min(3, 1 + l * 0.12);
  p.speed = l;
  crash(s);
  p.crashT = Math.max(p.crashT, 4 + Math.min(2, l * 0.1));
}
