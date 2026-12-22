import type { Moose } from "../npc/moose";
import type { VehicleKind } from "../sim/driveTypes";
import { emoteFromBits } from "./emotes";

const LOUD_EMOTES = new Set([1, 3, 4, 7]);
export const EMOTE_REACH = 45;
export const isLoud = (emote: number): boolean => LOUD_EMOTES.has(emote);
export const hornReach = (kind: VehicleKind): number => (kind === "kicksled" ? 20 : 80);

const GONE = new Set<Moose["state"]>(["flee", "down", "killed"]);

interface Friend {
  readonly cur: { x: number; y: number; z: number; mode: string; flags: number; veh: number; interior: string } | null;
}

interface Deps {
  herd: { readonly list: readonly Moose[]; readonly mirrors: readonly Moose[]; noise(x: number, z: number, r: number): void };
  kinds: readonly VehicleKind[];
  send: () => void;
  sound: (kind: VehicleKind, x: number, y: number, z: number) => void;
}

/** A moose runs from noise only in the game that runs it, so noise by the other players has to reach that game. */
export class FriendNoise {
  private readonly emotes = new WeakMap<Friend, number>();

  constructor(private readonly o: Deps) {}

  /** This player sounds the horn: the others are told only when it reaches a moose. */
  honk(kind: VehicleKind, x: number, z: number): void {
    const { list, mirrors } = this.o.herd;
    const hears = (m: Moose): boolean => m.active && !GONE.has(m.state) && Math.hypot(m.x - x, m.z - z) < hornReach(kind);
    if (mirrors.some(hears) || list.some(hears)) this.o.send();
  }

  heard(from: Friend | undefined): void {
    const s = from?.cur;
    if (!s || s.interior || s.mode !== "drive") return;
    const kind = this.o.kinds[s.veh - 1];
    if (!kind) return;
    this.o.herd.noise(s.x, s.z, hornReach(kind));
    this.o.sound(kind, s.x, s.y, s.z);
  }

  watch(friends: readonly Friend[]): void {
    for (let i = 0; i < friends.length; i++) {
      const s = friends[i].cur;
      const emote = s && s.mode === "walk" && !s.interior ? emoteFromBits(s.flags) : 0;
      if (emote === (this.emotes.get(friends[i]) ?? 0)) continue;
      this.emotes.set(friends[i], emote);
      if (s && isLoud(emote)) this.o.herd.noise(s.x, s.z, EMOTE_REACH);
    }
  }
}
