/**
 * Glue between the sim's brawl state (src/sim/brawl.ts) and the NPC brawl system (src/npc/fight.ts):
 * input -> swing commands, swing impact -> NPC hit resolution -> "landed" command, NPC hits -> "getHit",
 * heat -> police van -> arrest. Keeps main.ts down to a few calls.
 */
import * as THREE from "three";
import { POLICE_HEAT, type Command, type SimState, type SwingKind } from "../sim";
import type { NpcSystem } from "../npc";
import type { World } from "../types";

export class BrawlGlue {
  private seq = -1;
  private wasDown = false;
  private head = new THREE.Vector3();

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
      {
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

    // the police come for high heat and give up when it cools down
    const coming = this.npcs.policeComing;
    if (!coming && b.heat >= POLICE_HEAT && p.mode !== "inside" && !b.putka && !s.blackout) {
      this.npcs.callPolice();
      this.commands.push({ type: "brawl", cmd: { a: "police", coming: true } });
    } else if (coming && (b.heat < 25 || b.putka)) {
      this.npcs.dismissPolice();
      if (!b.putka && b.policeComing) this.commands.push({ type: "brawl", cmd: { a: "police", coming: false } });
    }
  }

  get down(): boolean {
    return (this.getState().brawl?.downT ?? 0) > 0;
  }
}
