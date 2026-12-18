import type { SimState } from "../sim";
import { NpcSocial, type NpcSocialDeps } from "./npcs";
import { PlayerGive, type PlayerGiveDeps } from "./players";

export type SocialExtrasDeps = NpcSocialDeps & PlayerGiveDeps;

export class SocialExtras {
  readonly npc: NpcSocial;
  readonly players: PlayerGive;
  constructor(d: SocialExtrasDeps) {
    this.npc = new NpcSocial(d);
    this.players = new PlayerGive(d);
    if (location.search.includes("debug")) Object.assign(window, { __leviSocial: this });
  }
  update(dt: number, s: SimState, paused: boolean): void {
    this.npc.update(dt, s, paused);
    this.players.update();
  }
}

export function installSocialExtras(d: SocialExtrasDeps): SocialExtras {
  return new SocialExtras(d);
}
