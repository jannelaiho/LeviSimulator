/**
 * (coat) The under-layer: what a character looks like with the jacket in the narikka (coat check).
 *
 * The rig has no separate sweater geometry, so the jacket parts are re-dressed: torso and sleeves in their fitted
 * (bare) shape (Look.knit), the
 * jacket colour swapped for a knit / hoodie colour picked to sit well with the pants, the puffer details
 * (pockets, reflective band, fur hood, lift-pass holder, backpack) dropped, bare hands (mittens go in the
 * sleeve), no scarf (in the sleeve as well). The hat goes in the sleeve too
 * ("hattu hihaan", a Finnish custom): Look.hatless (src/npc/rig.ts).
 *
 * Deterministic from the source look (same function on every client), so the wire only needs one bit:
 * SHIRT_BIT in the look's feat (FEAT.GLOVE: a runtime-only bit the rig sets itself, never sent by featOf()).
 */
import * as THREE from "three";
import { FEAT, type Look } from "./rig";

/** wire marker in the look's feat bits: "jacket in the coat check" (net/identity.ts toLook) */
export const SHIRT_BIT = FEAT.GLOVE;

/** knitwear / hoodie colours (muted, cosy; the crowd shader grades them a little) */
const KNITS = [
  "#e9e2d0", // oatmeal / cream
  "#b9b7b1", // heather grey
  "#3a3d44", // charcoal
  "#243552", // navy
  "#2f4a36", // forest green
  "#6e2430", // burgundy
  "#c5932f", // mustard
  "#a4502c", // rust
  "#4b6b8a", // denim blue
  "#1b1b1d", // black
  "#7a8a6a", // sage
  "#8a6a8e", // heather plum
].map((h) => new THREE.Color(h));
/** Nordic-yoke / raglan contrast colours */
const YOKES = ["#efe9db", "#1d2433", "#8a2a2e", "#c9a456"].map((h) => new THREE.Color(h));

/** clothing details that belong to the jacket (or go into the sleeve with it) */
const DROP = FEAT.POCKETS | FEAT.REFLECT | FEAT.FUR_TRIM | FEAT.BACKPACK | FEAT.PASS | FEAT.GOGGLES_UP | FEAT.MITTEN | FEAT.TWO_TONE | SHIRT_BIT;

const _a = { h: 0, s: 0, l: 0 };
const _b = { h: 0, s: 0, l: 0 };
const hueDist = (a: number, b: number) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

/** score a knit colour against the outfit: contrast with the jacket it replaces, harmony with the pants */
function score(k: THREE.Color, look: Look): number {
  k.getHSL(_a);
  look.jacket.getHSL(_b);
  let sc = 0;
  // different from the jacket (so the change reads at a glance)
  sc += Math.min(0.5, hueDist(_a.h, _b.h)) * (_a.s + _b.s > 0.5 ? 1.6 : 0.4) + Math.abs(_a.l - _b.l) * 1.2;
  // separate from the pants (no "onesie"), but not neon against them
  look.pants.getHSL(_b);
  sc += Math.min(0.3, Math.abs(_a.l - _b.l)) * 2.2;
  if (_a.l < 0.16) sc -= 0.35; // near-black knits vanish in a dark club
  if (hueDist(_a.h, _b.h) < 0.04 && Math.abs(_a.l - _b.l) < 0.12) sc -= 0.6;
  // echo the hat or scarf colour a little (outfits look put-together)
  look.hat.getHSL(_b);
  if (hueDist(_a.h, _b.h) < 0.06 && _b.s > 0.2) sc += 0.25;
  return sc;
}

const cache = new WeakMap<Look, Look>();
const source = new WeakMap<Look, Look>();

/** The local player's jacket is in a coat check (set by src/player/coatCheck.ts; read by the avatar / indoor figure). */
export const playerShirt = { on: false };

/** The original (jacketed) look behind a shirtLook (for the jacket hanging on the rack); null if not one. */
export function shirtSource(look: Look): Look | null {
  return source.get(look) ?? null;
}

/** The jacketless version of a look (cached per source look: fine to call every frame). */
export function shirtLook(look: Look): Look {
  if (look.bare || look.hatless) return look;
  let o = cache.get(look);
  if (o) return o;
  const seed = look.seed ?? 0.37;
  // best two knit colours for this outfit, the seed picks between them (variety across the crowd)
  const ranked = KNITS.map((k) => ({ k, s: score(k, look) })).sort((a, b) => b.s - a.s);
  const knit = ranked[Math.floor(seed * 7919) % 2].k;
  // a third of people wear a Nordic yoke / raglan sweater (two-tone: yoke + sleeves in the contrast colour)
  knit.getHSL(_a);
  const yoke = Math.floor(seed * 3571) % 3 === 0;
  let acc = look.accent ?? knit;
  if (yoke) {
    let best = -1;
    for (const y of YOKES) {
      y.getHSL(_b);
      const d = Math.abs(_a.l - _b.l) + hueDist(_a.h, _b.h) * 0.5;
      if (d > best) {
        best = d;
        acc = y;
      }
    }
  }
  const hair = look.hair ?? new THREE.Color("#4a3426");
  const hasHair = (look.feat ?? FEAT.HAIR) & FEAT.HAIR;
  o = {
    ...look,
    jacket: knit,
    scarf: knit, // (not drawn: the scarf goes in the sleeve, rig.ts knit)
    glove: look.skin, // bare hands: no MITTEN -> the rig draws the five-finger "glove"
    accent: yoke ? acc : look.accent,
    hat: hasHair ? hair : look.skin, // low-LOD head tint (the hat itself is not drawn: hatless)
    bulk: Math.min(look.bulk, 1.12) * 1.04, // the fitted (knit) torso is already slim: a little ease for the wool
    feat: ((look.feat ?? FEAT.HAIR | FEAT.SMILE | FEAT.LACES) & ~DROP) | (yoke ? FEAT.TWO_TONE : 0),
    hatless: true,
    knit: true,
  };
  cache.set(look, o);
  source.set(o, look);
  return o;
}
