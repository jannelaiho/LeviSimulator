/**
 * What a dropped thing looks like lying in the snow: the same models the game already draws for held weapons and
 * guns (src/player/weaponView.ts), found pocket things (src/loot/models.ts), drinks and skis (src/player/propModels.ts),
 * plus a cigarette pack. One template per kind, made on first sight; each item on the ground is a clone, which shares
 * the template's geometries and materials. Nothing here runs per frame; templates are never disposed (they are few).
 */
import * as THREE from "three";
import { GUN_IDS, weaponAt } from "../combat/weapons";
import { POCKET_IDS } from "../loot/defs";
import { pocketModel } from "../loot/models";
import { drinkModel, skiModel } from "../player/propModels";
import { weaponModel } from "../player/weaponView";
import { STOLEN_MODELS } from "../sim/vehicle";
import { CODE_CIGS, CODE_DRINK, CODE_GUN, CODE_POCKET, CODE_SKIS, CODE_WEAPON, DROP_DRINKS } from "./proto";
import type { DropThing } from "./sim";

const templates = new Map<number, THREE.Object3D>();

/** a weapon / gun as it rests on the ground (the same poses as weaponView.ts restAt) */
function weaponRest(id: Parameters<typeof weaponModel>[0]): THREE.Object3D {
  const m = weaponModel(id);
  const outer = new THREE.Group();
  if (m.rest === "lean") {
    // a long thing dropped, not stuck in a bank: it lies along the snow
    m.obj.rotation.x = Math.PI / 2;
    m.obj.position.y = 0.03;
  } else if (m.rest === "flat") {
    m.obj.rotation.x = Math.PI / 2;
    m.obj.position.y = 0.05;
  }
  outer.add(m.obj);
  return outer;
}

let packGeo: THREE.BoxGeometry | null = null;
let packMat: THREE.Material | null = null;
let bandMat: THREE.Material | null = null;
function cigPack(): THREE.Object3D {
  packGeo ??= new THREE.BoxGeometry(0.056, 0.022, 0.088);
  packMat ??= new THREE.MeshLambertMaterial({ color: "#e9e4d8" });
  bandMat ??= new THREE.MeshLambertMaterial({ color: "#1c3f7a" });
  const g = new THREE.Group();
  const box = new THREE.Mesh(packGeo, packMat);
  box.position.y = 0.011;
  const band = new THREE.Mesh(packGeo, bandMat);
  band.scale.set(1.02, 1.05, 0.35);
  band.position.set(0, 0.011, -0.025);
  g.add(box, band);
  return g;
}

function template(code: number): THREE.Object3D {
  let t = templates.get(code);
  if (t) return t;
  const cat = Math.floor(code / 100) * 100,
    i = code - cat;
  if (cat === CODE_WEAPON) t = weaponRest(weaponAt(i) ?? "pole");
  else if (cat === CODE_GUN) t = weaponRest(GUN_IDS[i] ?? "rifle");
  else if (cat === CODE_POCKET) t = pocketModel(POCKET_IDS[i] ?? "thermos");
  else t = cigPack();
  templates.set(code, t);
  return t;
}

/** A new object for the thing at the origin, facing +z before its yaw: skis lie flat, the rest sit on the snow. */
export function dropModel(t: DropThing): THREE.Object3D {
  const cat = Math.floor(t.code / 100) * 100;
  // drinks show how full they are and skis their kind: both are built from shared, cached geometry already
  if (cat === CODE_DRINK) return drinkModel(DROP_DRINKS[t.code - cat] ?? "beer", t.a, t.b);
  if (cat === CODE_SKIS) return skiModel((STOLEN_MODELS[t.b] ?? STOLEN_MODELS[0]).kind);
  if (cat === CODE_CIGS) return template(CODE_CIGS).clone();
  return template(t.code).clone();
}
