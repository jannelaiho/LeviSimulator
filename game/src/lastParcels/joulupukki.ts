import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { disposeModel, makeVehicleModel, type VehicleModel } from "../drive/models";
import { FEAT, type Look } from "../npc/rig";

export const SEAT_AHEAD_M = 0.12;
export const SEAT_Y = -0.1;
const COAT = "#8f1d1a";
const FLEECE = "#e4ddcd";

export function dressJoulupukki(l: Look): void {
  l.jacket = new THREE.Color(COAT);
  l.pants = new THREE.Color("#4b3a2c");
  l.hat = new THREE.Color(COAT);
  l.accent = new THREE.Color(FLEECE);
  l.hatType = 0;
  l.hair = new THREE.Color(FLEECE);
  l.feat = ((l.feat ?? 0) | FEAT.BEARD | FEAT.MUSTACHE | FEAT.HAIR | FEAT.FUR_TRIM | FEAT.MITTEN) & ~FEAT.BACKPACK;
  l.bulk = 1.3;
  l.scale = 1.05;
}

const mat = (color: string) => artMaterial("things", new THREE.MeshLambertMaterial({ color }));

export function parcelMesh(): THREE.Group {
  const g = new THREE.Group();
  const paper = mat("#a07a4c");
  const string = mat("#d9d2c0");
  const add = (w: number, h: number, d: number, m: THREE.Material, y: number) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.y = y;
    g.add(o);
  };
  add(0.42, 0.2, 0.3, paper, 0.1);
  add(0.43, 0.205, 0.015, string, 0.1);
  add(0.015, 0.205, 0.31, string, 0.1);
  g.visible = false;
  return g;
}

function lumpySack(): THREE.BufferGeometry {
  const profile = [
    [0.3, 0],
    [0.4, 0.12],
    [0.38, 0.34],
    [0.29, 0.55],
    [0.2, 0.68],
    [0.25, 0.8],
    [0.19, 0.74],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(profile, 12);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const bulge = 1 + 0.13 * Math.sin(a * 3 + p.getY(i) * 7) + 0.06 * Math.sin(a * 5 - p.getY(i) * 11);
    p.setXYZ(i, p.getX(i) * bulge, p.getY(i) + 0.03 * Math.sin(a * 2), p.getZ(i) * bulge * 0.85);
  }
  g.computeVertexNormals();
  return g;
}

export interface Kicksled {
  group: THREE.Group;
  sack: THREE.Object3D;
  model: VehicleModel;
}

export function kicksledWithSack(): Kicksled {
  const group = new THREE.Group();
  const model = makeVehicleModel("kicksled", "#5b4630");
  group.add(model.root);
  const sack = new THREE.Group();
  const cloth = mat("#8d7650");
  const belly = new THREE.Mesh(lumpySack(), cloth);
  belly.position.set(0, 0.06, 0.66);
  const parcel = parcelMesh();
  parcel.position.set(0.05, 0.62, 0.62);
  parcel.rotation.set(0.5, 0.4, 0.9);
  parcel.scale.setScalar(0.8);
  parcel.visible = true;
  sack.add(belly, parcel);
  group.add(sack);
  group.visible = false;
  return { group, sack, model };
}

export function freeMeshes(o: THREE.Object3D): void {
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  });
}

export function freeKicksled(k: Kicksled): void {
  disposeModel(k.model);
  freeMeshes(k.sack);
}
