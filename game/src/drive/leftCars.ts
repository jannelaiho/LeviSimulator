import { HeardLimit } from "../net/heard";
import type { FlipState, VehicleKind, VehicleState } from "../sim/driveTypes";
import { isKeptForVillage } from "../sim/vehicle";
import { isMoving, VEHICLE_SPECS } from "../sim/vehicleBase";

/**
 * Vehicles that are not parked world props (hijacked, rented, the groomer) and were left standing by their driver,
 * on the quest relay with questId "leftcar"; clients without it ignore the id:
 *   join  [page]                                         I have just come in: forget mine, tell me yours
 *   roster [page]                                        to a newcomer, before a report: this is my page
 *   mark  [car, "kind:colour", xCm, zCm, yaw, damage, dents, "roll:pitch:look"]   mine stands here
 *   leave [car]                                          mine is being driven, or it is gone
 *   leave [car, owner, page]                             I took the owner's car: it is mine now
 *   leave [car, myself]                                  somebody claims my car, but I am driving it
 * Car numbers start again with every page load and a reloaded page may keep its player id, so `page` (a random number)
 * tells whose car is meant. Older clients send no page; theirs are told apart by the last report alone.
 */
export const LEFTCAR_QID = "leftcar";
const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1500;
const MAX_CM = 1_000_000;
const MAX_LEFT = 6;
const MAX_ORPHANS = 20;
/** A claim this soon after a refusal was sent before the refusal was heard. */
const REFUSED_MS = 3000;
const MAX_PAGE = 1e7;
const DENT_STEPS = 15;
/** a car taken while its owner or its new driver was offline is told of late, from far off */
const CATCH_UP_MS = 60_000;
const ASKED_OFTEN_MS = 20_000;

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
type Near = (from: number, at: { x: number; z: number } | { mine: number }) => boolean;
type Send = (op: "join" | "roster" | "mark" | "leave", data: Data) => boolean;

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

export const leftKey = (owner: number, car: number): string => `${owner}:${car}`;

/** One of mine that friends cannot know about any other way: parked world props go through parkedSync, my own snowmobile through src/ownsled. */
const isLeft = (v: VehicleState, current: number): boolean =>
  v.propId < 0 && !!v.entered && !v.own && !v.leftBy && !v.impounded && v.id !== current && /^#[0-9a-f]{6}$/i.test(v.color);

interface Taken {
  car: number;
  owner: number;
  page: number | undefined;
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
  private refusedAt = new Map<number, number>();
  private drivenAt = new Map<number, number>();
  private ask = false;
  private answerAt = 0;
  private justIn = false;
  private catchUpTill = 0;
  private readonly asks = new HeardLimit(3, 60);
  private readonly cameIn = new Map<number, number>();
  private readonly page: number;
  private pages = new Map<number, number>();
  /** the page each car was last reported from */
  private from = new Map<string, number>();
  /** Somebody has come in who may not know my page. */
  private tellPage = false;

  constructor(
    private send: Send,
    private random: () => number = Math.random,
    private near: Near = () => true,
  ) {
    this.page = 1 + Math.floor(Math.random() * MAX_PAGE);
  }

  /** Vehicles I took whose owner left the room, or whose room I left, by the owner's page and car: they may come back under another id. */
  private orphans = new Map<string, number>();

  welcome(resumed: boolean): void {
    this.others.clear();
    this.said.clear();
    this.handed.clear();
    this.refuse.clear();
    this.refusedAt.clear();
    if (resumed) for (const t of this.taken.values()) t.due = true;
    else {
      for (const k of this.taken.keys()) this.orphan(k);
      this.pages.clear();
    }
    this.ask = true;
    this.justIn = true;
    this.answerAt = 0;
  }

  receive(from: number, self: number, op: string, data: unknown, now: number, current: number): void {
    if (op === "join") {
      for (const [k, c] of this.others) if (c.owner === from) this.others.delete(k);
      this.cameIn.set(from, now);
      const often = !this.asks.ok(from, now / 1000);
      this.heardPage(from, data);
      if (!often) for (const t of this.taken.values()) if (t.owner === from && t.page !== undefined) t.due = true;
      const at = now + (often ? ASKED_OFTEN_MS : ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS);
      this.answerAt = this.answerAt ? Math.min(this.answerAt, at) : at;
    } else if (op === "roster") {
      this.heardPage(from, data);
    } else if (op === "mark") {
      const c = decodeLeft(from, data);
      if (c) this.marked(leftKey(from, c.car), c);
    } else if (op === "leave" && Array.isArray(data) && Number.isInteger(data[0])) {
      const owner = Number.isInteger(data[1]) ? data[1] : from;
      if (owner !== from && !this.believes(from, self, owner, data[0], now)) return;
      if (owner === self && data[2] !== undefined && data[2] !== this.page) return;
      const key = leftKey(owner, data[0]);
      const page = this.taken.get(key)?.page ?? this.from.get(key);
      if (owner !== self && data[2] !== undefined && page !== undefined && data[2] !== page) return;
      if (owner !== self) this.left(key, from, self, owner, data.length > 1);
      else if (!this.lost.has(data[0]) && (data[0] === current || now - (this.refusedAt.get(data[0]) ?? -Infinity) < REFUSED_MS)) this.refuse.add(data[0]);
      // tick then says it is gone as well, which overrules a last report of mine that crossed this message
      else if (this.said.has(data[0])) this.lost.add(data[0]);
    }
  }

  private believes(from: number, self: number, owner: number, car: number, now: number): boolean {
    if (this.justIn || now < this.catchUpTill || now - (this.cameIn.get(from) ?? -Infinity) < CATCH_UP_MS) return true;
    const at = owner === self ? { mine: car } : this.others.get(leftKey(owner, car));
    return !at || this.near(from, at);
  }

  private heardPage(owner: number, data: unknown): void {
    const page = Array.isArray(data) && intIn(data[0], 1, MAX_PAGE) ? data[0] : undefined;
    const old = this.pages.get(owner);
    if (old !== undefined && old !== page) for (const [k, t] of this.taken) if (t.owner === owner) this.orphan(k);
    if (page === undefined) this.pages.delete(owner);
    else this.pages.set(owner, page);
  }

  private marked(key: string, c: LeftCar): void {
    const page = this.pages.get(c.owner);
    const orphan = `${page}:${c.car}`;
    const vehicle = this.orphans.get(orphan);
    this.orphans.delete(orphan);
    if (vehicle !== undefined && !this.taken.has(key)) this.claim(key, page, vehicle, c.said);
    const t = this.taken.get(key);
    if (t && (t.said === c.said || (page !== undefined && t.page === page))) {
      // the owner has not heard of my claim, or the report crossed it
      t.said = c.said;
      t.due = true;
      return;
    }
    if (t) {
      if (!t.heard) this.lost.add(t.vehicle);
      this.taken.delete(key);
    }
    if (page === undefined) this.from.delete(key);
    else this.from.set(key, page);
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
    // without a report its owner has just come back and will tell of it again, unless they reloaded the page
    const page = this.from.get(by.key);
    if (c || (page !== undefined && page === this.pages.get(Number(by.key.split(":")[0])))) this.claim(by.key, page, vehicle, c?.said ?? by.said);
  }

  private claim(key: string, page: number | undefined, vehicle: number, said: string): void {
    const [owner, car] = key.split(":").map(Number);
    this.taken.set(key, { car, owner, page, vehicle, said, heard: false, due: true });
  }

  private orphan(key: string): void {
    const t = this.taken.get(key)!;
    this.taken.delete(key);
    if (t.page === undefined) return;
    this.orphans.set(`${t.page}:${t.car}`, t.vehicle);
    if (this.orphans.size > MAX_ORPHANS) this.orphans.delete(this.orphans.keys().next().value!);
  }

  forget(online: (id: number) => boolean, connected: boolean): void {
    for (const [k, c] of this.others) if (!online(c.owner)) this.others.delete(k);
    if (!connected) return;
    for (const [k, t] of this.taken) if (!online(t.owner)) this.orphan(k);
    for (const k of this.from.keys()) if (!online(Number(k.split(":")[0]))) this.from.delete(k);
    for (const id of this.pages.keys()) if (!online(id)) this.pages.delete(id);
  }

  /** At most one message a call: the relay takes three a second from a player, for every feature together. */
  tick(vehicles: readonly VehicleState[], current: number, self: number, now: number): void {
    if (current >= 0) this.drivenAt.set(current, now);
    if (this.justIn) {
      this.justIn = false;
      this.catchUpTill = now + CATCH_UP_MS;
    }
    if (this.ask) {
      this.ask = !this.send("join", [this.page]);
      return;
    }
    for (const id of this.refuse) {
      if (this.send("leave", [id, self])) {
        this.refuse.delete(id);
        this.refusedAt.set(id, now);
        if (this.said.has(id)) this.said.set(id, "");
      }
      return;
    }
    for (const t of this.taken.values()) {
      if (!t.due) continue;
      const v = t.vehicle === current ? undefined : vehicles.find((o) => o.id === t.vehicle);
      if (v && isMoving(v)) continue;
      if (this.send("leave", t.page === undefined ? [t.car, t.owner] : [t.car, t.owner, t.page])) {
        t.due = false;
        t.heard = true;
      }
      return;
    }
    if (this.answerAt && now >= this.answerAt) {
      for (const id of this.said.keys()) this.said.set(id, "");
      this.tellPage = true;
      this.answerAt = 0;
    }
    const last = (v: VehicleState): number => (isKeptForVillage(v, vehicles) ? now : (this.drivenAt.get(v.id) ?? 0));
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
      if (this.tellPage) {
        this.tellPage = !this.send("roster", [this.page]);
        return;
      }
      if (this.send("mark", data)) this.said.set(v.id, key);
      return;
    }
  }
}
