/**
 * (tours) Real light sources for the safari base (world/lights.ts LightPool: the nearest few are lit): a lantern
 * on a post at each yard, and the fire at the lean-to. Added to the world's light list when TOURS_ENABLED.
 */
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { LightSource } from "../world/lights";
import { tourSites } from "./sites";

/** lantern height on its post (m), also used by the view */
export const LAMP_H = 2.62;

export function tourLights(f: WorldFeatures, heightAt: (x: number, z: number) => number): LightSource[] {
  const t = tourSites(f);
  const out: LightSource[] = [];
  for (const [x, z] of t.lamps) out.push({ x: x + 0.35, y: heightAt(x, z) + LAMP_H, z, color: new THREE.Color("#ffb469"), intensity: 42, distance: 17 });
  out.push({
    x: t.safari.fire[0],
    y: heightAt(t.safari.fire[0], t.safari.fire[1]) + 0.7,
    z: t.safari.fire[1],
    color: new THREE.Color("#ff8a3c"),
    intensity: 60,
    distance: 16,
    flicker: true,
  });
  return out;
}
