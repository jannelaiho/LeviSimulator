import { FX_AUDIENCE, type WireState } from "./protocol.ts";

export const SEND_MS = 100;
const ALONE_MS = 3_000;
/** sends come on SEND_MS ticks, so this is every fifth one */
const APART_MS = 450;
const KEEPALIVE_MS = 20_000;
const NEAR_M = 450;
/** seconds of travel towards each other added to NEAR_M, so that the full rate is back before two players meet */
const LEAD_S = 3;

interface Pose {
  x: number;
  z: number;
  speed: number;
  interior: string;
}

export interface Other {
  readonly samples: readonly Pose[];
}

/** a player not heard yet could be anywhere, so they count as near */
function near(me: WireState, others: readonly Other[]): boolean {
  for (let i = 0; i < others.length; i++) {
    const S = others[i].samples;
    if (!S.length) return true;
    const o = S[S.length - 1];
    if (o.interior !== me[11]) continue;
    if (o.interior || Math.hypot(o.x - me[0] / 100, o.z - me[2] / 100) < NEAR_M + LEAD_S * (o.speed + me[5] / 100)) return true;
  }
  return false;
}

/** Milliseconds between my positions. An older server does not tell its players about webcam watchers, so there it is always the full rate. */
export function sendGap(serverFx: number, watchers: number, me: WireState, others: readonly Other[]): number {
  if (!(serverFx & FX_AUDIENCE) || watchers > 0) return 0;
  if (!others.length) return ALONE_MS;
  return near(me, others) ? 0 : APART_MS;
}

export const watchersIn = (welcome: { wt?: unknown }): number => (typeof welcome.wt === "number" ? welcome.wt : 0);

export const stateDue = (changed: boolean, sinceMs: number, gapMs: number): boolean => sinceMs > KEEPALIVE_MS || (changed && sinceMs >= gapMs);
