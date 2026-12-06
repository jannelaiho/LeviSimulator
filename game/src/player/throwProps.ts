/**
 * (throw) What can be thrown and how it flies: per-item mass, throw speed, drag, bounce, two-handed or not,
 * plus a mesh for it centred on its middle (the tumbling body's centre of mass). Shared by the throw system
 * (src/player/throwables.ts) and the weapons lying about after a throw (src/player/crime.ts syncWorld draws
 * a GroundWeapon with a saved pose `q` through placeThrown). No sim state, no DOM.
 */
import * as THREE from "three";
import { WEAPONS, isGun, weaponAt, weaponIndex, type WeaponId } from "../combat/weapons"; // (loot) weaponAt
import { LOOT_THROW } from "../loot/defs"; // (loot)
import { weaponModel } from "./weaponView";

/** Improvised weapons (not guns) plus the drink in your hand: a glass (breaks) or a can (doesn't). */
export type ThrowKind = WeaponId | "glass" | "can";

export interface ThrowDef {
  /** kg */
  mass: number;
  /** launch speed (m/s) for a tap … a full charge */
  vmin: number;
  vmax: number;
  /** quadratic air drag k (1/m): a = -k |v| v */
  drag: number;
  /** bounce (restitution) on hard ground / walls; snow takes most of it */
  bounce: number;
  /** sliding friction */
  mu: number;
  /** held over the head in both hands (overhead throw) vs. one-hand toss */
  big: boolean;
  /** launch elevation (rad) without a target */
  elev: number;
  /** tumble rate (rad/s) at full speed */
  spin: number;
  /** seconds for a full charge */
  charge: number;
  /** breaks on impact: glass shatters on hard things / people, a snowball bursts on anything */
  breaks?: "glass" | "snow";
  /** impact sound family */
  snd: "wood" | "metal" | "plastic" | "soft" | "glass" | "can" | "snow";
}

export const THROW: Record<ThrowKind, ThrowDef> = {
  chair: { mass: 5.5, vmin: 4.5, vmax: 9.5, drag: 0.025, bounce: 0.3, mu: 0.55, big: true, elev: 0.42, spin: 5, charge: 1.0, snd: "wood" },
  sign: { mass: 4, vmin: 5, vmax: 10.5, drag: 0.03, bounce: 0.25, mu: 0.5, big: true, elev: 0.38, spin: 6, charge: 1.0, snd: "metal" },
  ski: { mass: 1.8, vmin: 7, vmax: 15, drag: 0.012, bounce: 0.3, mu: 0.25, big: true, elev: 0.35, spin: 7, charge: 0.85, snd: "plastic" },
  shovel: { mass: 1.6, vmin: 7, vmax: 14, drag: 0.02, bounce: 0.3, mu: 0.45, big: true, elev: 0.38, spin: 7, charge: 0.85, snd: "metal" },
  pole: { mass: 0.35, vmin: 9, vmax: 20, drag: 0.006, bounce: 0.35, mu: 0.4, big: false, elev: 0.3, spin: 3, charge: 0.7, snd: "metal" },
  fish: { mass: 1.2, vmin: 8, vmax: 16, drag: 0.012, bounce: 0.15, mu: 0.6, big: false, elev: 0.34, spin: 8, charge: 0.7, snd: "soft" },
  chicken: { mass: 0.3, vmin: 7, vmax: 14, drag: 0.05, bounce: 0.5, mu: 0.6, big: false, elev: 0.36, spin: 10, charge: 0.6, snd: "soft" },
  baguette: { mass: 0.3, vmin: 8, vmax: 17, drag: 0.02, bounce: 0.25, mu: 0.5, big: false, elev: 0.32, spin: 9, charge: 0.6, snd: "soft" },
  bottle: { mass: 0.45, vmin: 9, vmax: 19, drag: 0.009, bounce: 0.3, mu: 0.4, big: false, elev: 0.3, spin: 12, charge: 0.6, breaks: "glass", snd: "glass" },
  snowball: { mass: 0.2, vmin: 10, vmax: 19, drag: 0.012, bounce: 0, mu: 1, big: false, elev: 0.25, spin: 4, charge: 0.55, breaks: "snow", snd: "snow" },
  glass: { mass: 0.35, vmin: 8, vmax: 17, drag: 0.012, bounce: 0.3, mu: 0.4, big: false, elev: 0.3, spin: 11, charge: 0.6, breaks: "glass", snd: "glass" },
  can: { mass: 0.08, vmin: 10, vmax: 22, drag: 0.01, bounce: 0.45, mu: 0.35, big: false, elev: 0.3, spin: 14, charge: 0.55, snd: "can" },
  // guns are never thrown (they're slung); these only satisfy the record type
  rifle: { mass: 4, vmin: 5, vmax: 9, drag: 0.02, bounce: 0.2, mu: 0.5, big: true, elev: 0.4, spin: 5, charge: 1, snd: "metal" },
  shotgun: { mass: 3.5, vmin: 5, vmax: 9, drag: 0.02, bounce: 0.2, mu: 0.5, big: true, elev: 0.4, spin: 5, charge: 1, snd: "metal" },
  flaregun: { mass: 0.8, vmin: 8, vmax: 15, drag: 0.015, bounce: 0.3, mu: 0.5, big: false, elev: 0.3, spin: 8, charge: 0.6, snd: "plastic" },
  pistol: { mass: 1, vmin: 8, vmax: 15, drag: 0.015, bounce: 0.3, mu: 0.5, big: false, elev: 0.3, spin: 8, charge: 0.6, snd: "metal" },
  ...LOOT_THROW, // (loot) found weapons (src/loot/defs.ts)
};

/** Drinks that come in a can (sim/carry.ts SIPS items); the rest are glasses / mugs. */
const CANS = new Set(["lonkero", "cider", "vissy", "patteri", "gambina", "ipa", "stout"]);
export const drinkKind = (item: string): "glass" | "can" => (CANS.has(item) ? "can" : "glass");

export const throwable = (k: ThrowKind | null | undefined): k is ThrowKind => !!k && !isGun(k);

/** Wire code for a thrown thing (["t", code, …], src/net/protocol.ts THROWN_*): weapons 1..14, glass 30, can 31. */
export const THROW_GLASS = 30;
export const THROW_CAN = 31;
export function throwCode(k: ThrowKind): number {
  return k === "glass" ? THROW_GLASS : k === "can" ? THROW_CAN : weaponIndex(k);
}
export function throwFromCode(c: number): ThrowKind | null {
  if (c === THROW_GLASS) return "glass";
  if (c === THROW_CAN) return "can";
  const id = weaponAt(c); // (loot) wire codes stop at the pistol (found weapons fly as their look-alike)
  return id && !isGun(id) ? id : null;
}
/** Weapon index for a PvP hit with this thing (the server wants a weapon; drinks count as a bottle). */
export const hitWeapon = (k: ThrowKind): number => weaponIndex(k === "glass" || k === "can" ? "bottle" : k);
/** Hit texts for a body hit. */
export function hitTexts(k: ThrowKind): string[] {
  if (k === "can") return ["TONK!", "*can noises*", "KLONK!", "BONK!"];
  if (k === "glass") return ["KLIRR!", "SMASH!", "*glass*"];
  return WEAPONS[k].hit;
}
export const thrownName = (k: ThrowKind): string => (k === "glass" ? "the glass" : k === "can" ? "the can" : `the ${WEAPONS[k].name.toLowerCase()}`);

const mats = new Map<string, THREE.Material>();
const lam = (c: string, opacity?: number): THREE.Material => {
  const key = c + (opacity ?? "");
  let m = mats.get(key);
  if (!m) mats.set(key, (m = new THREE.MeshLambertMaterial({ color: c, transparent: opacity !== undefined, opacity: opacity ?? 1 })));
  return m;
};

function drinkModel(k: "glass" | "can"): THREE.Group {
  const g = new THREE.Group();
  if (k === "can") {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10), lam("#c9ccd2"));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.06, 10), lam("#2f7bd6"));
    body.position.y = band.position.y = 0.06;
    g.add(body, band);
  } else {
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.14, 10), lam("#e8b830", 0.8));
    glass.position.y = 0.07;
    g.add(glass);
  }
  return g;
}

export interface ThrownModel {
  /** outer object: its origin is the body's centre (centre of mass) */
  obj: THREE.Group;
  /** half extents of the body's box (model axes) */
  half: THREE.Vector3;
}

const BOX = new THREE.Box3();
const halfCache = new Map<ThrowKind, { half: THREE.Vector3; centre: THREE.Vector3 }>();

/** A fresh mesh for `k` centred on its bounding-box middle. */
export function thrownModel(k: ThrowKind): ThrownModel {
  const inner = k === "glass" || k === "can" ? drinkModel(k) : weaponModel(k).obj;
  let c = halfCache.get(k);
  if (!c) {
    inner.updateMatrixWorld(true);
    BOX.setFromObject(inner);
    const half = BOX.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    // a minimum thickness so flat things (signs, shovel blades) still have corners on both sides
    half.max(new THREE.Vector3(0.03, 0.03, 0.03));
    c = { half, centre: BOX.getCenter(new THREE.Vector3()) };
    halfCache.set(k, c);
  }
  inner.position.copy(c.centre).multiplyScalar(-1);
  const obj = new THREE.Group();
  obj.add(inner);
  return { obj, half: c.half.clone() };
}

/** A thrown weapon lying where it settled (GroundWeapon with y / q, src/sim/crime.ts). */
export function placeThrown(k: ThrowKind, x: number, y: number, z: number, q: readonly number[]): THREE.Group {
  const m = thrownModel(k);
  m.obj.position.set(x, y, z);
  m.obj.quaternion.set(q[0], q[1], q[2], q[3]).normalize();
  return m.obj;
}
