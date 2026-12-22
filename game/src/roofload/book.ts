import { toast } from "../sim/state";
import { CA } from "../sim/climb";
import { SWEPT_ID } from "../sim/climbShape";
import { addHeat } from "../sim/wanted";
import type { SimState } from "../sim/types";
import { MAX_CM, MAX_PARTS } from "./wire";
import type { RoofBook, RoofCommand, RoofRecord } from "./simTypes";

const MAX_MONEY = 1000;
const PART_PAY = 3;
const PAY_PER_M = 5;
export const FINE = { person: 15, car: 40 } as const;
const HEAT = 9;
const CAR_DAMAGE = 22;
const WRECKED = 100;
const FUN = 6;
const OUT_M = 0.9;

export const partPay = (cm: number): number => Math.round(PART_PAY + (PAY_PER_M * cm) / 100);

const whole = (v: unknown, most: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(most, Math.round(v))) : 0);
const list = (v: unknown, most: number): number[] => (Array.isArray(v) ? Array.from(v.slice(0, MAX_PARTS), (n) => whole(n, most)) : []);

export function cleanRoofBook(s: SimState): void {
  if (s.roofload === undefined) return;
  const raw: unknown = s.roofload;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    delete s.roofload;
    return;
  }
  const book: RoofBook = {};
  for (const [id, v] of Object.entries(raw as Record<string, Partial<RoofRecord> | null>)) {
    if (!v || typeof v !== "object") continue;
    book[id] = {
      days: list(v.days, 1e6),
      fell: list(v.fell, MAX_CM),
      owed: whole(v.owed, MAX_MONEY),
      fine: whole(v.fine, MAX_MONEY),
      door: whole(v.door, 1e6),
    };
  }
  s.roofload = book;
}

function recordOf(s: SimState, roof: string): RoofRecord {
  const book = (s.roofload ??= {});
  return (book[roof] ??= { days: [], fell: [], owed: 0, fine: 0, door: 0 });
}

function put(to: number[], at: number, v: number): void {
  while (to.length < at) to.push(0);
  to[at] = v;
}

function hitCar(s: SimState, id: number | undefined): string {
  const v = s.drive?.vehicles.find((q) => q.id === id);
  if (!v) return "a car";
  v.damage = Math.max(v.damage, Math.min(WRECKED - 1, v.damage + CAR_DAMAGE));
  return `the ${v.name}`;
}

function sweep(s: SimState, c: Extract<RoofCommand, { a: "swept" }>): void {
  const p = s.player;
  if (p.mode !== "walk" || p.clm || s.interior) return;
  p.clm = {
    k: CA.slip,
    t: 0,
    dur: c.seconds,
    x0: p.x,
    y0: p.y,
    z0: p.z,
    x1: c.x + c.nx * OUT_M,
    y1: c.y,
    z1: c.z + c.nz * OUT_M,
    ey: c.y,
    fx: c.x,
    fz: c.z,
    nx: c.nx,
    nz: c.nz,
    id: SWEPT_ID,
  };
  p.vx = p.vz = 0;
  p.jumpWind = undefined;
}

export function applyRoofCommand(s: SimState, c: RoofCommand): void {
  if (c.a === "swept") return sweep(s, c);
  const rec = recordOf(s, c.roof);
  switch (c.a) {
    case "clear": {
      if (!Number.isInteger(c.part) || c.part < 0 || c.part >= MAX_PARTS || rec.days[c.part] === c.day) return;
      const cm = whole(c.cm, MAX_CM);
      put(rec.days, c.part, c.day);
      put(rec.fell, c.part, cm);
      if (c.paid) rec.owed += partPay(cm);
      return;
    }
    case "door":
      rec.door = c.day;
      return;
    case "harm": {
      rec.fine += FINE[c.what];
      const who = c.what === "car" ? hitCar(s, c.car) : "somebody";
      addHeat(s, HEAT, "dropping a roof on people");
      toast(s, `The snow lands on ${who}. That is €${FINE[c.what]} off your pay.`, "bad");
      return;
    }
    case "settle": {
      if (rec.owed <= 0) return;
      const pay = Math.max(0, rec.owed - rec.fine);
      const text = rec.fine
        ? pay
          ? `The roof is clear. €${rec.owed}, less €${rec.fine} for what was under it: €${pay}.`
          : "The roof is clear. What was under it cost more than the work, so nobody says anything about money."
        : `The roof is clear and the beams stop complaining. €${pay}.`;
      s.stats.money += pay;
      s.stats.fun += FUN;
      rec.owed = rec.fine = 0;
      toast(s, text, pay ? "good" : "info");
    }
  }
}
