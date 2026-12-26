import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { GeoBag, MatClass } from "./geo";
import type { Rand } from "./layout";
import type { InteriorLayout, Prop } from "./layoutTypes";
import type { Animator } from "./buildTypes";
import type { Panes } from "./windowView";
import { surfaceMaterial } from "./surfaces";

export const shade = (c: string, k: number) => "#" + new THREE.Color(c).multiplyScalar(k).getHexString();

let sharedMats: Record<MatClass, THREE.MeshLambertMaterial | THREE.MeshBasicMaterial> | null = null;
export function mats(): Record<MatClass, THREE.Material> {
  if (!sharedMats) {
    sharedMats = {
      solid: surfaceMaterial(),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false }),
      shade: new THREE.MeshBasicMaterial({
        color: "#000000",
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      additive: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    };
    artMaterial("room", sharedMats);
  }
  return sharedMats;
}

export interface Ctx {
  b: GeoBag;
  panes: Panes;
  root: THREE.Group;
  anims: Animator[];
  r: Rand;
  lay: InteriorLayout;
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

export function plane(
  c: Pick<Ctx, "root" | "textures" | "materials" | "geos">,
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
  artMaterial("roomSign", m);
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
