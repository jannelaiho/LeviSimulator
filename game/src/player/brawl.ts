/**
 * Glue between the sim's brawl state (src/sim/brawl.ts) and the NPC brawl system (src/npc/fight.ts):
 * input -> swing commands, swing impact -> NPC hit resolution -> "landed" command, NPC hits -> "getHit",
 * officers catching you -> arrest (the pursuit itself: src/player/police.ts). Keeps main.ts down to a few calls.
 */
import * as THREE from "three";
import { playFx } from "../npc/fightfx";
import { type Command, type SimState, type SwingKind } from "../sim";
import type { NpcSystem } from "../npc";
import type { World } from "../types";
import type { Net } from "../net";
import { pvpStrength, weaponAt, WEAPONS, type AttackMod } from "../combat/weapons";
import type { Body } from "../npc";
import type { IndoorBrawl } from "../interiors/fight"; // (barfight)
import { punchBonus } from "../sim/progress"; // (profiles) Brawling skill

/** What happened at a swing's impact frame (src/player/crime.ts: durability, blood, shovelling). */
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

/** Improvised weapons + blood (src/player/crime.ts) plug in here. */
export interface StrikeHooks {
  /** LMB / Shift+LMB: true = handled (e.g. a snowball was thrown instead of a swing) */
  swing(kind: SwingKind): boolean;
  /** the weapon for this strike: NPC modifier, wire index, reach */
  weapon(kind: SwingKind): { mod: AttackMod | null; wi: number; reach: number };
  struck(info: StrikeInfo): void;
  /** the local player got hit (blood) */
  playerHit(strength: number, dx: number, dz: number): void;
}

export class BrawlGlue {
  private seq = -1;
  private wasDown = false;
  /** set once multiplayer is up: swings can land on other players */
  net: Net | null = null;
  /** weapons / blood (src/player/crime.ts) */
  hooks: StrikeHooks | null = null;
  /** (barfight) fights inside bars / clubs / restaurants (src/interiors/fight.ts) */
  indoor: IndoorBrawl | null = null;
  /** a small info toast (weapons that don't knock you down still deserve a mention) */
  toast: ((text: string) => void) | null = null;

  /** Connect to multiplayer: hits on/from other players. */
  connectNet(net: Net): void {
    this.net = net;
    net.pow = (text, x, y, z, big) => {
      this.npcs.pow(text, x, y, z, big);
      playFx(big ? "big" : "hit", 0.45);
    };
    net.onHitByPlayer = (kind, nick, ax, az, weapon) => {
      const st = this.getState();
      const p = st.player;
      // (barfight) indoors both positions are interior-local
      const at = p.mode === "inside" && st.interior ? st.interior : p;
      let dx = at.x - ax, dz = at.z - az;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      const strength = pvpStrength(kind, weapon);
      const wid = weaponAt(weapon);
      const def = wid ? WEAPONS[wid] : null;
      const text = kind === "shot" // (guns) src/player/guns.ts
        ? def ? `${nick} shoots you with ${def.a}. Everything goes very quiet for a moment.` : `${nick} shoots you.`
        : def
        ? `${nick} ${kind === "throw" ? "throws" : "clobbers you with"} ${def.a}${kind === "throw" ? " at you" : ""}.`
        : kind === "haymaker" ? `${nick} lands a haymaker on you.` : `${nick} sends you into the snow.`;
      this.commands.push({ type: "brawl", cmd: { a: "getHit", strength, dx, dz, by: "person", text } });
      if (kind === "shove") {
        // a shove is all push: a little extra on top of getHit's (direction from the attacker's position,
        // the same on both screens since the attacker's screen draws us from our own wire state)
        p.vx += dx * 1.2;
        p.vz += dz * 1.2;
      }
      if (p.mode === "inside") this.indoor?.notice(); // (barfight) the room saw that
      if (def && !def.blood) this.toast?.(text);
      else this.hooks?.playerHit(strength, dx, dz);
      playFx(strength > 1 ? "big" : "hit", 0.6);
    };
  }

  constructor(
    private npcs: NpcSystem,
    private world: World,
    private commands: Command[],
    private getState: () => SimState,
  ) {
    npcs.onPlayerHit = (h) => {
      commands.push({ type: "brawl", cmd: { a: "getHit", strength: h.strength, dx: h.dx, dz: h.dz, by: h.by, text: h.text } });
      if (h.by !== "deer" && h.by !== "bear" && h.by !== "moose") this.hooks?.playerHit(h.strength, h.dx, h.dz); // (bear) no gore
    };
    npcs.onArrest = (x, z) => {
      const s = this.getState();
      // only an officer holding on to you out in the open (src/npc/police.ts grab) gets here
      const m = s.player.mode;
      if (m === "inside" || m === "lift" || m === "drive" || s.blackout || s.brawl?.putka) return;
      commands.push({ type: "brawl", cmd: { a: "arrested", vx: x, vz: z } }); // (police) walked to (x, z) beside the van
      npcs.dismissPolice();
    };
  }

  /** Swing request from input (LMB / F = punch, Shift = haymaker, RMB / G = shove). */
  swing(kind: SwingKind): void {
    const s = this.getState();
    const p = s.player;
    if (p.mode === "inside") {
      // (barfight) indoors: only where a fight can happen (the sim checks again)
      if (!this.indoor?.canFight(s)) return;
      this.indoor.aim(s);
      this.aimIndoorRemote(s);
      if (this.hooks?.swing(kind)) return;
      this.commands.push({ type: "brawl", cmd: { a: "swing", kind } });
      return;
    }
    if (p.mode !== "walk" && p.mode !== "ski") return;
    this.aimAssist(p);
    if (this.hooks?.swing(kind)) return;
    this.commands.push({ type: "brawl", cmd: { a: "swing", kind } });
  }

  /**
   * Turn to face the closest player / person within reach in front of us (±100°) before swinging:
   * other players move and are drawn ~0.1 s late, so exact facing is hard by hand.
   */
  private aimAssist(p: { x: number; z: number; yaw: number }): void {
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let best: { x: number; z: number } | null = null, bd = 2.6;
    const consider = (x: number, z: number) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= bd || (dx * fx + dz * fz) / d < -0.17) return;
      bd = d;
      best = { x, z };
    };
    if (this.net) for (const r of this.net.remotes.map.values()) {
      const c = r.cur;
      if (r.visible && c && !c.interior && (c.mode === "walk" || c.mode === "ski" || c.mode === "crashed")) consider(c.x, c.z);
    }
    for (const b of this.npcs.bodies) if (b.role && b.role !== "driver" && b.kind !== "deer" && !(b.fight && b.fight.mode === "down")) consider(b.x, b.z);
    const t = best as { x: number; z: number } | null;
    if (t) p.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
  }

  /** (barfight) a remote player in the same room, closer than the nearest NPC target, gets the aim. */
  private aimIndoorRemote(s: SimState): void {
    const it = s.interior;
    if (!it || !this.net) return;
    const fx = -Math.sin(it.yaw), fz = -Math.cos(it.yaw);
    let best: { x: number; z: number } | null = null, bd = 1.6;
    for (const r of this.net.remotes.map.values()) {
      const c = r.cur;
      if (!c || c.interior !== it.id || c.mode !== "inside") continue;
      const dx = c.x - it.x, dz = c.z - it.z, d = Math.hypot(dx, dz);
      if (d < 0.3 || d >= bd || (dx * fx + dz * fz) / d < 0.3) continue;
      bd = d;
      best = { x: c.x, z: c.z };
    }
    const t = best as { x: number; z: number } | null;
    if (t) it.yaw = Math.atan2(-(t.x - it.x), -(t.z - it.z));
  }

  /** (barfight) A swing's impact frame indoors: other players in the room first, then the room's NPCs. */
  private strikeIndoor(s: SimState, wpn: { mod: AttackMod | null; wi: number; reach: number }): void {
    const b = s.brawl!;
    const it = s.interior!;
    const fx = -Math.sin(it.yaw), fz = -Math.cos(it.yaw);
    const venueId = it.id.split(":")[0];
    const venueName = this.world.features.venues.find((v) => v.id === venueId)?.name ?? null;
    const pvp = !b.strikeMiss ? this.net?.strikeIndoor(b.strikeKind, it.id, it.x, it.z, it.yaw, wpn.wi, wpn.reach) : null;
    if (pvp) {
      this.hooks?.struck({ kind: b.strikeKind, hit: true, knockedDown: false, pvp: true, victim: null, x: pvp.x, y: pvp.y, z: pvp.z, fx, fz });
      playFx(b.strikeKind === "haymaker" ? "big" : "hit", 0.55);
      this.indoor?.notice();
      this.commands.push({ type: "brawl", cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId, venueName, indoor: true, weapon: wpn.wi > 0 } });
      return;
    }
    const r = this.indoor!.attack(b.strikeKind, it.x, it.z, it.yaw, b.strikeMiss, wpn.mod);
    this.hooks?.struck({ kind: b.strikeKind, hit: r.hit, knockedDown: r.knockedDown, pvp: false, victim: r.victim, x: r.x, y: r.y, z: r.z, fx, fz });
    this.commands.push({ type: "brawl", cmd: { a: "landed", hit: r.hit, knockedDown: r.knockedDown, deer: false, venueId, venueName, indoor: true, weapon: r.hit && wpn.wi > 0 } });
  }

  /** Call after the sim steps of a frame. */
  afterStep(): void {
    const s = this.getState();
    const b = s.brawl;
    if (!b) return;
    const p = s.player;
    if (this.seq < 0) this.seq = b.strikeSeq; // fresh state / loaded save: don't replay old swings
    if (b.strikeSeq !== this.seq) {
      this.seq = b.strikeSeq;
      const wpn = this.hooks?.weapon(b.strikeKind) ?? { mod: null, wi: 0, reach: 0 };
      if (p.mode === "inside") {
        // (barfight)
        if (s.interior && this.indoor) this.strikeIndoor(s, wpn);
        return;
      }
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const pvp = !b.strikeMiss ? this.net?.strike(b.strikeKind, p.x, p.z, p.yaw, wpn.wi, wpn.reach) : null;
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
        // the run-up carries into the blow (momentum-based knockback, src/npc/fight.ts); minus the lunge itself
        const lunge = (b.strikeKind === "haymaker" ? 2.2 : b.strikeKind === "shove" ? 1.6 : 1.1) - punchBonus(s); // (profiles) Brawling: a bit more weight behind it
        this.npcs.brawl.attackerVx = Number.isFinite(p.vx) ? p.vx - fx * lunge : 0;
        this.npcs.brawl.attackerVz = Number.isFinite(p.vz) ? p.vz - fz * lunge : 0;
        const r = this.npcs.attack(b.strikeKind, p.x, p.z, p.yaw, b.strikeMiss, wpn.mod);
        this.hooks?.struck({ kind: b.strikeKind, hit: r.hit, knockedDown: r.knockedDown, pvp: false, victim: r.victim, x: r.x, y: r.y, z: r.z, fx, fz });
        const deer = r.victim?.kind === "deer";
        const v = r.hit && !deer ? this.world.venueNear(p.x, p.z, 28) : null;
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          // (bear) punching a bear (src/npc/bear.ts) is not brawling: no heat, no venue ban
          cmd: { a: "landed", hit: r.hit && r.victim?.kind !== "bear" && r.victim?.kind !== "moose", /* (moose) */ knockedDown: r.knockedDown, deer, venueId: servesDrinks ? v.id : null, venueName: servesDrinks ? v.name : null },
        });
      }
    }
    const down = b.downT > 0;
    this.wasDown = down;

    // the poliisi: driven by the wanted level (src/sim/wanted.ts, src/player/police.ts)
  }

  get down(): boolean {
    const b = this.getState().brawl;
    return (b?.downT ?? 0) > 0 || !!b?.eject; // (barfight) being carried out counts
  }

  /** (barfight) F / G / LMB may swing indoors right now (bars, clubs, restaurants). */
  get indoorOk(): boolean {
    return !!this.indoor?.canFight(this.getState());
  }
}
