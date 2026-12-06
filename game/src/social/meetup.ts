/**
 * "Get there": a taxi or a paid beam to another player, offered only where a prompt already points at
 * them (social suggestions / invites / "meet me here" pings / the phone's Together list / Ruber's Friends).
 * Flag: MEETUP_ENABLED (src/flags.ts). It is not the session start next to others (src/social/spawnNear.ts).
 *
 *   taxi   the normal phone taxi (sim "callTaxi": normal fare by distance, the car comes, E to board, the short
 *          fade ride). The drop is the nearest drivable road point to the player (indoors: to their venue's door);
 *          further than ROAD_NOTE m from them = the offer says "nearest road". The drop follows the player while
 *          the taxi comes / waits, and the fare with it; they leave the room = taxi cancelled (nothing paid yet) or the fare refunded.
 *   beam   instant: BEAM_FEE, a few metres from them on free, non-piste ground, facing them (sim "teleport").
 *          Not while: indoors, on a lift / dropping off one, in a vehicle, falling / down, the poliisi on you,
 *          a minigame / ride / conga / shot ski / snowball match. Not to someone on a lift or in a vehicle.
 *
 * Privacy: no picker of its own. Only destinations handed in by an existing prompt, only players in the room
 * (solo / offline players are never reachable), and a player who answered your invite with "can't right now"
 * (K) is off limits for NOT_NOW_S, across reloads on either side, unless they invite you themselves.
 * Remotes see what they already see for a taxi (you get in, then appear at the drop) or a position jump.
 * Nothing new goes over the wire. The booked trip lives only in this page: after a reload the taxi is a plain one.
 */
import type { Command, SimState } from "../sim";
import { driveOf, taxiDropOpen, taxiFee } from "../sim/vehicle";
import type { TaxiState } from "../sim/driveTypes";
import { pursuitActive, wantedOf } from "../sim/wanted";
import type { World } from "../types";
import { freeSpotNear } from "./freeSpot";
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
/** how often a booked taxi's drop is moved after the player it goes to (s) */
const FOLLOW_S = 0.5;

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

const now = () => performance.now() / 1000;
const km = (d: number) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

export class Meetup {
  /**
   * "Can't right now" until (wall-clock ms), by lower-case nick: the server hands a freed connection id to the next
   * player to join, while nicks are unique in a room and kept across a reload (as voice mutes, src/voice). Kept in
   * storage so a reload of this page does not lift it either. Changing nick lifts it.
   */
  private notNowT = loadNotNow();
  private segs: number[] | null = null;
  private ride: { dest: MeetDest; name: string; nick: string; obj: TaxiState | null; t0: number } | null = null;
  private followT = 0;
  /** nearest-road result, reused (the drop is looked up a few times a second while a taxi is booked) */
  private road = { x: 0, z: 0, d: 0 };

  constructor(private o: MeetupOptions) {}

  /** They said "can't right now" to my invite. */
  notNow(nick: string): void {
    this.notNowT.set(nick.toLowerCase(), Date.now() + NOT_NOW_S * 1000);
    saveNotNow(this.notNowT);
  }

  /** They invited me: travel to them is fine again. */
  invitedBy(nick: string): void {
    if (this.notNowT.delete(nick.toLowerCase())) saveNotNow(this.notNowT);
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

  /** What the keys cannot say: why an option is missing, where the taxi stops ("" = nothing to add). */
  offerNote(m: MeetPlan): string {
    const notes: string[] = [];
    if (m.taxi?.note) notes.push(m.taxi.note);
    if (!m.taxi) notes.push(`no taxi: ${m.taxiWhy}`);
    if (!m.beam) notes.push(`no beam: ${m.beamWhy}`);
    return notes.join(" · ");
  }

  /** Taxi to a player in the room by id (phone: Ruber's Friends, Together). */
  taxiTo(id: number, label?: string): boolean {
    return this.go("taxi", this.playerDest(id, label));
  }

  playerDest(id: number, label?: string): MeetDest {
    const r = this.o.net.remotes.map.get(id);
    return { label: label ?? r?.nick ?? "them", follow: id, who: [id], x: r?.cur?.x ?? 0, z: r?.cur?.z ?? 0, interior: r?.cur?.interior ?? "" };
  }

  /** The person, not the prompt's label ("Aino", not "Aino: Sauna at Hullu Poro"). */
  nickOf(dest: MeetDest): string {
    return this.o.net.remotes.map.get(dest.follow || dest.who[0])?.nick ?? dest.label;
  }

  /** Confirm: order the taxi / beam now (the destination is resolved now). False + a toast with the reason. */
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
    this.o.commands.push({ type: "crime", cmd: { a: "pay", amount: BEAM_FEE, text: "" } });
    this.o.commands.push({ type: "teleport", x: m.beam.x, z: m.beam.z, yaw: m.beam.yaw });
    const lines = [
      `Beamed to ${nick}. €${BEAM_FEE}. Your atoms arrived in roughly the right order.`,
      `Bzzt. You're next to ${nick}. €${BEAM_FEE}, and one sock stayed behind.`,
      `Beamed to ${nick} for €${BEAM_FEE}. The reindeer saw nothing. The reindeer will tell everyone.`,
    ];
    this.o.toast(lines[Math.floor(Math.random() * lines.length)], "good");
    return true;
  }

  /** Every frame: the booked taxi's drop follows the player; they left = cancel / refund (the sim decides which). */
  update(s: SimState): void {
    const r = this.ride;
    if (!r) return;
    const t = driveOf(s).taxi;
    if (!r.obj) {
      if (t && t.dest.name === r.name && t.phase === "coming") r.obj = t;
      // the sim said no (it toasts why)
      else if (now() - r.t0 > 2) this.ride = null;
      return;
    }
    if (t !== r.obj || t.arrive || !taxiDropOpen(t)) return void (this.ride = null);
    const tn = now();
    // our own socket dropping for a moment is not them leaving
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

  /** Debug / tests: the player a booked taxi is following, if any. */
  get trip(): string | null {
    return this.ride ? this.ride.nick : null;
  }

  // ------------------------------------------------------------------ internals

  private offLimits(d: MeetDest): string {
    const t = Date.now();
    for (const id of d.follow ? [d.follow, ...d.who] : d.who) {
      const nick = this.o.net.remotes.map.get(id)?.nick;
      if (nick && (this.notNowT.get(nick.toLowerCase()) ?? 0) > t) return "they said not now";
    }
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
    return freeSpotNear(this.o.world, x, z, out ? [0, 1.5, 3, 4.5, 6, 8, 10] : [3, 4, 5.5, 7, 9, 12, 15, 19]);
  }

  /** Nearest point on a drivable road (main / street / service). The result object is reused: read it at once. */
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

/** The stored "can't right now" blocks that have not run out (storage blocked or garbled = none). */
function loadNotNow(): Map<string, number> {
  const out = new Map<string, number>();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(NOT_NOW_KEY) ?? "{}");
    const t = Date.now();
    if (raw && typeof raw === "object")
      for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && v > t && v - t <= NOT_NOW_S * 1000) out.set(k, v);
  } catch {
    // private mode / a garbled value: start with no blocks
  }
  return out;
}

function saveNotNow(m: Map<string, number>): void {
  const t = Date.now();
  const keep: Record<string, number> = {};
  for (const [k, v] of m) if (v > t) keep[k] = v;
  try {
    localStorage.setItem(NOT_NOW_KEY, JSON.stringify(keep));
  } catch {
    // private mode: the block lasts as long as this page
  }
}
