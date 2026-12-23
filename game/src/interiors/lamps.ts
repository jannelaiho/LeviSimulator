import type * as THREE from "three";
import { artValue } from "../art/hooks";
import type { BuiltInterior } from "./buildTypes";
import { strobeLevel } from "./clubFx";

const FIXED_BEAT = artValue("lampBeat", null);

/** One frame of a room's flickering, pulsing and sweeping lamps. `house` below 1 dims the light show at closing time, `pace` below 1 slows it. */
export function lampFrame(lights: BuiltInterior["lights"], time: number, frame: number, music: number, bar: number, house: number, pace = 1): void {
  const t = time * pace;
  const dt = frame * pace;
  const beat = FIXED_BEAT ?? music;
  for (const L of lights) {
    if (L.fx === "flicker") L.light.intensity = L.base * (0.8 + 0.12 * Math.sin(t * 13 + L.phase) + 0.08 * Math.sin(t * 31 + L.phase * 2));
    else if (L.fx === "disco") {
      L.light.color.setHSL((t * 0.15 + L.phase) % 1, 1, 0.55);
      L.light.intensity = L.base * (0.5 + 0.7 * beat);
      L.light.position.x += Math.sin(t * 0.9 + L.phase) * dt * 1.5;
    } else if (L.fx === "pulse") L.light.intensity = L.base * (0.3 + 0.9 * beat);
    else if (L.fx === "strobe") L.light.intensity = L.base * (0.03 + strobeLevel(bar, beat)) * house;
    else if (L.fx === "sweep") {
      const o = (L.light.userData.home ??= L.light.position.clone()) as THREE.Vector3;
      L.light.position.set(o.x + Math.sin(t * 0.7 + L.phase) * 3, o.y, o.z + Math.cos(t * 0.53 + L.phase) * 2.2);
      L.light.intensity = L.base * (0.35 + 0.8 * beat) * house;
    }
    if (house < 1 && (L.fx === "disco" || L.fx === "pulse")) L.light.intensity *= house;
  }
}
