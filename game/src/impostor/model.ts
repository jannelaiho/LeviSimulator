import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { FEAT, type Look } from "../npc/rig";

const RED = "#c8141c";
const FUR = "#f4f4f4";
const BOOT = "#16130f";
const TRAINER = "#e9edf0";
const REAL_BEARD = FEAT.BEARD | FEAT.MUSTACHE;

export function dressSanta(l: Look, fake: boolean, bulk: number): void {
  l.jacket = new THREE.Color(RED);
  l.pants = new THREE.Color(RED);
  l.hat = new THREE.Color(RED);
  l.accent = new THREE.Color(FUR);
  l.boot = new THREE.Color(fake ? TRAINER : BOOT);
  l.glove = new THREE.Color(BOOT);
  l.hatType = 0;
  l.hair = new THREE.Color(FUR);
  const feat = ((l.feat ?? 0) | FEAT.HAIR | FEAT.FUR_TRIM | FEAT.MITTEN) & ~(FEAT.BACKPACK | FEAT.BRAIDS | FEAT.PONYTAIL | FEAT.GAITER);
  l.feat = fake ? feat & ~REAL_BEARD : feat | REAL_BEARD;
  l.bulk = bulk;
  l.scale = 1.03;
}

/** The cotton beard that has slid down under the impostor's chin. */
export function slippedBeard(): THREE.Mesh {
  const g = new THREE.SphereGeometry(0.13, 10, 8).scale(1, 1.35, 0.55);
  const m = new THREE.Mesh(g, artMaterial("things", new THREE.MeshLambertMaterial({ color: FUR })));
  m.position.set(0, 1.4, -0.21);
  m.rotation.x = -0.35;
  return m;
}
