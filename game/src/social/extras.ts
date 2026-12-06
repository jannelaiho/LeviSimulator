/**
 * (social) Wiring for the NPC extras (npcs.ts) and player-to-player giving (players.ts). main.ts: construct once
 * after registerBuiltinActions (decorates the "talk" action) and the phone, call update(dt, state, paused) per frame.
 * Debug / tests: window.__leviSocial = { npc, players } with ?debug.
 */
import type { SimState } from "../sim";
import { SOCIAL_ENABLED } from "../flags";
import { NpcSocial, type NpcSocialDeps } from "./npcs";
import { PlayerGive, type PlayerGiveDeps } from "./players";

export type SocialExtrasDeps = NpcSocialDeps & PlayerGiveDeps;

export class SocialExtras {
  readonly npc: NpcSocial;
  readonly players: PlayerGive;
  constructor(d: SocialExtrasDeps) {
    this.npc = new NpcSocial(d);
    this.players = new PlayerGive(d);
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviSocial = this;
  }
  update(dt: number, s: SimState, paused: boolean): void {
    this.npc.update(dt, s, paused);
    this.players.update();
  }
}

export function installSocialExtras(d: SocialExtrasDeps): SocialExtras | null {
  return SOCIAL_ENABLED ? new SocialExtras(d) : null;
}
