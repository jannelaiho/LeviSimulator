// Materials, colour and placement helpers shared by build.ts and the venue prop files, kept apart so they need
// not import build.ts. build.ts re-exports them.
import * as THREE from "three";
import type { GeoBag, MatClass } from "./geo";
import type { Rand, InteriorLayout, Prop } from "./layout";
import type { Animator } from "./build";

export const shade = (c: string, k: number) => "#" + new THREE.Color(c).multiplyScalar(k).getHexString();

let sharedMats: Record<MatClass, THREE.Material> | null = null;
export function mats(): Record<MatClass, THREE.Material> {
  if (!sharedMats) {
    sharedMats = {
      solid: new THREE.MeshLambertMaterial({ vertexColors: true }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false }),
      additive: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    };
  }
  return sharedMats;
}

export interface Ctx {
  b: GeoBag;
  root: THREE.Group;
  anims: Animator[];
  r: Rand;
  lay: InteriorLayout;
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

export function plane(
  c: Ctx,
  map: THREE.Texture,
  x: number,
  y: number,
  z: number,
  yaw: number,
  w: number,
  h: number,
  opts: { transparent?: boolean; additive?: boolean; lit?: boolean } = {},
): THREE.Mesh {
  const g = new THREE.PlaneGeometry(w, h);
  const m = opts.lit
    ? new THREE.MeshLambertMaterial({ map, transparent: !!opts.transparent })
    : new THREE.MeshBasicMaterial({
        map,
        transparent: !!opts.transparent || !!opts.additive,
        depthWrite: !opts.additive && !opts.transparent,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw + Math.PI;
  c.root.add(mesh);
  c.textures.push(map);
  c.materials.push(m);
  c.geos.push(g);
  return mesh;
}
export function wpos(p: Prop, lx: number, lz: number): [number, number] {
  const yaw = p.yaw ?? 0;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}
