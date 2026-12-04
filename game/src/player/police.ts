/**
 * Glue between the wanted level (src/sim/wanted.ts) and the poliisi on the ground (src/npc/police.ts):
 * sim state -> orders for the vans / officers, sightings -> seen(), assaults -> ★★★, plus the wanted HUD.
 * Arrests go through NpcSystem.onArrest (BrawlGlue turns that into the "arrested" brawl command).
 */
import type { SimState } from "../sim";
import { toast } from "../sim/state";
import { escalate, pursuitActive, seen, wantedOf, wantedStars } from "../sim/wanted";
import type { NpcSystem } from "../npc";
import type { PoliceOrders } from "../npc/police";
import type { World } from "../types";
import { WantedHud } from "../ui/wanted";

export class PoliceGlue {
  private hud: WantedHud;
  private orders: PoliceOrders = {
    active: false, stars: 0, phase: "none", unseen: 99, lx: 0, lz: 0, door: null, driving: false, playerDown: false, drunk: 0, handoff: null,
  };

  constructor(private npcs: NpcSystem, private world: World, private getState: () => SimState, hudRoot: HTMLElement) {
    this.hud = new WantedHud(hudRoot);
    npcs.police.onSeen = (x, z) => {
      const s = this.getState();
      if (pursuitActive(s)) seen(s, x, z);
    };
    npcs.police.onGrab = () => {
      const s = this.getState();
      if (s.brawl?.putka || s.blackout) return;
      toast(s, "A poliisi grabs your arm: \"KIINNI!\" Wriggle free — sprint or shove — or you're booked.", "bad");
    };
    npcs.police.onAssault = () => {
      const s = this.getState();
      if (s.brawl?.putka || s.blackout) return;
      escalate(s, "Assaulted a poliisi officer", "★★★ You hit a POLIISI. They radio for backup. \"Tarvitaan lisää partioita!\"");
    };
  }

  /** Call every frame before npcs.update(). */
  frame(playing: boolean): void {
    const s = this.getState();
    const p = s.player;
    const active = pursuitActive(s);
    const q = (s as SimState & { wanted?: unknown }).wanted ? wantedOf(s) : null;
    const o = this.orders;
    o.active = active && !s.blackout && !s.brawl?.putka;
    o.stars = wantedStars(s);
    o.phase = q ? q.phase : "none";
    o.unseen = q ? q.unseen : 99;
    o.lx = q ? q.lx : p.x;
    o.lz = q ? q.lz : p.z;
    o.driving = p.mode === "drive";
    o.playerDown = (s.brawl?.downT ?? 0) > 0 || p.mode === "crashed";
    o.drunk = s.stats.intox / 100;
    o.talk = !!q?.talk && !o.driving;
    o.door = null;
    if (p.mode === "inside") {
      const id = p.venueId ?? s.interior?.id.split(":")[0] ?? null;
      const v = id ? this.world.features.venues.find((x) => x.id === id) : null;
      if (v) o.door = { x: v.door[0], z: v.door[1] };
      else o.door = { x: q?.lx ?? p.x, z: q?.lz ?? p.z };
    }
    o.handoff = null;
    if (q && q.handoff) {
      o.handoff = q.handoff;
      q.handoff = null;
    }
    this.npcs.police.setOrders(o);
    this.hud.update(s, playing);
  }
}
