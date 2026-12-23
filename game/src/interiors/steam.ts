import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { InteriorLayout } from "./layoutTypes";

const COUNT = 70;
const REACH = 1.6;
const BASE_Y = 0.9;
const RISE = 1.5;
const WALL_GAP = 0.15;

interface SteamPlace {
  x: number;
  z: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  rise: number;
}

export function inSaunaRoom(lay: Pick<InteriorLayout, "rooms">, x: number, z: number): boolean {
  for (const r of lay.rooms) if (r.name === "Sauna") return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  return false;
}

/** The public sauna undresses people everywhere, from its changing room to the ice hole; a cabin only in its sauna room. */
export const undressedAt = (lay: Pick<InteriorLayout, "kind" | "rooms">, x: number, z: number): boolean => lay.kind === "sauna" || inSaunaRoom(lay, x, z);

/** Where löyly rises in this place, and the walls it stays inside; null where there is no sauna with a stove. */
export function steamPlace(lay: Pick<InteriorLayout, "props" | "rooms">): SteamPlace | null {
  const kiuas = lay.props.find((p) => p.t === "kiuas");
  const room = lay.rooms.find((r) => r.name === "Sauna");
  if (!kiuas || !room) return null;
  const { x0, x1, z0, z1, h } = room;
  return {
    x: kiuas.x,
    z: kiuas.z,
    x0: x0 + WALL_GAP,
    x1: x1 - WALL_GAP,
    z0: z0 + WALL_GAP,
    z1: z1 - WALL_GAP,
    rise: Math.min(RISE, h - BASE_Y),
  };
}

export const turnBack = (v: number, lo: number, hi: number): number => {
  const inside = v < lo ? 2 * lo - v : v > hi ? 2 * hi - v : v;
  return Math.max(lo, Math.min(hi, inside));
};

export function makeSteam(lay: InteriorLayout): THREE.Points | null {
  const place = steamPlace(lay);
  if (!place) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const cg = cv.getContext("2d")!;
  const grd = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,0.8)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  cg.fillStyle = grd;
  cg.fillRect(0, 0, 64, 64);
  const m = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 1.4, transparent: true, opacity: 0, depthWrite: false, color: "#f0ece4" });
  artMaterial("roomMist", m);
  const steam = new THREE.Points(g, m);
  steam.userData = { place, seeds: Array.from({ length: COUNT }, () => [Math.random(), Math.random(), Math.random()]) };
  steam.frustumCulled = false;
  return steam;
}

export function steamFog(fog: THREE.Fog, strength: number): void {
  fog.color.set("#d8ccbc");
  fog.near = 0.5 + (1 - strength) * 500;
  fog.far = 7 + (1 - strength) * 1000;
}

export function driftSteam(steam: THREE.Points, t: number): void {
  const pos = steam.geometry.getAttribute("position") as THREE.BufferAttribute;
  const { place: p, seeds } = steam.userData as { place: SteamPlace; seeds: number[][] };
  for (let i = 0; i < COUNT; i++) {
    const [r1, r2, r3] = seeds[i];
    const life = (t * (0.35 + r1 * 0.3) + r2) % 1;
    const x = p.x + Math.cos(r3 * 6.28 + t) * life * REACH;
    const z = p.z + Math.sin(r3 * 6.28 + t) * life * REACH;
    pos.setXYZ(i, turnBack(x, p.x0, p.x1), BASE_Y + life * p.rise, turnBack(z, p.z0, p.z1));
  }
  pos.needsUpdate = true;
}
