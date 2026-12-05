/** (fight2) Fight sounds by where a blow landed (src/audio/sfx.ts "punch" / "thump" / "block" / "grunt"). */
import { audio } from "../audio";
import type { Zone } from "./moves";

type P = { x: number; y: number; z: number } | null;

/** A blow lands: head = sharp smack, body = dull thud through the jacket, leg = a slap on the thigh; blocked = forearms. */
export function impactSfx(pos: P, zone: Zone, strength: number, blocked = false, grunt = true): void {
  const j = 0.92 + Math.random() * 0.16;
  if (blocked) {
    audio.play("block", pos, { gain: 0.8, pitch: j });
    return;
  }
  const g = Math.min(1, 0.55 + strength * 0.15);
  if (zone === "head") audio.play("punch", pos, { gain: g, pitch: 1.1 * j });
  else if (zone === "body") audio.play("thump", pos, { gain: g, pitch: 1.15 * j });
  else audio.play("punch", pos, { gain: g * 0.8, pitch: 0.75 * j });
  if (grunt && Math.random() < 0.75) audio.play("grunt", pos, { gain: 0.6, pitch: 0.95 + Math.random() * 0.25, variant: 1, delay: 0.03 });
}

/** The effort of a big swing / a kick (a short "hnh!"). */
export function effortSfx(pos: P): void {
  if (Math.random() < 0.6) audio.play("grunt", pos, { gain: 0.45, pitch: 0.95 + Math.random() * 0.25, variant: 0 });
}
