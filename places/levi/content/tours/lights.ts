import * as THREE from "three";
import type { WorldFeatures } from "../../../../game/src/types";
import type { LightSource } from "../../../../game/src/world/lights";
import { tourSites } from "./sites";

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
