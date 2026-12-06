/**
 * (snowball) Wire format of snowballs and the Lumisota snowball fight. Pure TS (no DOM / three.js): the Worker
 * imports the validators (worker/room.ts) on top of the generic quest relay check (validQuest).
 *
 * Both ride on the existing quest relay ["q", op, qid, data] -> ["Q", id, nick, op, qid, data] (echoed to the
 * sender too), so no new message tag and PROTO stays 1. Old clients ignore unknown quest ids; old servers relay
 * these like any quest message (just without the extra checks below).
 *
 * qid "snowball" (SNOW_QID):
 *   prog [kind, xCm, yCm, zCm, vxCm, vyCm, vzCm, tMod]   I threw a snowball: launch point, velocity (cm/s) and the
 *                                                        launch time on the shared server clock (ms mod CLOCK_MOD).
 *                                                        kind 1 = hand-sized, 2 = big packed one. Every client flies
 *                                                        the same arc from that instant (fixed-step integrator).
 *   mark [3, thrower, tMod, head, xCm, yCm, zCm, extra]   I (the sender) was hit by that ball (victim decides): thrower =
 *                                                        player id (0 = an NPC), tMod = the ball's launch time, head 0/1,
 *                                                        hit point; extra = (NPC fighter slot + 1, 0 = a player) +
 *                                                        16 * flight time in 50 ms steps (hit time = launch + that).
 *   pass [4, xCm, zCm, ds]                                I'm scooping snow (others play the crouch for ds tenths of s).
 *
 * qid "lumisota" (FIGHT_QID), key = the match's start time (tMod):
 *   open  [spot, key, seed, rounds, roundS]               host: a match at spot starts at `key` (gather before that)
 *   join  [key, team, tMod]                               I play for team 0 (red) / 1 (blue) from tMod
 *   leave [key, tMod]                                     I left the match at tMod
 *   mark  [key, ev, a, b, tMod]                           ev 1: my ball hit NPC fighter slot a (b = head) at tMod;
 *                                                        ev 2: I grabbed team a's flag; ev 3: I brought it home;
 *                                                        ev 4: I dropped it (left the arena)
 */

export const SNOW_QID = "snowball";
export const FIGHT_QID = "lumisota";
/** launch / event times travel as server ms modulo this (the quest relay clamps ints to ±1e7) */
export const CLOCK_MOD = 10_000_000;
/** launch point within this of the sender's last state (cm) */
export const SNOW_RANGE_CM = 600;
/** speed cap (cm/s) on any axis */
export const SNOW_SPEED_CM = 3000;
export const FIGHT_SPOTS = 8;
export const FIGHT_MAX_ROUNDS = 5;

/** (snowball) unwrap a time sent modulo CLOCK_MOD to the instant nearest `now` (ms). */
export function unwrapT(tMod: number, now: number): number {
  const base = now - (((now % CLOCK_MOD) + CLOCK_MOD) % CLOCK_MOD);
  let t = base + tMod;
  if (t > now + CLOCK_MOD / 2) t -= CLOCK_MOD;
  else if (t < now - CLOCK_MOD / 2) t += CLOCK_MOD;
  return t;
}
export const modT = (t: number): number => ((Math.round(t) % CLOCK_MOD) + CLOCK_MOD) % CLOCK_MOD;

type Data = (number | string)[];
/** [x cm, y cm, z cm, yaw, mode, …, interior] (protocol.ts WireState): only what the checks read */
type St = readonly unknown[] | null;

const n = (d: Data, i: number, lo: number, hi: number) =>
  typeof d[i] === "number" && Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;
const near = (d: Data, ix: number, iz: number, s: St) =>
  !!s &&
  typeof s[0] === "number" &&
  typeof s[2] === "number" &&
  Math.hypot((d[ix] as number) - (s[0] as number), (d[iz] as number) - (s[2] as number)) <= SNOW_RANGE_CM;
/** outdoors, on foot or on skis (mode 0 walk, 1 ski) */
const outOnFoot = (s: St) => !!s && !s[11] && (s[4] === 0 || s[4] === 1);

/** (snowball) Server-side check of a "snowball" quest message (on top of validQuest). */
export function validSnowball(op: string, d: Data, s: St): boolean {
  if (!n(d, 0, 1, 4)) return false;
  const k = d[0] as number;
  if (op === "prog") {
    if ((k !== 1 && k !== 2) || d.length !== 8 || !outOnFoot(s)) return false;
    for (let i = 1; i < 4; i++) if (!n(d, i, -1e7, 1e7)) return false;
    for (let i = 4; i < 7; i++) if (!n(d, i, -SNOW_SPEED_CM, SNOW_SPEED_CM)) return false;
    return n(d, 7, 0, CLOCK_MOD - 1) && near(d, 1, 3, s);
  }
  if (op === "mark") {
    if (k !== 3 || d.length !== 8 || !s || s[11]) return false;
    return (
      n(d, 1, 0, 1e7) &&
      n(d, 2, 0, CLOCK_MOD - 1) &&
      n(d, 3, 0, 1) &&
      n(d, 4, -1e7, 1e7) &&
      n(d, 5, -1e7, 1e7) &&
      n(d, 6, -1e7, 1e7) &&
      n(d, 7, 0, 4095) &&
      near(d, 4, 6, s)
    );
  }
  if (op === "pass") return k === 4 && d.length === 4 && outOnFoot(s) && n(d, 1, -1e7, 1e7) && n(d, 2, -1e7, 1e7) && n(d, 3, 1, 40) && near(d, 1, 2, s);
  return false;
}

/** (snowball) Server-side check of a "lumisota" quest message (on top of validQuest). */
export function validFight(op: string, d: Data, s: St): boolean {
  if (!s || s[11]) return false;
  switch (op) {
    case "open":
      return d.length === 5 && n(d, 0, 0, FIGHT_SPOTS - 1) && n(d, 1, 0, CLOCK_MOD - 1) && n(d, 2, 0, 1e7) && n(d, 3, 1, FIGHT_MAX_ROUNDS) && n(d, 4, 20, 600);
    case "join":
      return d.length === 3 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 0, 1) && n(d, 2, 0, CLOCK_MOD - 1);
    case "leave":
      return d.length === 2 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 0, CLOCK_MOD - 1);
    case "mark":
      return d.length === 5 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 1, 4) && n(d, 2, 0, 15) && n(d, 3, 0, 1) && n(d, 4, 0, CLOCK_MOD - 1);
  }
  return false;
}
