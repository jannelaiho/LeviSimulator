import { HeardLimit } from "../net/heard";
import { type IceHole, type IceState, iceOf } from "../sim/ice";
import { lakeAt } from "../sim/iceField";
import type { SimState, SimWorld } from "../sim/types";
import { TIME_SCALE } from "../sim/timeScale";
import { MAX_AGE_S, MAX_R, TRAIL_AGE_S, TRAIL_MAX, validIceHole, WHAT } from "./iceShareProto";
import type { VehicleKind } from "../sim/driveTypes";

const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 3000;
const CATCH_UP_MS = 60_000;
export const MAKER_M = 60;
const MAX_WRECKS = 6;
const MAX_HOLES = 40;
const LEAD_R = 1.4;
/** Patches of one skim open at least 2.2 m apart. */
const NEXT_LEAD_M = 4;
const SAME_LEAD_M = 1.2;

type Data = (number | string)[];
type Op = "join" | "open" | "mark" | "prog";

const cm = (n: number): number => Math.round(n * 100);
const apart = (h: IceHole, x: number, z: number): number => Math.hypot(h.x - x, h.z - z);
const trailKey = (h: IceHole): string => `${cm(h.x)}:${cm(h.z)}:trail`;

export class IceShare {
  /** The size each hole was last told or heard with, by its place. */
  private told = new Map<string, number>();
  private asked = true;
  private waitTill = 0;
  private catchUpTill = 0;
  private readonly asks = new HeardLimit(3, 60);
  private readonly news = new HeardLimit(20, 60);
  private readonly cameIn = new Map<number, number>();

  constructor(
    private readonly send: (op: Op, data: Data) => boolean,
    private readonly near: (from: number, x: number, z: number) => boolean,
    private readonly random: () => number = Math.random,
  ) {}

  welcome(s: SimState, resumed: boolean, now: number): void {
    const ice = s.ice;
    if (ice && !resumed) {
      ice.holes = ice.holes.filter((h) => !h.theirs || h.id === ice.swim?.holeId);
      ice.wrecks = ice.wrecks.filter((w) => !w.theirs);
    }
    this.asked = false;
    this.catchUpTill = now + CATCH_UP_MS;
    this.tellAll(now);
  }

  private tellAll(now: number): void {
    this.told.clear();
    this.waitTill = now + ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS;
  }

  receive(s: SimState, f: SimWorld["features"], from: number, op: string, d: readonly unknown[], now: number): void {
    if (!validIceHole(op, d)) return;
    if (op === "join") {
      if (!this.asks.ok(from, now / 1000)) return;
      this.cameIn.set(from, now);
      this.tellAll(now);
      return;
    }
    if (op === "prog") return this.receiveTrail(s, f, from, d as number[], now);
    const x = (d[0] as number) / 100;
    const z = (d[1] as number) / 100;
    const lake = lakeAt(f, x, z);
    if (!lake) return;
    const catchingUp = now < this.catchUpTill;
    const trusted = this.trusts(from, x, z, now);
    const ice = iceOf(s);
    const t0 = s.time - (d[3] as number) * TIME_SCALE;
    if (op === "open") {
      const r = (d[2] as number) / 100;
      const known = ice.holes.find((h) => cm(h.x) === d[0] && cm(h.z) === d[1]);
      if (known) {
        if (trusted) {
          known.r = Math.max(known.r, r);
          if (known.kind === "lead") known.kind = d[4] ? "vehicle" : "player";
        }
        if (cm(known.r) <= (d[2] as number)) this.told.set(`${d[0]}:${d[1]}`, d[2] as number);
      } else if (trusted && ice.holes.filter((h) => h.kind !== "lead").length < MAX_HOLES && (catchingUp || this.news.ok(from, now / 1000))) {
        this.told.set(`${d[0]}:${d[1]}`, d[2] as number);
        ice.holes.push({ id: ice.nextId++, x, z, r, t0, level: lake.lake.level, kind: d[4] ? "vehicle" : "player", theirs: true });
        ice.holes.sort((a, b) => a.t0 - b.t0);
      }
      return;
    }
    this.told.set(`${d[0]}:${d[1]}:wreck`, 1);
    if (!trusted || ice.wrecks.some((w) => cm(w.x) === d[0] && cm(w.z) === d[1])) return;
    if (!catchingUp && !this.news.ok(from, now / 1000)) return;
    const [, kind, color] = WHAT.exec(d[4] as string)!;
    ice.wrecks.push({ kind: kind as VehicleKind, color: `#${color}`, x, z, yaw: (d[2] as number) / 100, level: lake.lake.level, t0, theirs: true });
    if (ice.wrecks.length > MAX_WRECKS) ice.wrecks.shift();
  }

  private trusts(from: number, x: number, z: number, now: number): boolean {
    return now < this.catchUpTill || now - (this.cameIn.get(from) ?? -Infinity) < CATCH_UP_MS || this.near(from, x, z);
  }

  private receiveTrail(s: SimState, f: SimWorld["features"], from: number, d: readonly number[], now: number): void {
    const [age, n, x1, z1, x2, z2, x3, z3] = d.map((v, i) => (i < 2 ? v : v / 100));
    if (!this.trusts(from, x3, z3, now) || !this.news.ok(from, now / 1000)) return;
    const ice = iceOf(s);
    const { holes } = ice;
    for (let i = 0; i < n && holes.length < MAX_HOLES; i++) {
      const k = n > 1 ? (2 * i) / (n - 1) : 0;
      const x = k < 1 ? x1 + (x2 - x1) * k : x2 + (x3 - x2) * (k - 1);
      const z = k < 1 ? z1 + (z2 - z1) * k : z2 + (z3 - z2) * (k - 1);
      const lake = lakeAt(f, x, z);
      if (!lake || holes.some((h) => apart(h, x, z) < SAME_LEAD_M)) continue;
      holes.push({ id: ice.nextId++, x, z, r: LEAD_R, t0: s.time - age * TIME_SCALE, level: lake.lake.level, kind: "lead", theirs: true });
    }
    holes.sort((a, b) => a.t0 - b.t0);
  }

  /** At most one message a call: the relay takes three a second from a player, for every feature together. */
  tick(s: SimState, now: number): void {
    if (!this.asked) {
      this.asked = this.send("join", []);
      return;
    }
    const ice = s.ice;
    if (!ice || now < this.waitTill) return;
    if (!this.tellHole(ice, s.time) && !this.tellTrail(ice, s.time)) this.tellWreck(ice, s.time);
  }

  private tellHole(ice: IceState, time: number): boolean {
    for (const h of ice.holes) {
      const age = Math.round((time - h.t0) / TIME_SCALE);
      const r = Math.min(MAX_R * 100, cm(h.r));
      const key = `${cm(h.x)}:${cm(h.z)}`;
      if (h.kind === "lead" || age > MAX_AGE_S || this.told.get(key) === r) continue;
      if (this.send("open", [cm(h.x), cm(h.z), r, Math.max(0, age), h.kind === "vehicle" ? 1 : 0])) this.told.set(key, r);
      return true;
    }
    return false;
  }

  private tellTrail(ice: IceState, time: number): boolean {
    const part: IceHole[] = [];
    for (const h of ice.holes) {
      if (h.kind !== "lead" || h.theirs || (time - h.t0) / TIME_SCALE > TRAIL_AGE_S || this.told.has(trailKey(h))) continue;
      const last = part.at(-1);
      if (part.length === TRAIL_MAX || (last && apart(last, h.x, h.z) > NEXT_LEAD_M)) break;
      part.push(h);
    }
    if (!part.length || (part.length < TRAIL_MAX && ice.skim)) return false;
    const [first, last] = [part[0], part[part.length - 1]];
    const [a, b] = [part[(part.length - 1) >> 1], part[part.length >> 1]];
    const at = [first.x, first.z, (a.x + b.x) / 2, (a.z + b.z) / 2, last.x, last.z];
    if (this.send("prog", [Math.max(0, Math.round((time - first.t0) / TIME_SCALE)), part.length, ...at.map(cm)]))
      for (const h of part) this.told.set(trailKey(h), 1);
    return true;
  }

  private tellWreck(ice: IceState, time: number): void {
    for (const w of ice.wrecks) {
      const color = w.color.replace("#", "").toLowerCase();
      const key = `${cm(w.x)}:${cm(w.z)}:wreck`;
      const age = Math.max(0, Math.round((time - w.t0) / TIME_SCALE));
      if (age > MAX_AGE_S || this.told.has(key) || !/^[0-9a-f]{6}$/.test(color)) continue;
      const yaw = cm(Math.atan2(Math.sin(w.yaw), Math.cos(w.yaw)));
      if (this.send("mark", [cm(w.x), cm(w.z), yaw, age, `${w.kind}:${color}`])) this.told.set(key, 1);
      return;
    }
  }
}
