import { HELI_TAG, HELI_TAG_MASK, PAX_TAG } from "../heli/wire.ts";
import { FX_AUDIENCE, MODES, VEHICLES, type WireState } from "./protocol.ts";

export const SEND_MS = 100;
const ALONE_MS = 3_000;
/** sends come on SEND_MS ticks, so this is every fifth one */
const APART_MS = 450;
/** somebody standing still is heard this often */
export const KEEPALIVE_MS = 20_000;
const NEAR_M = 450;
/** metres from a building's door within which someone outdoors can see in through the windows, or is about to meet whoever steps out */
const DOOR_M = 150;
/** seconds of travel towards each other added to NEAR_M and DOOR_M, so that the full rate is back before two players meet */
const LEAD_S = 3;
/** metres per second of those whose state says they stand still: in a helicopter (its top speed) and in a taxi */
const HELI_SPEED = 55;
const TAXI_SPEED = 30;
const TAXI = VEHICLES.indexOf("taxi") + 1;

interface Pose {
  x: number;
  z: number;
  speed: number;
  mode: string;
  veh: number;
  vcol: number;
  interior: string;
}

export interface Other {
  readonly samples: readonly Pose[];
}

function speedOf(mode: string, speed: number, veh: number, vcol: number): number {
  const tag = vcol & HELI_TAG_MASK;
  if (mode === "walk" && (tag === HELI_TAG || tag === PAX_TAG)) return HELI_SPEED;
  return veh === TAXI ? Math.max(speed, TAXI_SPEED) : speed;
}

/** Where a building's door is on the map: indoor places are measured in the room's own coordinates. */
export type DoorOf = (interior: string) => { readonly x: number; readonly z: number } | null | undefined;

function nearDoor(interior: string, x: number, z: number, speed: number, doorOf?: DoorOf): boolean {
  const door = doorOf?.(interior);
  return !!door && Math.hypot(door.x - x, door.z - z) < DOOR_M + LEAD_S * speed;
}

/** a player not heard yet could be anywhere, so they count as near */
function near(me: WireState, others: readonly Other[], doorOf?: DoorOf): boolean {
  const mine = speedOf(MODES[me[4]], me[5] / 100, me[9], me[10]);
  const x = me[0] / 100;
  const z = me[2] / 100;
  for (let i = 0; i < others.length; i++) {
    const S = others[i].samples;
    if (!S.length) return true;
    const o = S[S.length - 1];
    if (o.interior && me[11]) {
      if (o.interior === me[11]) return true;
      continue;
    }
    if (o.interior) {
      if (nearDoor(o.interior, x, z, mine, doorOf)) return true;
      continue;
    }
    const theirs = speedOf(o.mode, o.speed, o.veh, o.vcol);
    if (me[11] ? nearDoor(me[11], o.x, o.z, theirs, doorOf) : Math.hypot(o.x - x, o.z - z) < NEAR_M + LEAD_S * (theirs + mine)) return true;
  }
  return false;
}

/** Milliseconds between my positions. An older server does not tell its players about webcam watchers, so there it is always the full rate. */
export function sendGap(serverFx: number, watchers: number, me: WireState, others: readonly Other[], doorOf?: DoorOf): number {
  if (!(serverFx & FX_AUDIENCE) || watchers > 0) return 0;
  if (!others.length) return ALONE_MS;
  return near(me, others, doorOf) ? 0 : APART_MS;
}

export const watchersIn = (welcome: { wt?: unknown }): number => (typeof welcome.wt === "number" ? welcome.wt : 0);

export const stateDue = (changed: boolean, sinceMs: number, gapMs: number): boolean => sinceMs > KEEPALIVE_MS || (changed && sinceMs >= gapMs);

/** Decides when my position goes out. */
export class SendClock {
  private key = "";
  private at = -Infinity;
  private interior = "";

  /** a new connection: the room knows nothing of me until the next position */
  reset(): void {
    this.key = "";
    this.at = -Infinity;
  }

  /** `checked`: another message is about to go that the room checks against my position. Counts as sent when true. */
  take(me: WireState, now: number, gapMs: number, checked: boolean): boolean {
    if (checked && !gapMs && this.key) return false;
    const key = JSON.stringify(me);
    const crossedDoor = me[11] !== this.interior;
    if (!stateDue(key !== this.key, now - this.at, checked || crossedDoor ? 0 : gapMs)) return false;
    this.key = key;
    this.at = now;
    this.interior = me[11];
    return true;
  }
}
