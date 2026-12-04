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

export class BrawlGlue {
  private seq = -1;
  private wasDown = false;
  private head = new THREE.Vector3();
  /** set once multiplayer is up: swings can land on other players */
  net: Net | null = null;

  /** Connect to multiplayer: hits on/from other players. */
  connectNet(net: Net): void {
    this.net = net;
    net.pow = (text, x, y, z, big) => {
      this.npcs.pow(text, x, y, z, big);
      playFx(big ? "big" : "hit", 0.45);
    };
    net.onHitByPlayer = (kind, nick, ax, az) => {
      const p = this.getState().player;
      let dx = p.x - ax, dz = p.z - az;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      const strength = kind === "haymaker" ? 2 : 1;
      const text = kind === "haymaker" ? `${nick} lands a haymaker on you. KA-BOOM.` : `${nick} sends you into the snow.`;
      this.commands.push({ type: "brawl", cmd: { a: "getHit", strength, dx, dz, by: "person", text } });
      if (kind === "shove") {
        p.vx += dx * 3;
        p.vz += dz * 3;
      }
      playFx(kind === "haymaker" ? "big" : "hit", 0.6);
    };
  }

  constructor(
    private npcs: NpcSystem,
    private world: World,
    private commands: Command[],
    private getState: () => SimState,
  ) {
    npcs.onPlayerHit = (h) => commands.push({ type: "brawl", cmd: { a: "getHit", strength: h.strength, dx: h.dx, dz: h.dz, by: h.by, text: h.text } });
    npcs.onArrest = () => {
      const s = this.getState();
      if (s.player.mode === "inside" || s.blackout) return;
      commands.push({ type: "brawl", cmd: { a: "arrested" } });
      npcs.dismissPolice();
    };
  }

  /** Swing request from input (LMB / F = punch, Shift = haymaker, RMB / G = shove). */
  swing(kind: SwingKind): void {
    const p = this.getState().player;
    if (p.mode !== "walk" && p.mode !== "ski") return;
    this.commands.push({ type: "brawl", cmd: { a: "swing", kind } });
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
      const pvp = !b.strikeMiss && p.mode !== "inside" ? this.net?.strike(b.strikeKind, p.x, p.z, p.yaw) : null;
      if (pvp) {
        this.npcs.pow(b.strikeKind === "shove" ? "SHOVE!" : b.strikeKind === "haymaker" ? "KA-BOOM!" : "POW!", pvp.x, pvp.y, pvp.z, b.strikeKind === "haymaker");
        playFx(b.strikeKind === "haymaker" ? "big" : "hit", 0.55);
        const v = this.world.venueNear(p.x, p.z, 28);
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          cmd: { a: "landed", hit: true, knockedDown: false, deer: false, venueId: servesDrinks ? v.id : null, venueName: servesDrinks ? v.name : null },
        });
      } else {
        const r = this.npcs.attack(b.strikeKind, p.x, p.z, p.yaw, b.strikeMiss);
        const deer = r.victim?.kind === "deer";
        const v = r.hit && !deer ? this.world.venueNear(p.x, p.z, 28) : null;
        const servesDrinks = v && (v.kind === "bar" || v.kind === "club" || v.kind === "restaurant");
        this.commands.push({
          type: "brawl",
          cmd: { a: "landed", hit: r.hit, knockedDown: r.knockedDown, deer, venueId: servesDrinks ? v.id : null, venueName: servesDrinks ? v.name : null },
        });
      }
    }
    // stars around the player's head while flattened
    const down = b.downT > 0;
    if (down && !this.wasDown) {
      const getHead = () => {
        const q = this.getState();
        if (!q.brawl || q.brawl.downT <= 0) return null;
        return this.head.set(q.player.x, q.player.y + 0.55, q.player.z);
      };
      const h = getHead();
      if (h) this.npcs.bubbles.say("★ ✦ ★", h, { cls: "stars", seconds: b.downT, follow: getHead });
    }
    this.wasDown = down;

    // the poliisi: driven by the wanted level (src/sim/wanted.ts, src/player/police.ts)
  }

  get down(): boolean {
    return (this.getState().brawl?.downT ?? 0) > 0;
  }
}
