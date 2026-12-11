/**
 * Glue between the sim's brawl state (src/sim/brawl.ts) and the NPC brawl system (src/npc/fight.ts):
 * input -> swing commands, swing impact -> NPC hit resolution -> "landed" command, NPC hits -> "getHit",
 * officers catching you -> arrest (the pursuit itself: src/player/police.ts). Keeps main.ts down to a few calls.
 *
 * Inputs (desktop; touch and others call press / release with the same actions):
 *   F tap = jab, cross, hook (a 3-hit string while you keep tapping), hold F = haymaker (main.ts times the hold)
 *   G tap = shove, hold G = guard; Space while guarding = dodge / step back (main.ts asks `guarding`)
 *   V tap = low kick, hold V = front push kick; running or in the air = dropkick; someone on the ground in
 *   front = a boot-prod (stomp)
 * Hits on NPCs and other players are found by sweeping the fist / boot along its drawn path (src/combat/hit.ts).
 * PvP: the attacker's client decides the hit (as before); the victim's client lines the impact up with the
 * wind-up it saw (bounded delay), then applies its own guard / dodge / distance (src/sim/brawl.ts getHit).
 */
import * as THREE from "three";
import { playFx } from "../npc/fightfx";
import type { Command, SimState, SwingKind } from "../sim";
import type { NpcSystem } from "../npc";
import type { World } from "../types";
import type { Net } from "../net";
import { pvpStrength, weaponAt, WEAPONS, type AttackMod } from "../combat/weapons";
import type { Body } from "../npc";
import { WARN_S, type IndoorBrawl } from "../interiors/fight";
import { punchBonus } from "../sim/progress";
import { DEFAULT_MOVE, DODGE_SLIP, MOVES, STANCE, isKick, moveCode, sloppiness, type MoveId, type Zone } from "../combat/moves";
import { reachOf, sweep, type SweepTarget } from "../combat/hit";
import { remoteSwingSeen } from "../combat/remotePose";
import { effortSfx, impactSfx } from "../combat/sfx";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";
import { prefs } from "../ui/prefs";
import { COUNTER_PVP_MS, COUNTER_PVP_STRENGTH } from "../combat/tactics";

export interface StrikeInfo {
  kind: SwingKind;
  hit: boolean;
  knockedDown: boolean;
  pvp: boolean;
  victim: Body | null;
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
}

export interface StrikeHooks {
  swing(kind: SwingKind): boolean;
  /** the weapon for this strike: NPC modifier, wire index, reach */
  weapon(kind: SwingKind): { mod: AttackMod | null; wi: number; reach: number };
  attackYaw(): number;
  struck(info: StrikeInfo): void;
  playerHit(strength: number, dx: number, dz: number): void;
}

export type CombatAction = "punch" | "haymaker" | "kick" | "guard" | "dodge" | "shove";

/** seconds a key must be held to become the hold action (guard / push kick) rather than the tap one */
const HOLD_T = 0.2;
/** max ms a victim holds an incoming PvP hit to line it up with the wind-up it saw */
const SYNC_MAX_MS = 320;
const BUFFER_T = 0.22;
const PVP_REACH: Record<MoveId, number> = {
  jab: 1.9,
  cross: 1.9,
  hook: 1.9,
  haymaker: 2.0,
  shove: 1.8,
  lowkick: 2.1,
  pushkick: 2.3,
  dropkick: 2.9,
  stomp: 1.8,
};

interface PendingHit {
  due: number;
  /** wall ms it arrived; still waiting for the attacker's wind-up to show on our screen */
  at: number;
  waiting: boolean;
  kind: "punch" | "haymaker" | "shove";
  nick: string;
  ax: number;
  az: number;
  attacker: number;
  move: MoveId;
  weapon: number;
}

const TGT: SweepTarget[] = [];
const PROPS: Knockable[] = [];

export class BrawlGlue {
  private seq = -1;
  resetSequence(): void {
    this.seq = -1;
  }
  net: Net | null = null;
  hooks: StrikeHooks | null = null;
  indoor: IndoorBrawl | null = null;
  /** a small info toast (weapons that don't knock you down still deserve a mention) */
  toast: ((text: string) => void) | null = null;
  gunDrawn: () => boolean = () => false;
  busy: () => boolean = () => false;
  fightAt = -1e9;
  rig: { yaw: number; pitch: number } | null = null;
  /** held keys: seconds held (-1 = not held / already fired) */
  private kickHold = -1;
  private buffered: { kind: SwingKind; move?: MoveId; t: number } | null = null;
  private guardHold = -1;
  private guardOn = false;
  private pending: PendingHit[] = [];
  private hitTok = 3;
  private soft = false;
  /** other players warned with such a shove: id -> performance.now() ms until which the next hit is real */
  private warnedRemote = new Map<number, number>();
  /** other players whose guard met our last blow: id -> performance.now() ms until which their hit is a counter */
  private exposedTo = new Map<number, number>();
  private hitSeen = -1;
  private swingRef: object | null = null;
  private swingId = 0;
  private camKick = { yaw: 0, pitch: 0 };
  testBodies: Body[] | null = null;
  knock: {
    meleeHitProps(origin: { x: number; y?: number; z: number }, dir: { x: number; z: number }, reach: number, impulse: number, kind: string): boolean;
  } | null = null;
  readonly reachOf = reachOf;
  readonly stats = {
    pvpSent: 0,
    pvpThrottled: 0,
    pvpFar: 0,
    pvpBlocked: 0,
    pvpSlipped: 0,
    pvpCountered: 0,
    pvpSyncMs: [] as number[],
    sweeps: 0,
    sweepHits: 0,
    props: 0,
  };

  connectNet(net: Net): void {
    this.net = net;
    net.pow = (text, x, y, z, big) => {
      this.npcs.pow(text, x, y, z, big);
      playFx(big ? "big" : "hit", 0.45);
    };
    net.onHitByPlayer = (kind, nick, ax, az, weapon, attacker) => {
      if (kind !== "shot" && kind !== "throw" && !(weapon && kind !== "shove")) {
        this.fightAt = performance.now() / 1000;
        const now = Date.now();
        const h: PendingHit = {
          due: now + SYNC_MAX_MS,
          at: now,
          waiting: true,
          kind,
          nick,
          ax,
          az,
          attacker: attacker ?? -1,
          move: DEFAULT_MOVE[kind],
          weapon,
        };
        if (attacker === undefined || !this.net?.remotes.map.get(attacker)?.visible) h.due = now;
        this.pending.push(h);
        this.syncPending(h, now);
        return;
      }
      this.applyPvp(kind, nick, ax, az, weapon, null, -1);
    };
  }

  private syncPending(h: PendingHit, now: number): void {
    if (!h.waiting || h.attacker < 0) return;
    const seen = remoteSwingSeen(h.attacker);
    if (!seen || now - seen.wall > 1500) return;
    h.waiting = false;
    const kind = h.kind;
    h.move = seen.move && MOVES[seen.move].base === kind ? seen.move : DEFAULT_MOVE[kind];
    h.due = Math.min(h.at + SYNC_MAX_MS, Math.max(now, seen.wall + MOVES[h.move].hitAt * 1000));
  }

  private applyPvp(
    kind: "punch" | "haymaker" | "shove" | "throw" | "shot",
    nick: string,
    ax: number,
    az: number,
    weapon: number,
    move: MoveId | null,
    attacker: number,
  ): void {
    const st = this.getState();
    const p = st.player;
    const at = p.mode === "inside" && st.interior ? st.interior : p;
    const r = attacker >= 0 ? this.net?.remotes.map.get(attacker) : undefined;
    if (move && r?.cur) {
      ax = r.cur.x;
      az = r.cur.z;
    }
    let dx = at.x - ax,
      dz = at.z - az;
    const d = Math.hypot(dx, dz) || 1;
    if (move && d > PVP_REACH[move]) {
      this.stats.pvpFar++;
      playFx("whoosh", 0.4);
      return;
    }
    dx /= d;
    dz /= d;
    const md = move ? MOVES[move] : null;
    let strength = md && !weapon ? md.strength : pvpStrength(kind, weapon);
    // they blocked or slipped our blow a moment ago and hit back while we were open: a counter
    const countered = !!md && !weapon && attacker >= 0 && (this.exposedTo.get(attacker) ?? 0) > performance.now();
    if (countered) {
      this.exposedTo.delete(attacker);
      strength = Math.max(strength, COUNTER_PVP_STRENGTH);
    }
    const wid = weaponAt(weapon);
    const def = wid ? WEAPONS[wid] : null;
    const zone: Zone = move === "lowkick" ? "leg" : move === "pushkick" || move === "shove" || move === "dropkick" || move === "stomp" ? "body" : "head";
    const side = md?.limb === "handL" ? -1 : md?.limb === "handR" ? 1 : 0;
    const text =
      kind === "shot"
        ? def
          ? `${nick} shoots you with ${def.a}. Everything goes very quiet for a moment.`
          : `${nick} shoots you.`
        : def
          ? `${nick} ${kind === "throw" ? "throws" : "clobbers you with"} ${def.a}${kind === "throw" ? " at you" : ""}.`
          : move === "dropkick"
            ? `${nick} dropkicks you. Now you're both lying in the snow.`
            : move && isKick(move)
              ? `${nick} kicks you into the snow.`
              : kind === "haymaker"
                ? `${nick} lands a haymaker on you.`
                : countered
                  ? `${nick} counters. You walked right into it.`
                  : `${nick} sends you into the snow.`;
    const b = st.brawl;
    const yaw = st.interior && p.mode === "inside" ? st.interior.yaw : (this.hooks?.attackYaw() ?? p.yaw);
    const front = -(dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) > 0.2;
    const slipped = !!md && !!b?.dodge && b.dodge.t >= DODGE_SLIP[0] && b.dodge.t <= DODGE_SLIP[1] && strength < 3;
    const blocked = !!md && !slipped && (b?.guard ?? 0) > 0.6 && front && !md.breaksGuard && strength < 3;
    this.commands.push({
      type: "brawl",
      cmd: { a: "getHit", strength, dx, dz, by: "person", text, zone, side, move: move ?? undefined, breaksGuard: md?.breaksGuard },
    });
    if (countered && !slipped && !blocked) this.stats.pvpCountered++;
    if (slipped) {
      this.stats.pvpSlipped++;
      playFx("whoosh", 0.4);
      return;
    }
    if (blocked) {
      this.stats.pvpBlocked++;
      impactSfx(null, zone, strength, true);
      return;
    }
    if (kind === "shove" && !move) {
      // the same on both screens since the attacker's screen draws us from our own wire state)
      p.vx += dx * 1.2;
      p.vz += dz * 1.2;
    }
    if (p.mode === "inside" && !(kind === "shove" && !move)) this.indoor?.notice(false);
    if (def && !def.blood) this.toast?.(text);
    else if (zone === "head" || kind === "shot" || kind === "throw" || def) this.hooks?.playerHit(strength, dx, dz);
    if (md) impactSfx(null, zone, strength);
    else playFx(strength > 1 ? "big" : "hit", 0.6);
  }

  constructor(
    private npcs: NpcSystem,
    private world: World,
    private commands: Command[],
    private getState: () => SimState,
  ) {
    npcs.onPlayerHit = (h) => {
      if (h.by === "person" || h.by === "bouncer" || h.by === "patrol") this.fightAt = performance.now() / 1000;
      commands.push({
        type: "brawl",
        cmd: {
          a: "getHit",
          strength: h.strength,
          dx: h.dx,
          dz: h.dz,
          by: h.by,
          text: h.text,
          zone: h.zone,
          side: h.side,
          move: h.move,
          breaksGuard: h.breaksGuard,
        },
      });
      const s = this.getState(),
        b = s.brawl,
        p = s.player;
      const fight = h.by === "person" || h.by === "bouncer" || h.by === "patrol";
      const yaw = s.interior && p.mode === "inside" ? s.interior.yaw : p.yaw;
      const front = -(h.dx * -Math.sin(yaw) + h.dz * -Math.cos(yaw)) > 0.2;
      const slipped = fight && !!b?.dodge && b.dodge.t >= DODGE_SLIP[0] && b.dodge.t <= DODGE_SLIP[1] && h.strength < 3;
      const blocked = fight && !slipped && (b?.guard ?? 0) > 0.6 && front && !h.breaksGuard && h.strength < 3 && h.by !== "bouncer";
      if (slipped) return void playFx("whoosh", 0.4);
      if (blocked) return void impactSfx(null, h.zone ?? "body", h.strength, true);
      if (fight) impactSfx(null, h.zone ?? "head", h.strength);
      if (h.by !== "deer" && h.by !== "bear" && h.by !== "moose" && (h.zone ?? "head") === "head") this.hooks?.playerHit(h.strength, h.dx, h.dz);
    };
    if (typeof location !== "undefined" && location.search.includes("debug")) Object.assign(window, { __leviBrawl: this });
    npcs.onArrest = (x, z) => {
      const s = this.getState();
      const m = s.player.mode;
      if (m === "inside" || m === "lift" || m === "drive" || s.blackout || s.brawl?.putka) return;
      commands.push({ type: "brawl", cmd: { a: "arrested", vx: x, vz: z } });
      npcs.dismissPolice();
    };
  }

  press(a: CombatAction): void {
    if (this.busy()) return;
    switch (a) {
      case "punch":
        return this.swing("punch");
      case "haymaker":
        return this.swing("haymaker");
      case "shove":
        return this.swing("shove");
      case "kick":
        this.kickHold = 0;
        return;
      case "guard":
        if (this.gunDrawn()) return this.swing("shove");
        this.guardHold = 0;
        return;
      case "dodge":
        return this.dodge();
    }
  }

  release(a: CombatAction): void {
    if (a === "kick" && this.kickHold >= 0) {
      this.kickHold = -1;
      this.kick(false);
    } else if (a === "guard" && this.guardHold >= 0) {
      const tap = !this.guardOn && this.guardHold < HOLD_T;
      this.guardHold = -1;
      if (this.guardOn) this.commands.push({ type: "brawl", cmd: { a: "guard", on: false } });
      this.guardOn = false;
      if (tap) this.swing("shove");
    }
  }

  get guarding(): boolean {
    return !this.busy() && (this.guardOn || this.guardHold >= 0);
  }

  kick(hold: boolean): void {
    if (this.busy()) return;
    const s = this.getState();
    const p = s.player;
    const inside = p.mode === "inside";
    if (inside ? !this.indoor?.canFight(s) : p.mode !== "walk" && p.mode !== "ski") return;
    if ((s.brawl?.downT ?? 0) > 0 || s.brawl?.swing) return;
    const near = inside ? null : this.target(p, true);
    let move: MoveId = hold ? "pushkick" : "lowkick";
    if (near?.down && near.d < 1.7) move = "stomp";
    else if (!inside && (Math.hypot(p.vx, p.vz) > 4.5 || !p.grounded)) move = "dropkick";
    this.swing(MOVES[move].base, move);
  }

  dodge(): void {
    const s = this.getState();
    const p = s.player;
    const yaw = s.interior && p.mode === "inside" ? s.interior.yaw : p.yaw;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const vx = p.vx,
      vz = p.vz,
      sp = Math.hypot(vx, vz);
    let dx = -fx,
      dz = -fz;
    if (sp > 0.8 && p.mode !== "inside") {
      const lat = (vx * -fz + vz * fx) / sp;
      if (Math.abs(lat) > 0.5) {
        dx = -fz * Math.sign(lat) * 0.8 - fx * 0.4;
        dz = fx * Math.sign(lat) * 0.8 - fz * 0.4;
      }
    }
    this.commands.push({ type: "brawl", cmd: { a: "dodge", dx, dz } });
  }

  /** Per frame (main.ts): hold timers, pending PvP blows, NPC awareness, camera kick, props. */
  update(dt: number): void {
    const s = this.getState();
    const b = s.brawl;
    if (this.busy()) {
      this.kickHold = -1;
      this.guardHold = -1;
      if (this.guardOn) {
        this.guardOn = false;
        this.commands.push({ type: "brawl", cmd: { a: "guard", on: false } });
      }
      this.buffered = null;
    }
    if (this.kickHold >= 0 && (this.kickHold += dt) >= HOLD_T) {
      this.kickHold = -1;
      this.kick(true);
    }
    if (this.guardHold >= 0 && !this.guardOn && (this.guardHold += dt) >= HOLD_T) {
      this.guardOn = true;
      this.commands.push({ type: "brawl", cmd: { a: "guard", on: true } });
    }
    if (this.buffered && (this.buffered.t -= dt) <= 0) this.buffered = null;
    if (this.buffered && b && !b.swing && b.downT <= 0) {
      const q = this.buffered;
      this.buffered = null;
      this.swing(q.kind, q.move);
    }
    if (this.pending.length) {
      const now = Date.now();
      for (let i = 0; i < this.pending.length; i++) {
        const h = this.pending[i];
        this.syncPending(h, now);
        if (h.due > now) continue;
        this.stats.pvpSyncMs.push(now - h.at);
        if (this.stats.pvpSyncMs.length > 50) this.stats.pvpSyncMs.shift();
        this.pending.splice(i--, 1);
        this.applyPvp(h.kind, h.nick, h.ax, h.az, h.weapon, h.move, h.attacker);
      }
    }
    this.hitTok = Math.min(3, this.hitTok + dt * 2.8);
    const sw = b?.swing ?? null;
    if (sw !== this.swingRef) {
      this.swingRef = sw;
      if (sw) {
        this.swingId++;
        if (sw.move === "haymaker" || isKick(sw.move)) effortSfx(null);
      }
    }
    const ps = sw ? { id: this.swingId, move: sw.move ?? DEFAULT_MOVE[sw.kind], t: sw.t, hitAt: sw.hitAt } : null;
    const guard = (b?.guard ?? 0) > 0.5;
    this.npcs.brawl.playerSwing = ps;
    this.npcs.brawl.playerGuard = guard;
    const ib = this.indoor?.brawlRef;
    if (ib) {
      ib.playerSwing = ps;
      ib.playerGuard = guard;
    }
    if (b && (b.hitSeq ?? 0) !== this.hitSeen) {
      const first = this.hitSeen < 0;
      this.hitSeen = b.hitSeq ?? 0;
      if (!first && this.rig && prefs.shake && b.react) {
        const k = b.react.blocked ? 0.25 : b.react.k;
        const y = (b.react.side || (Math.random() < 0.5 ? -1 : 1)) * 0.035 * k;
        const pi = (b.react.zone === "head" ? -0.03 : 0.025) * k;
        this.rig.yaw += y;
        this.rig.pitch += pi;
        this.camKick.yaw += y;
        this.camKick.pitch += pi;
      }
    }
    if (this.rig && (this.camKick.yaw || this.camKick.pitch)) {
      const k = Math.min(1, dt * 7);
      const ry = this.camKick.yaw * k,
        rp = this.camKick.pitch * k;
      this.rig.yaw -= ry;
      this.rig.pitch -= rp;
      this.camKick.yaw -= ry;
      this.camKick.pitch -= rp;
      if (Math.abs(this.camKick.yaw) + Math.abs(this.camKick.pitch) < 1e-4) this.camKick.yaw = this.camKick.pitch = 0;
    }
    const p = s.player;
    if (b && b.downT > 0 && p.mode !== "inside" && !s.interior) {
      const v = Math.hypot(p.vx, p.vz);
      const pp = propPhysicsRegistry.current;
      if (v > 1.6 && pp) {
        for (const k of pp.near(p.x + (p.vx / v) * 0.35, p.z + (p.vz / v) * 0.35, 0.45, PROPS)) {
          if (!pp.knock(k, p.vx / v, p.vz / v, v * 0.9)) continue;
          this.stats.props++;
          p.vx *= 0.65;
          p.vz *= 0.65;
          break;
        }
      }
    }
  }

  swing(kind: SwingKind, move?: MoveId): void {
    if (this.busy()) return;
    const s = this.getState();
    const p = s.player;
    const cur = s.brawl?.swing;
    if (cur) {
      if (cur.dur - cur.t < BUFFER_T) this.buffered = { kind, move, t: BUFFER_T + 0.08 };
      return;
    }
    this.buffered = null;
    const kick = isKick(move);
    if (p.mode === "inside") {
      if (!this.indoor?.canFight(s)) return;
      this.indoor.aim(s);
      const rid = this.aimIndoorRemote(s);
      const plain = !move && (kind === "punch" || kind === "shove") && !s.crime?.weapon;
      const remoteWarned = rid >= 0 && (this.warnedRemote.get(rid) ?? 0) > performance.now();
      this.soft = plain && !remoteWarned && !!this.indoor.softOk?.(s, rid >= 0);
      if (this.soft) kind = "shove";
      if (!kick && this.hooks?.swing(kind)) return;
      this.fightAt = performance.now() / 1000;
      this.commands.push({ type: "brawl", cmd: { a: "swing", kind, move, step: this.stepIn(s, kind, move) } });
      return;
    }
    if (p.mode !== "walk" && p.mode !== "ski") return;
    const t = this.target(p, move === "stomp");
    if (t && (move !== "stomp" || t.down)) {
      const rendered = this.hooks?.attackYaw() ?? p.yaw;
      p.yaw += Math.atan2(-(t.x - p.x), -(t.z - p.z)) - rendered;
    }
    if (!kick && this.hooks?.swing(kind)) return;
    this.fightAt = performance.now() / 1000;
    this.commands.push({ type: "brawl", cmd: { a: "swing", kind, move, step: t ? this.closeGap(t.d, kind, move) : 0 } });
  }

  /** Metres to step in during the wind-up so the limb reaches someone just out of range (hit magnetism). */
  private closeGap(d: number, kind: SwingKind, move?: MoveId): number {
    const m = move ?? DEFAULT_MOVE[kind];
    const ideal =
      m === "pushkick" ? 1.15 : m === "lowkick" ? 0.95 : m === "dropkick" ? 1.3 : m === "stomp" ? 0.8 : m === "shove" ? 0.75 : m === "haymaker" ? 0.85 : 0.8;
    if (m === "dropkick") return 0;
    return Math.max(0, Math.min(0.6, d - ideal));
  }

  private stepIn(s: SimState, kind: SwingKind, move?: MoveId): number {
    const it = s.interior;
    const list = this.indoor?.targets;
    if (!it || !list) return 0;
    const fx = -Math.sin(it.yaw),
      fz = -Math.cos(it.yaw);
    let bd = 1.7;
    for (const b of list) {
      const dx = b.x - it.x,
        dz = b.z - it.z,
        d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= bd || (dx * fx + dz * fz) / d < 0.5 || (b.fight && b.fight.mode === "down")) continue;
      bd = d;
    }
    return bd < 1.7 ? this.closeGap(bd, kind, move) : 0;
  }

  private target(p: { x: number; z: number; yaw: number }, downed = false): { x: number; z: number; d: number; down: boolean } | null {
    const yaw = this.hooks?.attackYaw() ?? p.yaw;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let best: { x: number; z: number; d: number; down: boolean } | null = null,
      bd = 2.6;
    const consider = (x: number, z: number, down: boolean) => {
      const dx = x - p.x,
        dz = z - p.z,
        d = Math.hypot(dx, dz);
      const dd = downed && down ? d - 0.8 : d;
      if (d < 0.3 || dd >= bd || (dx * fx + dz * fz) / d < -0.17) return;
      bd = dd;
      best = { x, z, d, down };
    };
    if (this.net)
      for (const r of this.net.remotes.map.values()) {
        const c = r.cur;
        if (r.visible && c && !c.interior && (c.mode === "walk" || c.mode === "ski" || c.mode === "crashed") && !(c.flags & 32768)) consider(c.x, c.z, false);
      }
    for (const b of this.npcs.bodies) {
      if (!b.role || b.role === "driver" || b.kind === "deer") continue;
      const down = !!b.fight && (b.fight.mode === "down" || b.fight.mode === "air");
      if (down && (!downed || b.kind === "kid")) continue;
      consider(b.x, b.z, down);
    }
    return best;
  }

  private aimIndoorRemote(s: SimState): number {
    const it = s.interior;
    if (!it || !this.net) return -1;
    const fx = -Math.sin(it.yaw),
      fz = -Math.cos(it.yaw);
    let best: { x: number; z: number } | null = null,
      bd = 1.6,
      bid = -1;
    for (const r of this.net.remotes.map.values()) {
      const c = r.cur;
      if (!c || c.interior !== it.id || c.mode !== "inside") continue;
      const dx = c.x - it.x,
        dz = c.z - it.z,
        d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= bd || (dx * fx + dz * fz) / d < 0.3) continue;
      bd = d;
      best = { x: c.x, z: c.z };
      bid = r.id;
    }
    const t = best as { x: number; z: number } | null;
    if (t) it.yaw = Math.atan2(-(t.x - it.x), -(t.z - it.z));
    return bid;
  }

  private sendPvp(id: number, kind: SwingKind, wi: number): boolean {
    if (!this.net || this.hitTok < 1) {
      this.stats.pvpThrottled++;
      return false;
    }
    this.hitTok -= 1;
    this.stats.pvpSent++;
    return this.net.strikeId(id, kind, wi);
  }

  private sweepNow(s: SimState, move: MoveId, x: number, y: number, z: number, yaw: number, bodies: readonly Body[], interior: string | null) {
    TGT.length = 0;
    for (const b of this.testBodies ? [...bodies, ...this.testBodies] : bodies) {
      if (!b.role || b.role === "driver") continue;
      if (Math.abs(b.x - x) > 3 || Math.abs(b.z - z) > 3) continue;
      const f = b.fight;
      if (f && f.mode === "air" && (f.hy ?? 0) > 0.6) continue;
      if (b.kind === "kid" && f && (f.mode === "down" || f.mode === "air")) continue;
      const sc = (b as { look?: { scale?: number } }).look?.scale ?? 1;
      TGT.push({
        x: b.x,
        y: b.y,
        z: b.z,
        r: Math.max(0.22, Math.min(0.45, b.r)),
        h: Math.max(0.8, b.h - 0.1 * sc),
        down: !!f && (f.mode === "down" || f.mode === "air"),
        ref: b,
      });
    }
    if (this.net)
      for (const [id, r] of this.net.remotes.map) {
        const c = r.cur;
        if (
          !c ||
          (interior
            ? c.interior !== interior || c.mode !== "inside"
            : !r.visible || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed"))
        )
          continue;
        if (c.flags & 32768) continue;
        if (Math.abs(c.x - x) > 3 || Math.abs(c.z - z) > 3) continue;
        TGT.push({ x: c.x, y: c.y, z: c.z, r: 0.3, h: 1.8 * (r.look.scale ?? 1), slack: 0.22, ref: { remote: id } });
      }
    const b = s.brawl!;
    const sw = b.swing;
    const drunk = s.stats.intox / 100;
    const aimErr = (Math.random() - 0.5) * 2 * sloppiness(drunk).aimErr * 0.6;
    this.stats.sweeps++;
    const p = s.player;
    const run = move === "dropkick" ? Math.max(0, p.vx * -Math.sin(yaw) + p.vz * -Math.cos(yaw)) * (MOVES.dropkick.post + MOVES.dropkick.pre) + 0.5 : 0;
    const h = sweep(move, x, y, z, yaw, TGT, { slow: sw?.slow ?? 1, aimErr, advance: MOVES[move].lunge * 0.05 + run });
    if (h) this.stats.sweepHits++;
    return h;
  }

  private landPvp(
    s: SimState,
    id: number,
    kind: SwingKind,
    move: MoveId,
    wi: number,
    h: { x: number; y: number; z: number; zone: Zone },
    fx: number,
    fz: number,
    indoor: boolean,
  ): void {
    const b = s.brawl!;
    const r = this.net!.remotes.map.get(id);
    const stance = r?.cur && !(r.cur.flags & 24576) ? moveCode(r.cur.flags, indoor) : 0;
    const facing = !!r?.cur && fx * Math.sin(r.cur.yaw) + fz * Math.cos(r.cur.yaw) > 0.2;
    const guarded = stance === STANCE.guard && !MOVES[move].breaksGuard;
    if (!this.sendPvp(id, kind, wi)) return;
    // only a guard counts: a dodge shows on the wire for longer than it slips blows, so seeing one proves nothing
    // their guard only blocks what comes from in front (src/sim/brawl.ts getHit)
    if (guarded && facing) this.exposedTo.set(id, performance.now() + COUNTER_PVP_MS);
    else this.exposedTo.delete(id);
    if (guarded) impactSfx(h, h.zone, MOVES[move].strength, true);
    else {
      impactSfx(h, h.zone, MOVES[move].strength);
      this.hooks?.struck({ kind: h.zone === "head" ? kind : "shove", hit: true, knockedDown: false, pvp: true, victim: null, x: h.x, y: h.y, z: h.z, fx, fz });
    }
    if (indoor && this.soft && !((this.warnedRemote.get(id) ?? 0) > performance.now())) {
      this.warnedRemote.set(id, performance.now() + WARN_S * 1000);
      return;
    }
    if (indoor) {
      this.indoor?.notice();
      const it = s.interior!;
      const venueId = it.id.split(":")[0];
      const venueName = this.world.features.venues.find((v) => v.id === venueId)?.name ?? null;
      this.commands.push({
        type: "brawl",
        cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId, venueName, indoor: true, weapon: false, move },
      });
      return;
    }
    const p = s.player;
    const v = this.world.venueNear(p.x, p.z, 28);
    const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
    this.commands.push({
      type: "brawl",
      cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId: servesDrinks ? v.id : null, venueName: servesDrinks ? v.name : null, move },
    });
    void b;
  }

  private strikeIndoor(s: SimState, wpn: { mod: AttackMod | null; wi: number; reach: number }): void {
    const b = s.brawl!;
    const it = s.interior!;
    const fx = -Math.sin(it.yaw),
      fz = -Math.cos(it.yaw);
    const venueId = it.id.split(":")[0];
    const venueName = this.world.features.venues.find((v) => v.id === venueId)?.name ?? null;
    const move = b.strikeMove ?? DEFAULT_MOVE[b.strikeKind];
    if (!wpn.mod && this.indoor?.targets) {
      const wid = (it.id ?? "").slice(0, 40).replace(/[^\w:.-]/g, "_");
      const h = b.strikeMiss ? null : this.sweepNow(s, move, it.x, it.y, it.z, it.yaw, this.indoor.targets, wid);
      const rem = h ? (h.ref as { remote?: number }).remote : undefined;
      if (h && rem !== undefined) return this.landPvp(s, rem, b.strikeKind, move, 0, h, fx, fz, true);
      const r = this.indoor.attack(b.strikeKind, it.x, it.z, it.yaw, b.strikeMiss, null, { move, sweep: h, warn: this.soft, counter: b.strikeCounter });
      if (r.hit) impactSfx({ x: r.x, y: r.y, z: r.z }, r.zone ?? "body", MOVES[move].strength, !!r.blocked);
      this.commands.push({
        type: "brawl",
        cmd: {
          a: "landed",
          hit: r.hit && !r.blocked && !r.warned,
          knockedDown: r.knockedDown,
          deer: false,
          venueId,
          venueName,
          indoor: true,
          weapon: false,
          move,
          onDowned: r.onDowned,
        },
      });
      return;
    }
    const pvp = !b.strikeMiss ? this.net?.strikeIndoor(b.strikeKind, it.id, it.x, it.z, it.yaw, wpn.wi, wpn.reach) : null;
    if (pvp) {
      this.hooks?.struck({ kind: b.strikeKind, hit: true, knockedDown: false, pvp: true, victim: null, x: pvp.x, y: pvp.y, z: pvp.z, fx, fz });
      playFx(b.strikeKind === "haymaker" ? "big" : "hit", 0.55);
      this.indoor?.notice();
      this.commands.push({
        type: "brawl",
        cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId, venueName, indoor: true, weapon: wpn.wi > 0 },
      });
      return;
    }
    const r = this.indoor!.attack(b.strikeKind, it.x, it.z, it.yaw, b.strikeMiss, wpn.mod);
    this.hooks?.struck({ kind: b.strikeKind, hit: r.hit, knockedDown: r.knockedDown, pvp: false, victim: r.victim, x: r.x, y: r.y, z: r.z, fx, fz });
    this.commands.push({
      type: "brawl",
      cmd: { a: "landed", hit: r.hit, knockedDown: r.knockedDown, deer: false, venueId, venueName, indoor: true, weapon: r.hit && wpn.wi > 0 },
    });
  }

  afterStep(): void {
    const s = this.getState();
    const b = s.brawl;
    if (!b) return;
    const p = s.player;
    if (this.seq < 0) this.seq = b.strikeSeq; // fresh state / loaded save: don't replay old swings
    if (b.strikeSeq !== this.seq) {
      this.seq = b.strikeSeq;
      const move = b.strikeMove ?? DEFAULT_MOVE[b.strikeKind];
      // kicks never use the thing in your hand
      const wpn = isKick(move) ? { mod: null, wi: 0, reach: 0 } : (this.hooks?.weapon(b.strikeKind) ?? { mod: null, wi: 0, reach: 0 });
      if (p.mode === "inside") {
        if (s.interior && this.indoor) this.strikeIndoor(s, wpn);
        return;
      }
      const yaw = this.hooks?.attackYaw() ?? p.yaw;
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      const lunge = (b.strikeMove ? MOVES[b.strikeMove].lunge : b.strikeKind === "haymaker" ? 2.2 : b.strikeKind === "shove" ? 1.6 : 1.1) - punchBonus(s);
      this.npcs.brawl.attackerVx = Number.isFinite(p.vx) ? p.vx - fx * lunge : 0;
      this.npcs.brawl.attackerVz = Number.isFinite(p.vz) ? p.vz - fz * lunge : 0;
      if (!wpn.mod) {
        const h = b.strikeMiss ? null : this.sweepNow(s, move, p.x, p.y, p.z, yaw, this.npcs.bodies, null);
        const rem = h ? (h.ref as { remote?: number }).remote : undefined;
        if (h && rem !== undefined) {
          this.npcs.pow("", h.x, h.y, h.z, b.strikeKind === "haymaker");
          return this.landPvp(s, rem, b.strikeKind, move, 0, h, fx, fz, false);
        }
        if (!h && !b.strikeMiss && this.knock && (p.mode === "walk" || p.mode === "ski")) {
          const run = Math.max(0, (Number.isFinite(p.vx) ? p.vx : 0) * fx + (Number.isFinite(p.vz) ? p.vz : 0) * fz);
          if (this.knock.meleeHitProps(p, { x: fx, z: fz }, reachOf(move), MOVES[move].push + run * 0.5, move)) this.stats.props++;
        }
        const r = this.npcs.attack(b.strikeKind, p.x, p.z, yaw, b.strikeMiss, null, { move, sweep: h, counter: b.strikeCounter });
        if (r.hit) impactSfx({ x: r.x, y: r.y, z: r.z }, r.zone ?? "body", MOVES[move].strength, !!r.blocked);
        // blood only from the face (and never on kids): other blows report as a shove (src/player/crime.ts)
        const face = r.zone === "head" && r.victim?.kind !== "kid" && !r.blocked;
        this.hooks?.struck({
          kind: face ? b.strikeKind : "shove",
          hit: r.hit && !r.blocked,
          knockedDown: r.knockedDown,
          pvp: false,
          victim: r.victim,
          x: r.x,
          y: r.y,
          z: r.z,
          fx,
          fz,
        });
        const deer = r.victim?.kind === "deer";
        const landed = r.hit && !r.blocked;
        const v = landed && !deer ? this.world.venueNear(p.x, p.z, 28) : null;
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          cmd: {
            a: "landed",
            hit: landed && r.victim?.kind !== "bear" && r.victim?.kind !== "moose",
            knockedDown: r.knockedDown,
            deer,
            venueId: servesDrinks ? v.id : null,
            venueName: servesDrinks ? v.name : null,
            move,
            onDowned: r.onDowned,
          },
        });
        return;
      }
      const pvp = !b.strikeMiss ? this.net?.strike(b.strikeKind, p.x, p.z, yaw, wpn.wi, wpn.reach) : null;
      if (pvp) {
        this.npcs.pow("", pvp.x, pvp.y, pvp.z, b.strikeKind === "haymaker");
        this.hooks?.struck({ kind: b.strikeKind, hit: true, knockedDown: false, pvp: true, victim: null, x: pvp.x, y: pvp.y, z: pvp.z, fx, fz });
        playFx(b.strikeKind === "haymaker" ? "big" : "hit", 0.55);
        const v = this.world.venueNear(p.x, p.z, 28);
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId: servesDrinks ? v.id : null, venueName: servesDrinks ? v.name : null },
        });
      } else {
        const r = this.npcs.attack(b.strikeKind, p.x, p.z, yaw, b.strikeMiss, wpn.mod);
        this.hooks?.struck({ kind: b.strikeKind, hit: r.hit, knockedDown: r.knockedDown, pvp: false, victim: r.victim, x: r.x, y: r.y, z: r.z, fx, fz });
        const deer = r.victim?.kind === "deer";
        const v = r.hit && !deer ? this.world.venueNear(p.x, p.z, 28) : null;
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          cmd: {
            a: "landed",
            hit: r.hit && r.victim?.kind !== "bear" && r.victim?.kind !== "moose",
            knockedDown: r.knockedDown,
            deer,
            venueId: servesDrinks ? v.id : null,
            venueName: servesDrinks ? v.name : null,
          },
        });
      }
    }
  }

  get down(): boolean {
    const b = this.getState().brawl;
    return (b?.downT ?? 0) > 0 || !!b?.eject;
  }

  get indoorOk(): boolean {
    return !!this.indoor?.canFight(this.getState());
  }
}

void THREE;
