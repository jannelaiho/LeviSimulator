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
import type { Command } from "../sim/types";
import type { Pose } from "../npc/rig";
import { CUFF_EMOTE, cuffPose, emoteToBits } from "./emotes";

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

  private commands: Command[] | null = null;
  /** (police) cuffed since (performance.now() s), for the pose; null = not cuffed */
  private cuffT0: number | null = null;
  private goneCd = 0;

  /**
   * (police) Hook up the rest once main.ts has them: commands (drop the departing drive van / tow impounded cars
   * once out of sight), the avatar (cuffed pose while being booked) and the wire (other players see the cuffs).
   */
  attach(o: { commands: Command[]; avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null }; net: { emoteBits?: () => number } }): void {
    this.commands = o.commands;
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => (this.cuffT0 !== null && mode === "walk" ? cuffPose(t, performance.now() / 1000 - this.cuffT0) : prevEm?.(t, mode, time) ?? null);
    const prevBits = o.net.emoteBits;
    o.net.emoteBits = () => (this.cuffT0 !== null ? emoteToBits(CUFF_EMOTE) : prevBits?.() ?? 0);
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
    // (police) the drive-pursuit van is handling it (a stop in progress, or right there after you got out):
    // the on-foot force stands down instead of sending a second van
    const dpo = s.drive?.police ?? null;
    o.driving = p.mode === "drive" || (!!dpo && (dpo.phase === "stop" || (dpo.phase === "chase" && Math.hypot(dpo.x - p.x, dpo.z - p.z) < 35)));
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
    // (police) the booking, the roadside stop and the drive-pursuit van (render side shows them)
    const b = q?.bust ?? null;
    o.bust = b ? { stage: b.stage, t: b.t, tx: b.tx, tz: b.tz, fine: b.fine, gun: !!b.gun, drunk: s.stats.intox >= 45 } : null;
    const cuffed = !!b && b.stage !== "release" && p.mode === "walk";
    if (cuffed && this.cuffT0 === null) this.cuffT0 = performance.now() / 1000;
    else if (!cuffed) this.cuffT0 = null;
    const d = s.drive;
    const dp = d?.police ?? null;
    o.dvan = dp ? { x: dp.x, z: dp.z, yaw: dp.yaw, phase: dp.phase } : null;
    const sq = dp?.seq ?? null;
    o.stop = dp && sq ? { stage: sq.stage, t: sq.t, walk: sq.walk, cx: sq.carX, cz: sq.carZ, cyaw: sq.carYaw, impound: sq.impound >= 0, drunk: s.stats.intox >= 15 } : null;
    this.npcs.police.setOrders(o);
    this.hud.update(s, playing);
    // (police) nothing police-related is removed in view: the departing van / impounded cars go once out of sight
    this.goneCd -= 1 / 60;
    if (this.commands && d && this.goneCd <= 0) {
      this.goneCd = 0.5;
      const pol = this.npcs.police;
      if (dp && dp.phase === "leave" && dp.t > 2 && pol.unseenAt(dp.x, this.world.heightAt(dp.x, dp.z), dp.z, 70)) this.commands.push({ type: "drive", cmd: { a: "policeGone" } });
      for (const v of d.vehicles) {
        if (v.impounded && v.id !== d.current && Math.hypot(v.x - p.x, v.z - p.z) > 40 && pol.unseenAt(v.x, this.world.heightAt(v.x, v.z), v.z, 80)) this.commands.push({ type: "drive", cmd: { a: "towed", id: v.id } });
      }
    }
  }
}
