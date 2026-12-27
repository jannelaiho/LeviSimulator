import { TIME_SCALE } from "../sim/timeScale";
import { worldMinutes } from "../net/worldMinutes";
import { baseTemp } from "../weather/events";
import { seasonAt } from "../season/calendar";
import { FortKeep, type FortKeepSave } from "./fortKeep";
import { isInt } from "../net/checks.ts";
import { LanternKeep, type LanternKeepSave } from "../snowlantern/keep.ts";

export const KNOCK_QID = "knock";
export const SNOW_ROOM_ID = -1;
export const SNOW_ROOM_CAP = 30;
export const SNOW_OWNER_CAP = 4;
export const SNOW_BUILD_RANGE_CM = 6000;
export const SNOW_KNOCK_RANGE_CM = 4000;
export const SNOW_MOVE_CM = 300;
const WEAR_STEP_MS = (4 * 60_000) / TIME_SCALE;

export interface KeptSnowman {
  owner: number;
  sid: number;
  x: number;
  z: number;
  p: number;
  size: number;
  born: number;
  wear: number;
  at: number;
  tok?: string;
  osid?: number;
}

export interface SnowKeepSave {
  next: number;
  list: KeptSnowman[];
  forts?: FortKeepSave;
  lanterns?: LanternKeepSave;
}

export type SnowOut = [id: number, data: number[]];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function meltPerHour(tempC: number): number {
  const t = Math.max(0, Math.min(1, (tempC + 5) / 7));
  return lerp(1 / 48, 1 / 4, t * t);
}

const seasonCache = { hour: Number.NaN, id: null as ReturnType<typeof seasonAt>["id"] | null };

export function snowTempAt(ms: number): number {
  const hour = Math.floor(ms / 3_600_000);
  if (hour !== seasonCache.hour) {
    seasonCache.hour = hour;
    seasonCache.id = seasonAt(ms).id;
  }
  return baseTemp(worldMinutes(ms), seasonCache.id);
}

export function validSnowmanPose(d: readonly unknown[]): boolean {
  return (
    d.length === 6 &&
    isInt(d[1], 1, 1e9) &&
    isInt(d[2], -5e6, 5e6) &&
    isInt(d[3], -5e6, 5e6) &&
    isInt(d[4], 1, 101 * 64 - 1) &&
    ((d[4] as number) & 3) > 0 &&
    isInt(d[5], 50, 130)
  );
}

export class SnowKeep {
  list: KeptSnowman[] = [];
  next = 1;
  readonly forts: FortKeep;
  readonly lanterns = new LanternKeep();
  private changed = false;

  constructor(private temp: (ms: number) => number = snowTempAt) {
    this.forts = new FortKeep((ms) => meltPerHour(temp(ms)));
  }

  get dirty(): boolean {
    return this.changed || this.forts.dirty || this.lanterns.dirty;
  }
  set dirty(v: boolean) {
    this.changed = v;
    if (!v) this.forts.dirty = this.lanterns.dirty = false;
  }

  load(s: SnowKeepSave | undefined | null): void {
    this.forts.load(s?.forts);
    this.lanterns.load(s?.lanterns);
    if (!s || !Array.isArray(s.list)) return;
    this.next = isInt(s.next, 1, 1e9) ? s.next : 1;
    this.list = s.list.filter((e) => e && isInt(e.sid, 1, 1e9) && typeof e.x === "number" && typeof e.z === "number").slice(-SNOW_ROOM_CAP);
  }

  save(): SnowKeepSave {
    this.dirty = false;
    return { next: this.next, list: this.list, forts: this.forts.save(), lanterns: this.lanterns.save() };
  }

  private find(owner: number, sid: number): KeptSnowman | undefined {
    return this.list.find((e) => e.owner === owner && e.sid === sid);
  }

  private remove(e: KeptSnowman): void {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.dirty = true;
  }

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
        // a room full of builders: shown live, not kept
        if (!old) return { relay: true, out };
        out.push([SNOW_ROOM_ID, [4, old.sid]]);
        this.remove(old);
      }
      this.list.push({ owner: id, sid, x, z, p, size, born: now, wear: 0, at: now, tok, osid: sid });
      this.dirty = true;
      return { relay: true, out };
    }
    if (d[0] === 3) {
      if (d.length < 5 || !isInt(d[1], SNOW_ROOM_ID, 1e9) || !isInt(d[2], 1, 1e9) || !isInt(d[3], -1e4, 1e4) || !isInt(d[4], 0, 2999))
        return { relay: false, out };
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
      if (d.length < 2 || !isInt(d[1], 1, 1e9)) return { relay: false, out };
      const e = this.find(id, d[1] as number);
      if (e) this.remove(e);
      return { relay: true, out };
    }
    return { relay: true, out };
  }

  leave(id: number, now: number): SnowOut[] {
    const out: SnowOut[] = this.forts.leave(id, now);
    this.lanterns.leave(id, now);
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

  sweep(live: ReadonlySet<number>, now: number): SnowOut[] {
    const out: SnowOut[] = this.forts.sweep(live, now);
    this.lanterns.sweep(live, now);
    for (const id of new Set(this.list.map((e) => e.owner))) if (id > 0 && !live.has(id)) out.push(...this.leave(id, now));
    for (const e of this.list.slice()) {
      if (e.owner !== SNOW_ROOM_ID || now - e.at < WEAR_STEP_MS) continue;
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

  joinMessages(): SnowOut[] {
    const out: SnowOut[] = this.list.map((e) => [e.owner, [2, e.sid, e.x, e.z, e.p, e.size]]);
    return out.concat(this.forts.joinMessages());
  }
}
