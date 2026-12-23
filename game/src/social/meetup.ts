import type { Command, SimState } from "../sim";
import { driveOf, taxiDropOpen, taxiFee } from "../sim/vehicle";
import type { TaxiState } from "../sim/driveTypes";
import { pursuitActive, wantedOf } from "../sim/wanted";
import type { World } from "../types";
import { freeSpotNear } from "./freeSpot";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";

export const BEAM_FEE = 60;
const NOT_NOW_S = 600;
const TAXI_MIN = 120;
const BEAM_MIN = 40;
const FAR_M = 200;
const NEAR = "close enough to walk";
const ROAD_NOTE = 25;
const ROAD_MAX = 1500;
const FOLLOW_S = 0.5;

export interface MeetDest {
  label: string;
  follow: number;
  who: number[];
  x: number;
  z: number;
  interior: string;
}

export interface MeetPlan {
  dist: number;
  taxi: { x: number; z: number; fee: number; note: string } | null;
  taxiWhy: string;
  beam: { x: number; z: number; yaw: number } | null;
  beamWhy: string;
}

export interface MeetupOptions {
  world: World;
  net: Net;
  interiors: InteriorSystem;
  commands: Command[];
  jump: (message: string, go: () => void) => void;
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  busy?: () => string | null;
}

const now = () => performance.now() / 1000;
const km = (d: number) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

export const tooFarToWalk = (m: number): boolean => m >= FAR_M;

export class Meetup {
  private notNowT = loadNotNow();
  private segs: number[] | null = null;
  private ride: { dest: MeetDest; name: string; nick: string; obj: TaxiState | null; t0: number } | null = null;
  private followT = 0;
  private road = { x: 0, z: 0, d: 0 };

  constructor(private o: MeetupOptions) {}

  notNow(nick: string): void {
    this.notNowT.set(nick.toLowerCase(), Date.now() + NOT_NOW_S * 1000);
    saveNotNow(this.notNowT);
  }

  invitedBy(nick: string): void {
    if (this.notNowT.delete(nick.toLowerCase())) saveNotNow(this.notNowT);
  }

  plan(dest: MeetDest, s: SimState): MeetPlan {
    const out: MeetPlan = { dist: 0, taxi: null, taxiWhy: "", beam: null, beamWhy: "" };
    const off = this.offLimits(dest);
    const w = off ? null : this.where(dest);
    if (!w) {
      out.taxiWhy = out.beamWhy = off || "they're gone";
      return out;
    }
    const p = s.player;
    out.dist = Math.hypot(w.x - p.x, w.z - p.z);
    const busy = this.o.busy?.() ?? null;
    const money = s.stats.money;
    const lt = this.localWhy(s, false) || busy;
    const rp = this.roadPoint(w.x, w.z);
    if (lt) out.taxiWhy = lt;
    else if (!rp || rp.d > ROAD_MAX) out.taxiWhy = "no road near them";
    else if (Math.hypot(rp.x - p.x, rp.z - p.z) < TAXI_MIN) out.taxiWhy = NEAR;
    else {
      const fee = taxiFee(s, p.x, p.z, rp.x, rp.z);
      if (money < fee) out.taxiWhy = `taxi €${fee}: not enough cash`;
      else
        out.taxi = {
          x: rp.x,
          z: rp.z,
          fee,
          note: w.vehicle ? "they're on the move: nearest road" : rp.d > ROAD_NOTE ? `nearest road, ${km(rp.d)} from them` : "",
        };
    }
    const lb = this.localWhy(s, true) || busy;
    if (lb) out.beamWhy = lb;
    else if (out.dist < BEAM_MIN) out.beamWhy = NEAR;
    else if (w.mode === "lift") out.beamWhy = "they're on a lift";
    else if (w.vehicle) out.beamWhy = "they're in a vehicle";
    else if (money < BEAM_FEE) out.beamWhy = `beam €${BEAM_FEE}: not enough cash`;
    else {
      const sp = this.beamSpot(w.x, w.z, w.out);
      if (!sp) out.beamWhy = "no safe spot near them";
      else out.beam = { x: sp[0], z: sp[1], yaw: Math.atan2(-(w.fx - sp[0]), -(w.fz - sp[1])) };
    }
    return out;
  }

  offerNote(m: MeetPlan): string {
    const notes: string[] = [];
    if (m.taxi?.note) notes.push(m.taxi.note);
    if (!m.taxi && m.taxiWhy !== NEAR) notes.push(`no taxi: ${m.taxiWhy}`);
    if (!m.beam && m.beamWhy !== NEAR) notes.push(`no beam: ${m.beamWhy}`);
    return notes.join(" · ");
  }

  taxiTo(id: number, label?: string): boolean {
    return this.go("taxi", this.playerDest(id, label));
  }

  playerDest(id: number, label?: string): MeetDest {
    const r = this.o.net.remotes.map.get(id);
    return { label: label ?? r?.nick ?? "them", follow: id, who: [id], x: r?.cur?.x ?? 0, z: r?.cur?.z ?? 0, interior: r?.cur?.interior ?? "" };
  }

  nickOf(dest: MeetDest): string {
    return this.o.net.remotes.map.get(dest.follow || dest.who[0])?.nick ?? dest.label;
  }

  go(kind: "taxi" | "beam", dest: MeetDest): boolean {
    const s = this.o.getState();
    const m = this.plan(dest, s);
    const nick = this.nickOf(dest);
    if (kind === "taxi") {
      if (!m.taxi) return (this.o.toast(`No taxi: ${m.taxiWhy}.`, "info"), false);
      const name = m.taxi.note ? `the road nearest ${nick}` : nick;
      this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name, x: m.taxi.x, z: m.taxi.z } });
      this.ride = { dest, name, nick, obj: null, t0: now() };
      return true;
    }
    if (!m.beam) return (this.o.toast(`No beam: ${m.beamWhy}.`, "info"), false);
    const { x, z, yaw } = m.beam;
    this.o.jump(`Beaming to ${nick}…`, () => {
      this.o.commands.push({ type: "crime", cmd: { a: "pay", amount: BEAM_FEE, text: "" } });
      this.o.commands.push({ type: "teleport", x, z, yaw, apart: true });
    });
    const lines = [
      `−€${BEAM_FEE}. Your atoms arrived in roughly the right order.`,
      `−€${BEAM_FEE}. One sock stayed behind.`,
      `−€${BEAM_FEE}. The reindeer saw nothing. The reindeer will tell everyone.`,
    ];
    this.o.toast(lines[Math.floor(Math.random() * lines.length)], "good");
    return true;
  }

  update(s: SimState): void {
    const r = this.ride;
    if (!r) return;
    const t = driveOf(s).taxi;
    if (!r.obj) {
      if (t && t.dest.name === r.name && t.phase === "coming") r.obj = t;
      else if (now() - r.t0 > 2) this.ride = null;
      return;
    }
    if (t !== r.obj || t.arrive || !taxiDropOpen(t)) return void (this.ride = null);
    const tn = now();
    if (tn < this.followT || !this.o.net.client.isOnline) return;
    this.followT = tn + FOLLOW_S;
    const w = this.offLimits(r.dest) ? null : this.where(r.dest);
    if (!w) {
      this.o.commands.push({ type: "drive", cmd: { a: "taxiTargetGone", who: r.nick } });
      this.ride = null;
      return;
    }
    const rp = this.roadPoint(w.x, w.z);
    if (t.phase !== "riding" && rp && rp.d <= ROAD_MAX && Math.hypot(rp.x - t.dest.x, rp.z - t.dest.z) > 1)
      this.o.commands.push({ type: "drive", cmd: { a: "moveTaxiDrop", x: rp.x, z: rp.z } });
  }

  get trip(): string | null {
    return this.ride ? this.ride.nick : null;
  }

  private offLimits(d: MeetDest): string {
    const t = Date.now();
    for (const id of d.follow ? [d.follow, ...d.who] : d.who) {
      const nick = this.o.net.remotes.map.get(id)?.nick;
      if (nick && (this.notNowT.get(nick.toLowerCase()) ?? 0) > t) return "they said not now";
    }
    return "";
  }

  private where(d: MeetDest): { x: number; z: number; fx: number; fz: number; mode: string; vehicle: boolean; out: [number, number] | null } | null {
    const net = this.o.net;
    if (!net.client.isOnline) return null;
    const door = (interior: string) => {
      const dw = this.o.interiors.interiorWorld(interior)?.door;
      if (!dw) return null;
      const ox = -Math.sin(dw.yaw),
        oz = -Math.cos(dw.yaw);
      return { x: dw.x + ox * 2.5, z: dw.z + oz * 2.5, fx: dw.x, fz: dw.z, mode: "inside", vehicle: false, out: [ox, oz] as [number, number] };
    };
    if (d.follow) {
      const c = net.remotes.map.get(d.follow)?.cur;
      if (!c) return null;
      if (c.interior) return door(c.interior);
      return { x: c.x, z: c.z, fx: c.x, fz: c.z, mode: c.mode, vehicle: c.mode === "drive" || c.mode === "ride" || c.veh > 0, out: null };
    }
    if (d.who.length && !d.who.some((id) => net.remotes.map.has(id))) return null;
    if (d.interior) return door(d.interior);
    return { x: d.x, z: d.z, fx: d.x, fz: d.z, mode: "walk", vehicle: false, out: null };
  }

  private localWhy(s: SimState, beam: boolean): string {
    const p = s.player;
    if (!this.o.net.client.isOnline) return "offline";
    if (s.blackout) return "not right now";
    if (s.interior || p.mode === "inside") return "step outside first";
    if (p.mode === "lift" || p.liftDrop) return "not from a lift";
    if (p.mode === "drive") return "get out of the vehicle first";
    if (p.mode === "crashed" || p.fall) return "get up first";
    if (driveOf(s).taxi) return "a taxi is already booked";
    if (beam) {
      if (!p.grounded) return "land first";
      if (pursuitActive(s) || wantedOf(s).bust || driveOf(s).police) return "not with the poliisi on you";
    }
    return "";
  }

  private beamSpot(x: number, z: number, out: [number, number] | null): [number, number] | null {
    return freeSpotNear(this.o.world, x, z, out ? [0, 1.5, 3, 4.5, 6, 8, 10] : [3, 4, 5.5, 7, 9, 12, 15, 19]);
  }

  private roadPoint(x: number, z: number): { x: number; z: number; d: number } | null {
    if (!this.segs) {
      const a: number[] = [];
      for (const r of this.o.world.features.roads) {
        if (r.kind !== "main" && r.kind !== "street" && r.kind !== "service") continue;
        for (let i = 1; i < r.points.length; i++) a.push(r.points[i - 1][0], r.points[i - 1][1], r.points[i][0], r.points[i][1]);
      }
      this.segs = a;
    }
    const g = this.segs;
    const best = this.road;
    best.d = Infinity;
    for (let i = 0; i < g.length; i += 4) {
      const ax = g[i],
        az = g[i + 1],
        bx = g[i + 2],
        bz = g[i + 3];
      const dx = bx - ax,
        dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const k = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const px = ax + dx * k,
        pz = az + dz * k;
      const d = Math.hypot(px - x, pz - z);
      if (d < best.d) (best.x = px), (best.z = pz), (best.d = d);
    }
    return best.d < Infinity ? best : null;
  }
}

const NOT_NOW_KEY = "levisim.meetNotNow";

function loadNotNow(): Map<string, number> {
  const out = new Map<string, number>();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(NOT_NOW_KEY) ?? "{}");
    const t = Date.now();
    if (raw && typeof raw === "object")
      for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && v > t && v - t <= NOT_NOW_S * 1000) out.set(k, v);
  } catch {}
  return out;
}

function saveNotNow(m: Map<string, number>): void {
  const t = Date.now();
  const keep: Record<string, number> = {};
  for (const [k, v] of m) if (v > t) keep[k] = v;
  try {
    localStorage.setItem(NOT_NOW_KEY, JSON.stringify(keep));
  } catch {}
}
