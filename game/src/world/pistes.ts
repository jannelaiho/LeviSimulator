// Piste extras: coloured marker poles and evening-skiing floodlights.
import { SKIFUN_ENABLED } from "../sim/skifunFlag"; // (skifun)
import * as THREE from "three";
import { DIFFICULTY_COLOR, type WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import { GlowMap, type LightSource, haloPoints } from "./lights";
import { polylineLength, walkPolyline } from "./util";

export class PisteExtras {
  readonly group = new THREE.Group();
  readonly floodHeadMat: THREE.MeshBasicMaterial;
  markerCount = 0;
  floodCount = 0;

  constructor(hf: Heightfield, f: WorldFeatures, glow: GlowMap, lights: LightSource[]) {
    this.group.name = "piste-extras";
    const markers: { x: number; y: number; z: number; c: string }[] = [];
    const floods: { x: number; y: number; z: number; yaw: number }[] = [];

    for (const p of f.pistes) {
      if (p.type !== "downhill" || p.area || p.points.length < 2) continue;
      const len = polylineLength(p.points);
      const color = DIFFICULTY_COLOR[p.difficulty];
      walkPolyline(p.points, SKIFUN_ENABLED ? 24 : 45, 10, (x, z, dx, dz, i) => { // (skifun) was 45 m: denser edge poles stream past at speed
        const side = i % 2 ? 13 : -13;
        const mx = x - dz * side, mz = z + dx * side;
        markers.push({ x: mx, y: hf.heightAt(mx, mz), z: mz, c: color });
      });
      if (len < 200 || p.difficulty === "advanced" || p.difficulty === "expert" || p.difficulty === "freeride") continue;
      walkPolyline(p.points, 85, 30, (x, z, dx, dz, i) => {
        const side = i % 2 ? 19 : -19;
        const fx = x - dz * side, fz = z + dx * side;
        const y = hf.heightAt(fx, fz);
        // lamp head faces back towards the piste centre
        floods.push({ x: fx, y, z: fz, yaw: Math.atan2(x - fx, z - fz) });
        glow.add(x - dz * side * 0.3, z + dx * side * 0.3, 38, 0.5);
      });
    }

    // ---- marker poles (instanced, coloured per instance)
    const mGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.7, 5, 1, true).translate(0, 0.75, 0);
    const mMesh = new THREE.InstancedMesh(mGeo, new THREE.MeshLambertMaterial({ emissive: "#222222" }), markers.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    markers.forEach((k, i) => {
      m.makeTranslation(k.x, k.y, k.z);
      mMesh.setMatrixAt(i, m);
      mMesh.setColorAt(i, c.set(k.c === "#111111" ? "#1a1a1a" : k.c));
    });
    mMesh.computeBoundingSphere();
    this.markerCount = markers.length;

    // ---- floodlights: tall pole + bright head
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.2, 13, 6, 1, true).translate(0, 6.5, 0);
    const headGeo = new THREE.BoxGeometry(1.4, 0.5, 0.35).rotateX(-0.6).translate(0, 13, 0.3);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: "#5d636b" }), floods.length);
    this.floodHeadMat = new THREE.MeshBasicMaterial({ color: "#fff4dc", toneMapped: false });
    const heads = new THREE.InstancedMesh(headGeo, this.floodHeadMat, floods.length);
    const halo: number[] = [];
    const flColor = new THREE.Color("#ffe9c4");
    floods.forEach((fl, i) => {
      m.makeRotationY(fl.yaw).setPosition(fl.x, fl.y, fl.z);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const hx = fl.x + Math.sin(fl.yaw) * 0.5, hz = fl.z + Math.cos(fl.yaw) * 0.5;
      halo.push(hx, fl.y + 13, hz);
      lights.push({ x: hx + Math.sin(fl.yaw) * 6, y: fl.y + 11, z: hz + Math.cos(fl.yaw) * 6, color: flColor, intensity: 400, distance: 45 });
    });
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    this.floodCount = floods.length;
    this.group.add(mMesh, poles, heads, haloPoints(halo, "#fff0d0", 9));
  }
}
