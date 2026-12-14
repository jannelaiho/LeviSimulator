/**
 * The room's memory of built snowmen, shared by the worker (worker/room.ts) and the unit tests. Pure: no DOM, no
 * three.js.
 *
 * Snowmen travel on the knock relay (src/props/knockNet.ts). The room reads those messages as they pass so a
 * snowman outlives its builder: when the builder leaves, a finished snowman becomes the room's (owner SNOW_ROOM_ID,
 * its sid replaced by a room id) and stays until the weather melts it or a passer-by knocks it flat. A joiner hears
 * every stored snowman as the relay message its builder would have sent; the room's own speak as SNOW_ROOM_ID. That
 * is negative, never a player, so a client from before the room kept snowmen takes them for another player's: it
 * neither claims them as its own (owner 0 there means "mine") nor re-announces them.
 *
 * Bounds: SNOW_ROOM_CAP stored per room (a new one pushes out the oldest of the room's own), SNOW_OWNER_CAP per
 * builder. A room-owned snowman wears down by meltPerHour of the shared world weather (baseTemp on the shared clock),
 * so it lasts about two days in the cold and a few hours in a thaw.
 *
 * Player-built snow forts ride the same relay and storage key: SnowKeep hands their messages to its FortKeep
 * (src/snowman/fortKeep.ts), so the room needs no wiring of its own for them.
 */
import { TIME_SCALE } from "../sim/timeScale";
import { baseTemp } from "../weather/events";
import { seasonAt } from "../season/calendar";
import { FortKeep, type FortKeepSave } from "./fortKeep";

/** the knock relay's quest id (src/props/knockNet.ts sends on it) */
export const KNOCK_QID = "knock";
/** the room's own sender id and owner on the knock relay */
export const SNOW_ROOM_ID = -1;
export const SNOW_ROOM_CAP = 30;
/**
 * the builder's three plus the one being rolled (the client melts the oldest only once its builder walks away). The
 * room's snowmen left by the same page token count too, so leaving and coming back cannot fill the room.
 */
export const SNOW_OWNER_CAP = 4;
/** a new snowman must be this close to its builder (cm) */
export const SNOW_BUILD_RANGE_CM = 6000;
/** a knock must come from this close (cm): a car or a skier carries a little past the snowman */
export const SNOW_KNOCK_RANGE_CM = 4000;
/** an owner's re-announcement may not move a standing snowman further than this (cm) */
export const SNOW_MOVE_CM = 300;
/** sample a game day's weather six times */
const WEAR_STEP_MS = (4 * 60_000) / TIME_SCALE;

export interface KeptSnowman {
  /** builder's player id, or SNOW_ROOM_ID once the room owns it */
  owner: number;
  /** builder's snowman id, or the room's id once the room owns it */
  sid: number;
  x: number;
  z: number;
  /** stage + decor*4 + (lean+50)*64, as on the wire */
  p: number;
  size: number;
  born: number;
  /** 0..1 melted */
  wear: number;
  /** wear counted up to this time (ms) */
  at: number;
  /** the builder's page token and sid, so a builder back on a fresh socket takes their snowman back */
  tok?: string;
  osid?: number;
}

export interface SnowKeepSave {
  next: number;
  list: KeptSnowman[];
  /** player-built snow forts (src/snowman/fortKeep.ts), kept under the same storage key */
  forts?: FortKeepSave;
}

/** a relay message to send as player `id` (SNOW_ROOM_ID: the room itself) */
export type SnowOut = [id: number, data: number[]];

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** share of a snowman that melts in an hour at `tempC`: 48 h at −5 °C and colder, 4 h at +2 °C and warmer */
export function meltPerHour(tempC: number): number {
  const t = Math.max(0, Math.min(1, (tempC + 5) / 7));
  return lerp(1 / 48, 1 / 4, t * t);
}

/** the season changes by real date: looked up once per real hour, not for every melt step */
const seasonCache = { hour: Number.NaN, id: null as ReturnType<typeof seasonAt>["id"] | null };

/**
 * the shared world's base temperature at a wall-clock time (what every client in the room shows). The world minute
 * is net/worldClock.ts worldMinutes (TIME_SCALE game minutes per real second), written out here because that module pulls the
 * client's types into the worker; tests/snowkeep-unit.mjs checks the two agree.
 */
export function snowTempAt(ms: number): number {
  const hour = Math.floor(ms / 3_600_000);
  if (hour !== seasonCache.hour) {
    seasonCache.hour = hour;
    seasonCache.id = seasonAt(ms).id;
  }
  return baseTemp((ms / 1000) * TIME_SCALE + 11 * 60, seasonCache.id);
}

/** the same sizes and packing the client sends (src/snowman/snowmen.ts announce) */
export function validSnowmanPose(d: readonly unknown[]): boolean {
  return (
    d.length === 6 &&
    int(d[1], 1, 1e9) &&
    int(d[2], -5e6, 5e6) &&
    int(d[3], -5e6, 5e6) &&
    int(d[4], 1, 101 * 64 - 1) &&
    ((d[4] as number) & 3) > 0 &&
    int(d[5], 50, 130)
  );
}

export class SnowKeep {
  list: KeptSnowman[] = [];
  next = 1;
  /** snow forts ride the same relay and storage, so the room needs no wiring of its own for them */
  readonly forts: FortKeep;
  private changed = false;

  constructor(private temp: (ms: number) => number = snowTempAt) {
    this.forts = new FortKeep((ms) => meltPerHour(temp(ms)));
  }

  /** set on every change (snowmen or forts); the room saves and clears it */
  get dirty(): boolean {
    return this.changed || this.forts.dirty;
  }
  set dirty(v: boolean) {
    this.changed = v;
    if (!v) this.forts.dirty = false;
  }

  load(s: SnowKeepSave | undefined | null): void {
    this.forts.load(s?.forts);
    if (!s || !Array.isArray(s.list)) return;
    this.next = int(s.next, 1, 1e9) ? s.next : 1;
    this.list = s.list.filter((e) => e && int(e.sid, 1, 1e9) && typeof e.x === "number" && typeof e.z === "number").slice(-SNOW_ROOM_CAP);
  }

  save(): SnowKeepSave {
    this.dirty = false;
    return { next: this.next, list: this.list, forts: this.forts.save() };
  }

  private find(owner: number, sid: number): KeptSnowman | undefined {
    return this.list.find((e) => e.owner === owner && e.sid === sid);
  }

  private remove(e: KeptSnowman): void {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.dirty = true;
  }

  /**
   * a knock relay message from player `id` standing at (sx, sz) cm (null: position unknown). Records what it says
   * and returns whether to relay it, with any messages the room sends because of it.
   */
  message(id: number, tok: string | undefined, d: readonly unknown[], sx: number | null, sz: number | null, now: number): { relay: boolean; out: SnowOut[] } {
    if (typeof d[0] === "number" && d[0] >= 7 && d[0] <= 10) return this.forts.message(id, tok, d, sx, sz, now);
    const out: SnowOut[] = [];
    const far = (x: number, z: number, r: number) => sx === null || sz === null || Math.hypot(x - sx, z - sz) > r;
    if (d[0] === 2) {
      if (!validSnowmanPose(d)) return { relay: false, out };
      const [, sid, x, z, p, size] = d as number[];
      const e = this.find(id, sid);
      if (e) {
        if (Math.hypot(x - e.x, z - e.z) > SNOW_MOVE_CM) return { relay: false, out };
        if (e.p !== p || e.size !== size || e.x !== x || e.z !== z) this.dirty = true;
        Object.assign(e, { x, z, p, size });
        return { relay: true, out };
      }
      const back = tok ? this.list.find((o) => o.owner === SNOW_ROOM_ID && o.tok === tok && o.osid === sid) : undefined;
      if (back) {
        // the builder is back on a new socket and still has it (from wherever they are now): theirs again, and the
        // room's copy goes
        out.push([SNOW_ROOM_ID, [4, back.sid]]);
        this.remove(back);
      } else if (far(x, z, SNOW_BUILD_RANGE_CM)) return { relay: false, out };
      const mine = this.list.filter((o) => o.owner === id || (!!tok && o.owner === SNOW_ROOM_ID && o.tok === tok));
      if (mine.length >= SNOW_OWNER_CAP) {
        const old = mine.find((o) => o.owner === SNOW_ROOM_ID) ?? mine[0];
        out.push(old.owner === SNOW_ROOM_ID ? [SNOW_ROOM_ID, [4, old.sid]] : [SNOW_ROOM_ID, [6, id, old.sid, 0]]);
        this.remove(old);
      }
      if (this.list.length >= SNOW_ROOM_CAP) {
        const old = this.list.find((o) => o.owner === SNOW_ROOM_ID);
        if (!old) return { relay: true, out }; // a room full of builders still here: shown live, not kept
        out.push([SNOW_ROOM_ID, [4, old.sid]]);
        this.remove(old);
      }
      this.list.push({ owner: id, sid, x, z, p, size, born: now, wear: 0, at: now, tok, osid: sid });
      this.dirty = true;
      return { relay: true, out };
    }
    if (d[0] === 3) {
      if (d.length < 5 || !int(d[1], SNOW_ROOM_ID, 1e9) || !int(d[2], 1, 1e9) || !int(d[3], -1e4, 1e4) || !int(d[4], 0, 2999)) return { relay: false, out };
      const e = this.find(d[1] as number, d[2] as number);
      if (!e) return { relay: true, out };
      if (far(e.x, e.z, SNOW_KNOCK_RANGE_CM)) return { relay: false, out };
      const head = Math.floor((d[4] as number) / 1000) === 2 && (e.p & 3) === 3 && !(e.p & 32);
      if (head) {
        e.p |= 32;
        this.dirty = true;
      } else this.remove(e);
      return { relay: true, out };
    }
    if (d[0] === 4) {
      if (d.length < 2 || !int(d[1], 1, 1e9)) return { relay: false, out };
      const e = this.find(id, d[1] as number);
      if (e) this.remove(e);
      return { relay: true, out };
    }
    return { relay: true, out };
  }

  /** player `id` has left the room: a finished snowman becomes the room's, a half-built one goes */
  leave(id: number, now: number): SnowOut[] {
    const out: SnowOut[] = this.forts.leave(id, now);
    if (id <= 0) return out;
    for (const e of this.list.slice()) {
      if (e.owner !== id) continue;
      if ((e.p & 3) === 3) {
        const kid = this.next++;
        out.push([SNOW_ROOM_ID, [6, id, e.sid, kid]]);
        e.owner = SNOW_ROOM_ID;
        e.sid = kid;
        e.at = now;
        this.dirty = true;
      } else {
        out.push([SNOW_ROOM_ID, [6, id, e.sid, 0]]);
        this.remove(e);
      }
    }
    return out;
  }

  /** builders not in `live` are gone (the room woke from storage); then melt the room's own by the weather */
  sweep(live: ReadonlySet<number>, now: number): SnowOut[] {
    const out: SnowOut[] = this.forts.sweep(live, now);
    for (const id of new Set(this.list.map((e) => e.owner))) if (id > 0 && !live.has(id)) out.push(...this.leave(id, now));
    for (const e of this.list.slice()) {
      if (e.owner !== SNOW_ROOM_ID || now - e.at < WEAR_STEP_MS) continue;
      // past two days at the slowest rate it has melted whatever the weather did
      const from = Math.max(e.at, now - 48 * 3_600_000);
      for (let t = from; t < now && e.wear < 1; t += WEAR_STEP_MS) e.wear += (meltPerHour(this.temp(t)) * Math.min(WEAR_STEP_MS, now - t)) / 3_600_000;
      if (now - e.at >= 48 * 3_600_000) e.wear = 1;
      e.at = now;
      this.dirty = true;
      if (e.wear >= 1) {
        out.push([SNOW_ROOM_ID, [4, e.sid]]);
        this.remove(e);
      }
    }
    return out;
  }

  /** what a joiner hears: each snowman as its builder's (or the room's) relay message */
  joinMessages(): SnowOut[] {
    const out: SnowOut[] = this.list.map((e) => [e.owner, [2, e.sid, e.x, e.z, e.p, e.size]]);
    return out.concat(this.forts.joinMessages());
  }
}
