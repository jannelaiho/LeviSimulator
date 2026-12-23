import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { mergeOrThrow, prep } from "../npc/animalRig";
import { FEAT, type Look } from "../npc/rig";

const RED = "#c8141c";
const FUR = "#f4f4f4";
const BOOT = "#16130f";
const TRAINER = "#e9edf0";
const BRASS = "#d8a93a";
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
  const feat =
    ((l.feat ?? 0) | FEAT.HAIR | FEAT.FUR_TRIM | FEAT.MITTEN) & ~(FEAT.BACKPACK | FEAT.BRAIDS | FEAT.PONYTAIL | FEAT.GAITER | FEAT.REFLECT | FEAT.STRIPE);
  l.feat = fake ? feat & ~REAL_BEARD : feat | REAL_BEARD;
  l.bulk = bulk;
  l.scale = 1.03;
}

/** What a rented suit adds to the clothes: the coat's skirt with its fur, a belt, a big beard. The impostor's has slid off his chin. */
export function costume(fake: boolean, bulk: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const ring = (top: number, bottom: number, tall: number, y: number, color: string) =>
    parts.push(prep(new THREE.CylinderGeometry(top * bulk, bottom * bulk, tall, 14, 1).scale(1, 1, 0.8).translate(0, y, 0), color));
  ring(0.235, 0.29, 0.36, 0.8, RED);
  ring(0.3, 0.3, 0.07, 0.61, FUR);
  ring(0.25, 0.25, 0.07, 0.96, BOOT);
  parts.push(prep(new THREE.BoxGeometry(0.1, 0.09, 0.02).translate(0, 0.96, -0.21 * bulk), BRASS));
  const beard = new THREE.ConeGeometry(0.115, 0.34, 9).rotateX(Math.PI).scale(1, 1, 0.55);
  beard.translate(0, fake ? 1.28 : 1.4, fake ? -0.2 * bulk : -0.17 * bulk);
  parts.push(prep(beard, FUR));
  return mergeOrThrow(parts, "santa costume");
}

export const costumeMaterial = (): THREE.Material => artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
