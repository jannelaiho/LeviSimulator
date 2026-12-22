import type { FlipState, VehicleKind, VehicleState } from "../sim/driveTypes";
import { isMoving, VEHICLE_SPECS } from "../sim/vehicleBase";

/**
 * Vehicles that are not parked world props (hijacked, rented, the groomer) and were left standing by their driver,
 * on the quest relay with questId "leftcar"; clients without it ignore the id:
 *   join  []                                             I have just come in: forget mine, tell me yours
 *   mark  [car, "kind:colour", xCm, zCm, yaw, damage, dents, "roll:pitch:look"]   mine stands here
 *   leave [car]                                          mine is being driven, or it is gone
 *   leave [car, owner]                                   I took the owner's car: it is mine now
 *   leave [car, myself]                                  somebody claims my car, but I am driving it
 */
export const LEFTCAR_QID = "leftcar";
const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1500;
const MAX_CM = 1_000_000;
const MAX_LEFT = 6;
const MAX_ORPHANS = 20;
const DENT_STEPS = 15;

export interface LeftCar {
  owner: number;
  car: number;
  said: string;
  kind: VehicleKind;
  color: string;
  x: number;
  z: number;
  yaw: number;
  damage: number;
  dent: number[];
  bumper: number[];
  airbag: boolean;
  cracked: boolean;
  flip: FlipState | null;
}

type Data = (number | string)[];
type Send = (op: "join" | "mark" | "leave", data: Data) => boolean;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const centi = (n: number): number => Math.round(n * 100);

export function encodeLeft(v: VehicleState): Data {
  let dents = 0;
  for (let i = 3; i >= 0; i--) dents = dents * (DENT_STEPS + 1) + Math.round(Math.max(0, Math.min(1, v.dent?.[i] ?? 0)) * DENT_STEPS);
  const look = (v.airbag ? 1 : 0) | (v.cracked ? 2 : 0) | (((v.bumper?.[0] ?? 0) & 3) << 2) | (((v.bumper?.[1] ?? 0) & 3) << 4) | (v.flip ? 64 : 0);
  return [
    v.id,
    `${v.kind}:${v.color.replace("#", "").toLowerCase()}`,
    centi(v.x),
    centi(v.z),
    centi(wrap(v.yaw)),
    Math.max(0, Math.min(200, Math.round(v.damage))),
    dents,
    `${v.flip ? centi(wrap(v.flip.roll)) : 0}:${v.flip ? centi(wrap(v.flip.pitch)) : 0}:${look}`,
  ];
}

const intIn = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;

export function decodeLeft(owner: number, data: unknown): LeftCar | null {
  if (!Array.isArray(data) || data.length < 8) return null;
  const [car, what, x, z, yaw, damage, dents, tail] = data;
  if (!intIn(car, 1, 1e7) || !intIn(x, -MAX_CM, MAX_CM) || !intIn(z, -MAX_CM, MAX_CM) || !intIn(yaw, -315, 315)) return null;
  if (!intIn(damage, 0, 200) || !intIn(dents, 0, (DENT_STEPS + 1) ** 4 - 1) || typeof what !== "string" || typeof tail !== "string") return null;
  const w = /^([a-z]+):([0-9a-f]{6})$/.exec(what);
  const t = /^(-?\d{1,3}):(-?\d{1,3}):(\d{1,3})$/.exec(tail);
  if (!w || !t || !Object.hasOwn(VEHICLE_SPECS, w[1])) return null;
  const look = Number(t[3]);
  const dent: number[] = [];
  for (let i = 0, d = dents; i < 4; i++, d = Math.floor(d / (DENT_STEPS + 1))) dent.push((d % (DENT_STEPS + 1)) / DENT_STEPS);
  return {
    owner,
    car,
    said: data.slice(1, 8).join(),
    kind: w[1] as VehicleKind,
    color: `#${w[2]}`,
    x: x / 100,
    z: z / 100,
    yaw: yaw / 100,
    damage,
    dent,
    bumper: [(look >> 2) & 3, (look >> 4) & 3],
    airbag: !!(look & 1),
    cracked: !!(look & 2),
    flip: look & 64 ? { roll: Number(t[1]) / 100, pitch: Number(t[2]) / 100, vr: 0, vp: 0, rest: true, push: 0, q: 0 } : null,
  };
}

const orphanKey = (c: { car: number; said: string }): string => `${c.car}:${c.said}`;
export const leftKey = (owner: number, car: number): string => `${owner}:${car}`;

/** One of mine that friends cannot know about any other way: parked world props go through parkedSync, my own snowmobile through src/ownsled. */
const isLeft = (v: VehicleState, current: number): boolean =>
  v.propId < 0 && !!v.entered && !v.own && !v.leftBy && !v.impounded && v.id !== current && /^#[0-9a-f]{6}$/i.test(v.color);

interface Taken {
  car: number;
  owner: number;
  vehicle: number;
  said: string;
  heard: boolean;
  due: boolean;
}

export class LeftCars {
  readonly others = new Map<string, LeftCar>();
  /** Vehicles of mine that belong to somebody else now; they go as soon as I am out of them. */
  readonly lost = new Set<number>();
  private said = new Map<number, string>();
  private taken = new Map<string, Taken>();
  private handed = new Set<string>();
  private refuse = new Set<number>();
  private drivenAt = new Map<number, number>();
  private ask = false;
  private answerAt = 0;

  constructor(
    private send: Send,
    private random: () => number = Math.random,
  ) {}

  /** Claims whose owner left the room or whose room I left, by car and last report: the owner may come back under another id. */
  private orphans = new Map<string, number>();

  welcome(resumed: boolean): void {
    this.others.clear();
    this.said.clear();
    this.handed.clear();
    this.refuse.clear();
    if (resumed) for (const t of this.taken.values()) t.due = true;
    else for (const k of this.taken.keys()) this.orphan(k);
    this.ask = true;
    this.answerAt = 0;
  }

  receive(from: number, self: number, op: string, data: unknown, now: number, current: number): void {
    if (op === "join") {
      for (const [k, c] of this.others) if (c.owner === from) this.others.delete(k);
      for (const t of this.taken.values()) if (t.owner === from) t.due = true;
      this.answerAt ||= now + ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS;
    } else if (op === "mark") {
      const c = decodeLeft(from, data);
      if (c) this.marked(leftKey(from, c.car), c);
    } else if (op === "leave" && Array.isArray(data) && Number.isInteger(data[0])) {
      const owner = Number.isInteger(data[1]) ? data[1] : from;
      if (owner !== self) this.left(leftKey(owner, data[0]), from, self, owner, data.length > 1);
      else if (data[0] === current && !this.lost.has(current)) this.refuse.add(current);
      // tick then says it is gone as well, which overrules a last report of mine that crossed this message
      else if (this.said.has(data[0])) this.lost.add(data[0]);
    }
  }

  private marked(key: string, c: LeftCar): void {
    const vehicle = this.orphans.get(orphanKey(c));
    if (vehicle !== undefined && !this.taken.has(key)) this.claim(key, vehicle, c.said);
    const t = this.taken.get(key);
    if (t) {
      // the owner has not heard of my claim yet, or the report crossed it
      t.said = c.said;
      t.due = true;
      return;
    }
    let count = 0;
    for (const o of this.others.values()) if (o.owner === c.owner) count++;
    if (count >= MAX_LEFT && !this.others.has(key)) return;
    this.handed.delete(key);
    this.others.set(key, c);
  }

  /** Two who take the same car at once: its owner keeps it, else the lower player id. */
  private left(key: string, from: number, self: number, owner: number, claimed: boolean): void {
    if (this.others.delete(key)) this.handed.add(key);
    const t = this.taken.get(key);
    if (!t) return;
    if (from === owner ? claimed || !t.heard : from < self) {
      this.lost.add(t.vehicle);
      this.taken.delete(key);
    } else if (from !== owner) t.due = true; // they were out of touch when I claimed it
  }

  /** The car is mine from now on, as my vehicle; everybody else hears it on a later tick. */
  take(by: { key: string; said: string }, vehicle: number, now: number): void {
    const c = this.others.get(by.key);
    if (!c && this.handed.has(by.key)) {
      this.lost.add(vehicle);
      return;
    }
    this.others.delete(by.key);
    this.drivenAt.set(vehicle, now);
    // no report just after somebody has come back: it is on its way, and the car still stands here
    this.claim(by.key, vehicle, c?.said ?? by.said);
  }

  private claim(key: string, vehicle: number, said: string): void {
    const [owner, car] = key.split(":").map(Number);
    this.taken.set(key, { car, owner, vehicle, said, heard: false, due: true });
  }

  private orphan(key: string): void {
    const t = this.taken.get(key)!;
    this.taken.delete(key);
    this.orphans.set(orphanKey(t), t.vehicle);
    if (this.orphans.size > MAX_ORPHANS) this.orphans.delete(this.orphans.keys().next().value!);
  }

  forget(online: (id: number) => boolean, connected: boolean): void {
    for (const [k, c] of this.others) if (!online(c.owner)) this.others.delete(k);
    if (connected) for (const [k, t] of this.taken) if (!online(t.owner)) this.orphan(k);
  }

  /** At most one message a call: the relay takes three a second from a player, for every feature together. */
  tick(vehicles: readonly VehicleState[], current: number, self: number, now: number): void {
    if (current >= 0) this.drivenAt.set(current, now);
    if (this.ask) {
      this.ask = !this.send("join", []);
      return;
    }
    for (const id of this.refuse) {
      if (this.send("leave", [id, self])) this.refuse.delete(id);
      return;
    }
    for (const t of this.taken.values()) {
      if (!t.due) continue;
      const v = t.vehicle === current ? undefined : vehicles.find((o) => o.id === t.vehicle);
      if (v && isMoving(v)) continue;
      if (this.send("leave", [t.car, t.owner])) {
        t.due = false;
        t.heard = true;
      }
      return;
    }
    if (this.answerAt && now >= this.answerAt) {
      for (const id of this.said.keys()) this.said.set(id, "");
      this.answerAt = 0;
    }
    const last = (v: VehicleState): number => this.drivenAt.get(v.id) ?? 0;
    const mine = vehicles
      .filter((v) => isLeft(v, current) && !this.lost.has(v.id))
      .sort((a, b) => last(a) - last(b))
      .slice(-MAX_LEFT);
    for (const id of this.said.keys()) {
      if (mine.some((v) => v.id === id)) continue;
      if (this.send("leave", [id])) this.said.delete(id);
      return;
    }
    for (const v of mine) {
      if (isMoving(v)) continue;
      const data = encodeLeft(v);
      const key = data.slice(1).join();
      if (this.said.get(v.id) === key) continue;
      if (this.send("mark", data)) this.said.set(v.id, key);
      return;
    }
  }
}
