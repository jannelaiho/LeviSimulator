import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { StandIn } from "../events/standIn";
import type { AppContext } from "../features/context";
import { FEAT, type Look } from "../npc/rig";

/** The features turn their person's +z to the player. */
const FACES_BACK = Math.PI;

export function person(ctx: AppContext, key: string, dress?: (l: Look) => void, outfit: "street" | "local" | "ski" | "kid" = "street"): StandIn {
  const p = new StandIn(ctx.npcs, { key, outfit, tweak: dress, turn: FACES_BACK });
  ctx.scene.add(p.at);
  ctx.onDispose(() => {
    ctx.scene.remove(p.at);
    p.at.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    p.dispose();
  });
  return p;
}

export function dressTourist(l: Look): void {
  l.jacket = new THREE.Color("#2f7d6b");
  l.hat = new THREE.Color("#d94f3a");
  l.hatType = 0;
  l.feat = (l.feat ?? 0) & ~FEAT.BACKPACK;
}

export function suitcase(): THREE.Group {
  const g = new THREE.Group();
  const shell = artMaterial("things", new THREE.MeshLambertMaterial({ color: "#3a3f8f" }));
  const metal = artMaterial("things", new THREE.MeshLambertMaterial({ color: "#8d949c" }));
  const add = (w: number, h: number, d: number, x: number, y: number, m: THREE.Material) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x, y, 0);
    o.castShadow = true;
    g.add(o);
  };
  add(0.4, 0.56, 0.22, 0, 0.34, shell);
  for (const x of [-0.12, 0.12]) add(0.02, 0.36, 0.02, x, 0.8, metal);
  add(0.26, 0.03, 0.03, 0, 0.98, metal);
  for (const x of [-0.15, 0.15]) add(0.05, 0.06, 0.16, x, 0.03, metal);
  g.position.set(0.48, 0, 0.05);
  return g;
}
