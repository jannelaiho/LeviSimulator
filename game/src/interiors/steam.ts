import * as THREE from "three";
import { artMaterial } from "../art/hooks";

const COUNT = 70;

export function makeSteam(kiuas: { x: number; z: number }): THREE.Points {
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
  steam.userData = { x: kiuas.x - 0.9, z: kiuas.z + 0.2, seeds: Array.from({ length: COUNT }, () => [Math.random(), Math.random(), Math.random()]) };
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
  const u = steam.userData as { x: number; z: number; seeds: number[][] };
  for (let i = 0; i < COUNT; i++) {
    const [r1, r2, r3] = u.seeds[i];
    const life = (t * (0.35 + r1 * 0.3) + r2) % 1;
    pos.setXYZ(i, u.x + Math.cos(r3 * 6.28 + t) * life * 1.6, 0.9 + life * 1.5, u.z + Math.sin(r3 * 6.28 + t) * life * 1.6);
  }
  pos.needsUpdate = true;
}
