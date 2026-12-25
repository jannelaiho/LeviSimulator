import type { Walking } from "./scenes";

export interface Step {
  /** metres along the street, and to the right of its middle */
  along: number;
  side: number;
  /** turned from the way the street runs, to the left */
  turn: number;
  /** metres walked since the round began */
  gone: number;
}

export const newStep = (): Step => ({ along: 0, side: 0, turn: 0, gone: 0 });

/** Out along one side, round, and back a little further from the traffic. The same for everybody at the same second. */
export function stepAt(w: Walking, seconds: number, s: Step): Step {
  const long = w.to - w.from;
  const out = long / w.out;
  const back = long / w.back;
  const r = w.loop / 2;
  let t = seconds % (out + back + w.rest * 2);
  if (t < out) return put(s, w.from + t * w.out, w.aside, 0, t * w.out);
  t -= out;
  if (t < w.rest) {
    const a = (Math.PI * t) / w.rest;
    return put(s, w.to + Math.sin(a) * r, w.aside + r - Math.cos(a) * r, -a, long);
  }
  t -= w.rest;
  if (t < back) return put(s, w.to - t * w.back, w.aside + w.loop, -Math.PI, long + t * w.back);
  const a = (Math.PI * (t - back)) / w.rest;
  return put(s, w.from - Math.sin(a) * r, w.aside + r + Math.cos(a) * r, -Math.PI - a, long * 2);
}

function put(s: Step, along: number, side: number, turn: number, gone: number): Step {
  s.along = along;
  s.side = side;
  s.turn = turn;
  s.gone = gone;
  return s;
}
