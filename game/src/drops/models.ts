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

/** small things are drawn a little larger than life so they read on the snow at a few metres, not huge */
const SCALE = 1.3;

let patchGeo: THREE.PlaneGeometry | null = null;
let patchMat: THREE.Material | null = null;
/** where the thing pressed into the snow: a soft dark oval under it (one shared plane, a 32 px gradient) */
function patch(): THREE.Mesh {
  if (!patchGeo) {
    patchGeo = new THREE.PlaneGeometry(1, 1);
    patchGeo.rotateX(-Math.PI / 2);
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(16, 16, 2, 16, 16, 16);
    r.addColorStop(0, "#fff");
    r.addColorStop(0.55, "rgba(255,255,255,0.55)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    patchMat = new THREE.MeshLambertMaterial({
      color: "#56627a",
      transparent: true,
      opacity: 0.5,
      alphaMap: tex,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }
  const m = new THREE.Mesh(patchGeo, patchMat!);
  m.renderOrder = -1;
  return m;
}

/** footprint (x, z extent in m) of each kind's model, measured once */
const footprints = new Map<number, [number, number]>();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();

/**
 * A new object for the thing at the origin, facing +z before its yaw: lying on the snow with a pressed patch
 * under it (withPatch; low graphics goes without). Skis lie flat; the rest at a modest scale-up.
 */
export function dropModel(t: DropThing, withPatch = true): THREE.Object3D {
  const cat = Math.floor(t.code / 100) * 100;
  // drinks show how full they are and skis their kind: both are built from shared, cached geometry already
  let inner: THREE.Object3D;
  if (cat === CODE_DRINK) inner = drinkModel(DROP_DRINKS[t.code - cat] ?? "beer", t.a, t.b);
  else if (cat === CODE_SKIS) inner = skiModel((STOLEN_MODELS[t.b] ?? STOLEN_MODELS[0]).kind);
  else {
    inner = template(cat === CODE_CIGS ? CODE_CIGS : t.code).clone();
    inner.scale.setScalar(SCALE);
  }
  const g = new THREE.Group();
  if (!withPatch) {
    g.add(inner);
    return g;
  }
  const key = t.code * 16 + (cat === CODE_SKIS ? t.b : 0);
  let fp = footprints.get(key);
  if (!fp) {
    inner.updateMatrixWorld(true);
    _box.setFromObject(inner).getSize(_size);
    fp = [Math.max(0.12, _size.x * 1.25 + 0.1), Math.max(0.12, _size.z * 1.25 + 0.1)];
    footprints.set(key, fp);
  }
  const p = patch();
  p.scale.set(fp[0], 1, fp[1]);
  p.position.y = 0.012;
  g.add(p, inner);
  return g;
}
