/**
 * Debug view of the interaction spots (src/world/spots.ts) for tests and screenshots: window.__levi.spots lists them,
 * gives where to stand at one, and outlines every outdoor zone on the ground. Published only in dev builds and with
 * ?debug; nothing is built until show() is called.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { interactionSpots, outdoorCounter, scratchSpot, spotStand, type InteractionSpot, type SpotKind } from "./spots";
import { takenSpots } from "./takenSpots";

const COLOURS: Record<SpotKind, string> = {
  lift: "#20c060",
  booth: "#ff9a20",
  hut: "#20a0ff",
  shack: "#20a0ff",
  kiosk: "#20a0ff",
  stand: "#ff4040",
  counter: "#ffd020",
  machine: "#d040ff",
  board: "#ffffff",
};

export interface SpotsDebug {
  /** every spot registered so far */
  all(): readonly InteractionSpot[];
  get(id: string): InteractionSpot | null;
  /** where to stand to use a spot, `d` m out from its face */
  stand(id: string, d?: number): { x: number; z: number; yaw: number } | null;
  /** the customer side of an outdoor bar counter whose bartender's post is (x, z), facing yaw (src/player/shotski.ts) */
  outdoorBar(x: number, z: number, yaw: number): InteractionSpot;
  /** the ground kept by things placed by rule (decorations, kiosks, huts), flat [x, z, r, …] */
  taken(): readonly number[];
  /** outline the outdoor zones on the ground (and a post at each face's middle), or take them away */
  show(on: boolean): void;
}

export default defineFeature("spots", {
  mount(ctx) {
    if (!ctx.debugOn) return;
    let drawn: THREE.LineSegments | null = null;
    const handle: SpotsDebug = {
      all: () => interactionSpots.all(),
      get: (id) => interactionSpots.get(id),
      stand: (id, d) => {
        const sp = interactionSpots.get(id);
        return sp ? spotStand(sp, d) : null;
      },
      outdoorBar: (x, z, yaw) => outdoorCounter(scratchSpot("counter"), x, z, yaw),
      taken: () => takenSpots(),
      show(on) {
        if (drawn) {
          ctx.scene.remove(drawn);
          drawn.geometry.dispose();
          (drawn.material as THREE.Material).dispose();
          drawn = null;
        }
        if (!on) return;
        const pos: number[] = [];
        const col: number[] = [];
        const c = new THREE.Color();
        const h = (x: number, z: number) => ctx.world.heightAt(x, z) + 0.12;
        for (const sp of interactionSpots.all()) {
          if (sp.room) continue;
          c.set(COLOURS[sp.kind]);
          const tx = -sp.nz,
            tz = sp.nx;
          const corner = (a: number, s: number): [number, number] => [sp.x + sp.nx * a + tx * s * sp.half, sp.z + sp.nz * a + tz * s * sp.half];
          const ring = [corner(-sp.back, -1), corner(sp.depth, -1), corner(sp.depth, 1), corner(-sp.back, 1)];
          // the outline, drawn in short pieces so it follows the ground
          for (let k = 0; k < 4; k++) {
            const [ax, az] = ring[k],
              [bx, bz] = ring[(k + 1) % 4];
            const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
            for (let i = 0; i < n; i++) {
              const x0 = ax + ((bx - ax) * i) / n,
                z0 = az + ((bz - az) * i) / n,
                x1 = ax + ((bx - ax) * (i + 1)) / n,
                z1 = az + ((bz - az) * (i + 1)) / n;
              pos.push(x0, h(x0, z0), z0, x1, h(x1, z1), z1);
              col.push(c.r, c.g, c.b, c.r, c.g, c.b);
            }
          }
          // the face's middle: a post
          pos.push(sp.x, h(sp.x, sp.z), sp.z, sp.x, h(sp.x, sp.z) + 2.5, sp.z);
          col.push(c.r, c.g, c.b, c.r, c.g, c.b);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
        drawn = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
        drawn.renderOrder = 999;
        drawn.frustumCulled = false;
        ctx.scene.add(drawn);
      },
    };
    ctx.debug("spots", handle);
  },
});
