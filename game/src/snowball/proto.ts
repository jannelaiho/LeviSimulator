export const SNOW_QID = "snowball";
export const FIGHT_QID = "lumisota";
export const CLOCK_MOD = 10_000_000;
export const SNOW_RANGE_CM = 600;
export const SNOW_SPEED_CM = 3000;
export const FIGHT_SPOTS = 8;
export const FIGHT_MAX_ROUNDS = 5;

export function unwrapT(tMod: number, now: number): number {
  const base = now - (((now % CLOCK_MOD) + CLOCK_MOD) % CLOCK_MOD);
  let t = base + tMod;
  if (t > now + CLOCK_MOD / 2) t -= CLOCK_MOD;
  else if (t < now - CLOCK_MOD / 2) t += CLOCK_MOD;
  return t;
}
export const modT = (t: number): number => ((Math.round(t) % CLOCK_MOD) + CLOCK_MOD) % CLOCK_MOD;

type Data = (number | string)[];
type St = readonly unknown[] | null;

const n = (d: Data, i: number, lo: number, hi: number) =>
  typeof d[i] === "number" && Number.isInteger(d[i]) && (d[i] as number) >= lo && (d[i] as number) <= hi;
const near = (d: Data, ix: number, iz: number, s: St) =>
  !!s &&
  typeof s[0] === "number" &&
  typeof s[2] === "number" &&
  Math.hypot((d[ix] as number) - (s[0] as number), (d[iz] as number) - (s[2] as number)) <= SNOW_RANGE_CM;
const outOnFoot = (s: St) => !!s && !s[11] && (s[4] === 0 || s[4] === 1);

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

const validMatch = (d: Data): boolean =>
  d.length === 5 && n(d, 0, 0, FIGHT_SPOTS - 1) && n(d, 1, 0, CLOCK_MOD - 1) && n(d, 2, 0, 1e7) && n(d, 3, 1, FIGHT_MAX_ROUNDS) && n(d, 4, 20, 600);

function validHistory(d: Data): boolean {
  if (!n(d, 0, 0, CLOCK_MOD - 1) || !n(d, 1, 0, 1e7)) return false;
  if (d[1] === 0) return d.length === 3 && n(d, 2, 0, 1e4);
  if (d.length < 3 || d.length > 8) return false;
  return d.every((v, i) => i < 2 || (typeof v === "string" && /^([\w-]{8}){1,4}$/.test(v)));
}

export function validFight(op: string, d: Data, s: St): boolean {
  // the history of a match may also come from somebody indoors, and be asked for before the first position is sent
  if (op === "prog") return d.length === 1 && d[0] === 0;
  if (op === "roster") return d.length === 6 && validMatch([d[1], d[0], d[2], d[3], d[4]]) && n(d, 5, 0, 1);
  if (op === "pass") return validHistory(d);
  if (!s || s[11]) return false;
  switch (op) {
    case "open":
      return validMatch(d);
    case "join":
      return d.length === 3 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 0, 1) && n(d, 2, 0, CLOCK_MOD - 1);
    case "leave":
      return d.length === 2 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 0, CLOCK_MOD - 1);
    case "mark":
      return d.length === 5 && n(d, 0, 0, CLOCK_MOD - 1) && n(d, 1, 1, 4) && n(d, 2, 0, 15) && n(d, 3, 0, 1) && n(d, 4, 0, CLOCK_MOD - 1);
  }
  return false;
}
