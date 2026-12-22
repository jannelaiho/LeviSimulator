import { clamp, rand, toast } from "../sim/state";
import type { SimState } from "../sim/types";

export const SOUP_S = 420;
export const PUSH_S = 1.3;
const FIRST_S = 3;
const GAP_S = 7;
const GAP_MORE_S = 6;
const HELD_S = 1;
const PUSH_MPS2 = 3;
const MIN_MPS = 1.5;
/** full strength up to the first speed, nothing from the second: the soup helps on easy slopes and wins no speed record */
const FADE_FROM_MPS = 13;
const FADE_TO_MPS = 20;

/** `held` is set by the feature: true while the player takes part in a contest. `gained` is all the speed the soup has added, in m/s. */
export const soupSim: { held: ((s: SimState) => boolean) | null; gained: number } = { held: null, gained: 0 };

const AGAIN = "Second bowl. The peas are not stronger, only later. ";

/** Returns what to say before the item's own line. */
export function eatSoup(s: SimState): string {
  const again = !!s.soup;
  if (s.soup) s.soup.left = SOUP_S;
  else s.soup = { left: SOUP_S, next: FIRST_S, push: 0, pushes: 0 };
  return again ? AGAIN : "";
}

export function tickSoup(s: SimState, dt: number): void {
  const soup = s.soup;
  if (!soup) return;
  soup.left -= dt;
  if (soup.left <= 0) {
    s.soup = undefined;
    return;
  }
  const p = s.player;
  const skiing = p.mode === "ski" && s.stats.hasSkis && !s.stats.xcSkis && !p.butt && p.grounded;
  const v = skiing ? Math.hypot(p.vx, p.vy, p.vz) : 0;
  if (soup.push > 0) {
    soup.push -= dt;
    if (soupSim.held?.(s)) soup.push = 0;
    if (soup.push <= 0 || v < MIN_MPS || p.plough) return;
    const more = PUSH_MPS2 * clamp((FADE_TO_MPS - v) / (FADE_TO_MPS - FADE_FROM_MPS), 0, 1) * dt;
    const k = 1 + more / v;
    soupSim.gained += more;
    p.vx *= k;
    p.vy *= k;
    p.vz *= k;
    return;
  }
  if (v < MIN_MPS) return;
  soup.next -= dt;
  if (soup.next > 0) return;
  if (soupSim.held?.(s)) {
    soup.next = HELD_S;
    return;
  }
  soup.next = GAP_S + rand(s) * GAP_MORE_S;
  soup.push = PUSH_S;
  soup.pushes++;
  if (soup.pushes === 1) toast(s, "Something gives you a push from behind. There is nobody behind you.", "good");
}
