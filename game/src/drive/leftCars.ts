import type { FlipState, VehicleKind, VehicleState } from "../sim/driveTypes";
import { isMoving, VEHICLE_SPECS } from "../sim/vehicleBase";

/**
 * Vehicles that are not parked world props (hijacked, rented, the groomer) and were left standing by their driver,
 * on the quest relay with questId "leftcar"; clients without it ignore the id:
 *   join  []                                             I have just come in: forget mine, tell me yours
 *   mark  [car, "kind:colour", xCm, zCm, yaw, damage, dents, "roll:pitch:look"]   mine stands here
 *   leave [car]                                          mine is being driven, or it is gone
 *   leave [car, owner]                                   I took the owner's car: it is mine now
 */
export const LEFTCAR_QID = "leftcar";
const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1500;
const MAX_CM = 1_000_000;
const MAX_LEFT = 6;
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

export const leftKey = (owner: number, car: number): string => `${owner}:${car}`;

/** One of mine that friends cannot know about any other way: parked world props go through parkedSync, my own snowmobile through src/ownsled. */
const isLeft = (v: VehicleState, current: number): boolean =>
  v.propId < 0 && !!v.entered && !v.own && !v.leftBy && !v.impounded && v.id !== current && /^#[0-9a-f]{6}$/i.test(v.color);

export class LeftCars {
  readonly others = new Map<string, LeftCar>();
  private said = new Map<number, string>();
  private taken: [number, number][] = [];
  private ask = false;
  private answerAt = 0;

  constructor(
    private send: Send,
    private random: () => number = Math.random,
  ) {}

  welcome(): void {
    this.others.clear();
    this.said.clear();
    this.taken.length = 0;
    this.ask = true;
    this.answerAt = 0;
  }

  /** Returns the id of a car of mine that somebody has just taken. */
  receive(from: number, self: number, op: string, data: unknown, now: number): number | null {
    if (op === "join") {
      for (const [k, c] of this.others) if (c.owner === from) this.others.delete(k);
      this.answerAt ||= now + ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS;
    } else if (op === "mark") {
      const c = decodeLeft(from, data);
      if (c) this.others.set(leftKey(from, c.car), c);
    } else if (op === "leave" && Array.isArray(data) && Number.isInteger(data[0])) {
      const owner = Number.isInteger(data[1]) ? data[1] : from;
      // tick then says it is gone as well, which overrules a last report of mine that crossed this message
      if (owner === self) return data[0];
      this.others.delete(leftKey(owner, data[0]));
    }
    return null;
  }

  /** The car is mine from now on; everybody else hears it on the next tick. */
  take(key: string): void {
    const c = this.others.get(key);
    if (!c) return;
    this.others.delete(key);
    this.taken.push([c.car, c.owner]);
  }

  forget(online: (id: number) => boolean): void {
    for (const [k, c] of this.others) if (!online(c.owner)) this.others.delete(k);
  }

  /** At most one message a call: the relay takes three a second from a player, for every feature together. */
  tick(vehicles: readonly VehicleState[], current: number, now: number): void {
    if (this.ask) {
      this.ask = !this.send("join", []);
      return;
    }
    if (this.taken.length) {
      if (this.send("leave", this.taken[0])) this.taken.shift();
      return;
    }
    if (this.answerAt && now >= this.answerAt) {
      this.said.clear();
      this.answerAt = 0;
    }
    const mine = vehicles.filter((v) => isLeft(v, current)).slice(-MAX_LEFT);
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
