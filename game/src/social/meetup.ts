/**
 * (meetup) "Get there": a taxi or a paid beam to another player, offered only where a prompt already points at
 * them (social suggestions / invites / "meet me here" pings / the phone's Together list / Ruber's Friends).
 * Flag: MEETUP_ENABLED (src/flags.ts).
 *
 *   taxi   the normal phone taxi (sim "callTaxi": normal fare by distance, the car comes, E to board, the short
 *          fade ride). The drop is the nearest drivable road point to the player (indoors: to their venue's door);
 *          further than ROAD_NOTE m from them = the offer says "nearest road". The drop follows the player while
 *          the taxi comes / waits; they leave the room = taxi cancelled (nothing paid yet) or the fare refunded.
 *   beam   instant: BEAM_FEE, a few metres from them on free, non-piste ground, facing them (sim "teleport").
 *          Not while: indoors, on a lift / dropping off one, in a vehicle, falling / down, the poliisi on you,
 *          a minigame / ride / conga / shot ski / snowball match. Not to someone on a lift or in a vehicle.
 *
 * Privacy: no picker of its own. Only destinations handed in by an existing prompt, only players in the room
 * (solo / offline players are never reachable), and a player who answered your invite with "can't right now"
 * (K) is off limits for NOT_NOW_S unless they invite you themselves.
 * Remotes see what they already see for a taxi (you get in, then appear at the drop) or a position jump.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { driveOf, taxiFee } from "../sim/vehicle";
import type { TaxiState } from "../sim/driveTypes";
import { pursuitActive, wantedOf } from "../sim/wanted";
import type { World } from "../types";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";

/**
 * The beam's price (€). One flat fee, on purpose dearer than any taxi in the resort (a 6 km night ride is
 * about €41): the taxi stays the sensible way, walking stays free, the beam is the impatient-friend tax.
 */
export const BEAM_FEE = 60;
/** a "can't right now" blocks travel to that player for this long (s) */
const NOT_NOW_S = 600;
/** closer than this (m): just walk */
const TAXI_MIN = 120;
const BEAM_MIN = 40;
/** the taxi drop is further than this from them: say so */
const ROAD_NOTE = 25;
/** no drivable road within this: no taxi */
const ROAD_MAX = 1500;

/** Where a prompt wants you to go. follow = a player id (their live position), else the fixed x/z (interior: its door). */
export interface MeetDest {
  label: string;
  follow: number;
  /** the players this is about: all of them gone = the trip is off */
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
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** something that should not be beamed / taxied out of (minigame, ride, conga…): a short reason, else null */
  busy?: () => string | null;
}

const POS = new THREE.Vector3();
const now = () => performance.now() / 1000;
const km = (d: number) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

export class Meetup {
  private notNowT = new Map<number, number>();
  private segs: number[] | null = null;
  private ride: { dest: MeetDest; name: string; obj: TaxiState | null; t0: number } | null = null;

  constructor(private o: MeetupOptions) {}

  /** They said "can't right now" to my invite. */
  notNow(id: number): void {
    this.notNowT.set(id, now() + NOT_NOW_S);
  }

  /** They invited me: travel to them is fine again. */
  invitedBy(id: number): void {
    this.notNowT.delete(id);
  }

  /** Both options for a destination (reasons when not). */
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
    // taxi
    const lt = this.localWhy(s, false) || busy;
    const rp = this.roadPoint(w.x, w.z);
    if (lt) out.taxiWhy = lt;
    else if (!rp || rp.d > ROAD_MAX) out.taxiWhy = "no road near them";
    else if (Math.hypot(rp.x - p.x, rp.z - p.z) < TAXI_MIN) out.taxiWhy = "close enough to walk";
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
    // beam
    const lb = this.localWhy(s, true) || busy;
    if (lb) out.beamWhy = lb;
    else if (out.dist < BEAM_MIN) out.beamWhy = "close enough to walk";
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

  /** Short offer text: "taxi €14 · beam €60" / "taxi €14 (nearest road, 300 m from them) · beam: they're on a lift". */
  offerText(m: MeetPlan): string {
    const t = m.taxi ? `taxi €${m.taxi.fee}${m.taxi.note ? ` (${m.taxi.note})` : ""}` : `no taxi: ${m.taxiWhy}`;
    const b = m.beam ? `beam €${BEAM_FEE}` : `no beam: ${m.beamWhy}`;
    return `${t} · ${b}`;
  }

  /** Taxi to a player in the room by id (phone: Ruber's Friends, Together). */
  taxiTo(id: number, label?: string): boolean {
    return this.go("taxi", this.playerDest(id, label));
  }

  playerDest(id: number, label?: string): MeetDest {
    const r = this.o.net.remotes.map.get(id);
    return { label: label ?? r?.nick ?? "them", follow: id, who: [id], x: r?.cur?.x ?? 0, z: r?.cur?.z ?? 0, interior: r?.cur?.interior ?? "" };
  }

  /** Confirm: order the taxi / beam now (the destination is resolved now). False + a toast with the reason. */
  go(kind: "taxi" | "beam", dest: MeetDest): boolean {
    const s = this.o.getState();
    const m = this.plan(dest, s);
    if (kind === "taxi") {
      if (!m.taxi) return (this.o.toast(`No taxi: ${m.taxiWhy}.`, "info"), false);
      const name = m.taxi.note ? `the road nearest ${dest.label}` : dest.label;
      this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name, x: m.taxi.x, z: m.taxi.z } });
      this.ride = { dest, name, obj: null, t0: now() };
      return true;
    }
    if (!m.beam) return (this.o.toast(`No beam: ${m.beamWhy}.`, "info"), false);
    this.o.commands.push({ type: "crime", cmd: { a: "pay", amount: BEAM_FEE, text: "" } });
    this.o.commands.push({ type: "teleport", x: m.beam.x, z: m.beam.z, yaw: m.beam.yaw });
    const lines = [
      `Beamed to ${dest.label}. €${BEAM_FEE}. Your atoms arrived in roughly the right order.`,
      `Bzzt. You're next to ${dest.label}. €${BEAM_FEE}, and one sock stayed behind.`,
      `Beamed to ${dest.label} for €${BEAM_FEE}. The reindeer saw nothing. The reindeer will tell everyone.`,
    ];
    this.o.toast(lines[Math.floor(Math.random() * lines.length)], "good");
    return true;
  }

  /** Every frame: the booked taxi's drop follows the player; they left = cancel / refund (one line). */
  update(s: SimState): void {
    const r = this.ride;
    if (!r) return;
    const t = driveOf(s).taxi;
    if (!r.obj) {
      if (t && t.dest.name === r.name && t.phase === "coming") r.obj = t;
      else if (now() - r.t0 > 2) this.ride = null; // the sim said no (toast from there)
      return;
    }
    if (t !== r.obj || t.arrive) return void (this.ride = null);
    const before = t.phase === "coming" || t.phase === "waiting" || (t.phase === "riding" && t.t < 1.9);
    if (!before) return void (this.ride = null);
    const w = this.offLimits(r.dest) ? null : this.where(r.dest);
    if (!w) {
      if (t.phase === "riding") {
        s.stats.money += t.fee; // paid on boarding: give it back (the drop stays where they were)
        this.o.toast(`${r.dest.label} left. Fare refunded; the driver drops you where they were.`, "info");
        t.fee = 0;
      } else {
        t.phase = "leaving"; // nothing paid yet
        t.t = 0;
        this.o.toast(`${r.dest.label} left. Taxi cancelled, no charge.`, "info");
      }
      this.ride = null;
      return;
    }
    const rp = this.roadPoint(w.x, w.z);
    if (rp && rp.d <= ROAD_MAX) {
      t.dest.x = rp.x;
      t.dest.z = rp.z;
    }
  }

  // ------------------------------------------------------------------ internals

  private offLimits(d: MeetDest): string {
    const t = now();
    for (const id of d.follow ? [d.follow, ...d.who] : d.who) if ((this.notNowT.get(id) ?? 0) > t) return "they said not now";
    return "";
  }

  /** Live target point (indoors: outside their venue's door). null = gone / unknown. */
  private where(d: MeetDest): { x: number; z: number; fx: number; fz: number; mode: string; vehicle: boolean; out: [number, number] | null } | null {
    const net = this.o.net;
    if (!net.client.isOnline) return null;
    const door = (interior: string) => {
      const dw = this.o.interiors.interiorWorld(interior)?.door;
      if (!dw) return null;
      const ox = -Math.sin(dw.yaw),
        oz = -Math.cos(dw.yaw); // the way out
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

  /** Why the local player can't go right now ("" = can). */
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
      if (pursuitActive(s) || wantedOf(s).bust || driveOf(s).police || s.brawl?.putka) return "not with the poliisi on you";
    }
    return "";
  }

  /** A free spot a few metres from x/z, off the pistes and level with them if possible. out = the venue door's way out. */
  private beamSpot(x: number, z: number, out: [number, number] | null): [number, number] | null {
    return freeSpotNear(this.o.world, x, z, out ? [0, 1.5, 3, 4.5, 6, 8, 10] : [3, 4, 5.5, 7, 9, 12, 15, 19]); // (spawnsel) body moved to freeSpotNear
  }

  /** Nearest point on a drivable road (main / street / service). */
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
    let best: { x: number; z: number; d: number } | null = null;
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
      if (!best || d < best.d) best = { x: px, z: pz, d };
    }
    return best;
  }
}

/**
 * (spawnsel) The beam's free-spot search, shared with the "near players" start (src/social/spawnNear.ts): rings of
 * candidates round x/z, not pushed by buildings, within 2.5 m of their height, off the pistes (a piste spot only as
 * the fallback). skip = extra hard test (true = never use); face = a heading (yaw) whose candidates come first per ring.
 */
export function freeSpotNear(
  w: World,
  x: number,
  z: number,
  rings: number[],
  skip?: (x: number, z: number) => boolean,
  face?: number,
): [number, number] | null {
  const h0 = w.heightAt(x, z);
  let fallback: [number, number] | null = null;
  for (const r of rings) {
    const n = r === 0 ? 1 : 16;
    const order = [...Array(n).keys()].map((i) => (i / n) * Math.PI * 2 + r * 0.7);
    if (face !== undefined) {
      const fa = Math.atan2(-Math.cos(face), -Math.sin(face)); // forward (-sin yaw, -cos yaw) as an angle of (cos a, sin a)
      const off = (a: number) => Math.abs(Math.atan2(Math.sin(a - fa), Math.cos(a - fa)));
      order.sort((a, b) => off(a) - off(b));
    }
    for (const a of order) {
      const cx = x + Math.cos(a) * r,
        cz = z + Math.sin(a) * r;
      POS.set(cx, 0, cz);
      if (w.collide(POS, 0.5) || Math.abs(POS.x - cx) + Math.abs(POS.z - cz) > 1e-6) continue;
      if (Math.abs(w.heightAt(cx, cz) - h0) > 2.5) continue;
      if (skip?.(cx, cz)) continue;
      if (w.pisteAt(cx, cz)) {
        fallback ??= [cx, cz];
        continue;
      }
      return [cx, cz];
    }
  }
  return fallback;
}
