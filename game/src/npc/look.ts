/** Random outfits for NPCs. Winter-resort palette: bright ski jackets, dark parkas, black pants. */
import * as THREE from "three";
import { FEAT, type Look } from "./rig";
import type { Rng } from "./rng";
import type { SeatKind } from "./sitSchedule";

const C = (h: string) => new THREE.Color(h);
// Palettes picked from real resort crowds: technical shells in slightly dusty brights, lots of black /
// navy / charcoal / olive / sand parkas, dark or neutral pants. (The crowd shader also grades colours.)
const SKI_JACKETS = [
  "#c23a2c",
  "#d8662a",
  "#d9a92e",
  "#2e8cc0",
  "#24509e",
  "#3a8a58",
  "#a8336a",
  "#5c3f96",
  "#e6e4de",
  "#17807c",
  "#d4587e",
  "#7fa63a",
  "#1c1f26",
  "#2b3a52",
  "#8a2a2e",
  "#46525e",
].map(C);
const PARKAS = [
  "#17191e",
  "#1c1f26",
  "#262b33",
  "#2b3340",
  "#3a4436",
  "#4a3a2c",
  "#5e636b",
  "#6a1f28",
  "#1f3550",
  "#b8ae98",
  "#4a3f6e",
  "#24302a",
  "#5a4632",
  "#2e2e30",
  "#8a7a5e",
].map(C);
const PANTS = ["#141519", "#1b1d22", "#22262e", "#2c3444", "#383c44", "#1d2a40", "#46494f", "#d8d6d0", "#3b2e22", "#2e3a2c"].map(C);
const HATS = [
  "#b0302c",
  "#e2dfd8",
  "#1f3352",
  "#2a7d74",
  "#c9a456",
  "#c98656",
  "#5e4e6a",
  "#1a1a1a",
  "#c43a6e",
  "#6e8a34",
  "#3a6ab0",
  "#6e4e36",
  "#8a8a86",
  "#3a3a3a",
].map(C);
const HELMETS = ["#e8e8e6", "#161616", "#a83030", "#2a5aa8", "#3a3a3a", "#d0782a", "#8e9092", "#2c3a2c"].map(C);
const FURS = ["#5b4636", "#3a2e26", "#7a6a58", "#2a2624", "#9a8a78", "#6a5440"].map(C);
const GLOVES = ["#141414", "#1e1e1e", "#3a2a1a", "#9a2a26", "#1d2d48", "#4a4a4a", "#5a4430"].map(C);
const BOOTS = ["#1a1a1a", "#3a2a1a", "#55402a", "#2a2a2a", "#6b5030", "#4a4038"].map(C);
const SKI_BOOTS = ["#141414", "#e2e2e0", "#a83030", "#2a5aa8", "#d0782a", "#3a3d42"].map(C);
const SCARVES = ["#9e2a2a", "#e2dfd8", "#1f3a6e", "#c9922e", "#2d5a44", "#6e4a8a", "#333333", "#7a6a5a", "#8a3a4a"].map(C);
const SKINS = ["#f1d3c0", "#e8c2a6", "#ddb090", "#cf9e7c", "#b98260", "#9a6646", "#7a4c32", "#f4dccc", "#e0b89a"].map(C);
const GEAR = ["#e8e8e6", "#141414", "#b83a3a", "#d8b04a", "#2a9a7a", "#1e6e9a", "#d8702a", "#5e3aa0", "#3a3d42"].map(C);
const SLEDS = ["#c0392b", "#1d4ed8", "#16a34a", "#e0a020"].map(C);
const HAIR = ["#2a1c14", "#3a2a1e", "#4a3426", "#6b4a2e", "#8a6038", "#b89060", "#d4b47a", "#7a3a1e", "#151515", "#5a4a3c"].map(C);
const GREY_HAIR = ["#8a8a88", "#b4b2ae", "#d6d4d0", "#6e6a66"].map(C);
/** accent colours for two-tone jackets, pom-poms, stripes, gaiters, backpacks, cans */
const ACCENTS = ["#e6e4de", "#161616", "#d9a92e", "#c23a2c", "#2e8cc0", "#3a8a58", "#d4587e", "#24509e", "#d8662a", "#5c3f96", "#17807c", "#5e636b"].map(C);

export type Outfit = "ski" | "street" | "local" | "kid";

const _hsl = { h: 0, s: 0, l: 0 };
/** a per-person copy of a palette colour: dye lot, fading, dirt (small hue / saturation / lightness jitter) */
function vary(r: Rng, c: THREE.Color, amt = 1): THREE.Color {
  c.getHSL(_hsl);
  return new THREE.Color().setHSL(
    (_hsl.h + r.range(-0.012, 0.012) * amt + 1) % 1,
    Math.min(1, Math.max(0, _hsl.s * r.range(0.85, 1.05))),
    Math.min(0.95, Math.max(0.02, _hsl.l * r.range(0.9, 1.08) ** amt)),
  );
}

/** Make a look. Colors are shared Color objects (never mutate them). */
export function makeLook(r: Rng, outfit: Outfit): Look {
  const kid = outfit === "kid";
  const ski = outfit === "ski" || (kid && r.chance(0.5));
  const local = outfit === "local";
  const jacket = ski || kid ? r.pick(SKI_JACKETS) : local ? r.pick(PARKAS) : r.chance(0.55) ? r.pick(PARKAS) : r.pick(SKI_JACKETS);
  let hatType: 0 | 1 | 2 = 0;
  if (ski) hatType = r.chance(kid ? 0.95 : 0.8) ? 1 : 0;
  else if (local) hatType = r.chance(0.3) ? 2 : 0;
  else hatType = r.chance(0.08) ? 2 : 0;
  // age & build
  const senior = !kid && !ski && r.chance(local ? 0.2 : 0.1);
  const scale = kid ? r.range(0.55, 0.72) : senior ? r.range(0.88, 1.0) : r.range(0.88, 1.1);
  const bulk = r.range(0.95, 1.14) * (local ? 1.04 : 1);
  const limb = kid ? 0.95 : r.range(0.9, 1.12) * (0.6 + 0.4 * bulk);
  const hat = hatType === 1 ? r.pick(HELMETS) : hatType === 2 ? r.pick(FURS) : r.pick(HATS);
  let accent = r.pick(ACCENTS);
  if (accent.equals(jacket)) accent = r.pick(ACCENTS);

  // details
  let f = 0;
  const on = (bit: number, p: number) => {
    if (r.chance(p)) f |= bit;
  };
  on(FEAT.TWO_TONE, ski ? 0.45 : 0.2);
  on(FEAT.POCKETS, ski ? 0.75 : 0.55);
  on(FEAT.REFLECT, ski ? 0.12 : 0.06);
  on(FEAT.FUR_TRIM, ski || kid ? 0.04 : local ? 0.45 : 0.3);
  on(FEAT.BACKPACK, kid ? 0.1 : ski ? 0.15 : 0.12);
  on(FEAT.PASS, ski && !kid ? 0.6 : 0);
  on(FEAT.MITTEN, kid ? 0.9 : local ? 0.7 : 0.5);
  on(FEAT.GAITER, !ski && !kid ? 0.12 : 0);
  if (ski) f |= FEAT.BUCKLES;
  else f |= FEAT.LACES;
  on(FEAT.STICKERS, hatType === 1 ? 0.55 : 0);
  on(FEAT.GOGGLES_UP, ski && hatType === 0 ? 0.45 : 0);
  on(FEAT.STRIPE, ski ? 0.3 : 0.18);
  on(FEAT.CARGO, !ski && !kid ? 0.25 : 0);
  on(FEAT.CAN, 0.4);
  // hair & face
  on(FEAT.HAIR, 0.85);
  const long = r.next();
  if (long < 0.12) f |= FEAT.BRAIDS;
  else if (long < 0.28) f |= FEAT.PONYTAIL;
  else if (!kid && long > 0.55) {
    on(FEAT.BEARD, senior || local ? 0.45 : 0.25);
    on(FEAT.MUSTACHE, f & FEAT.BEARD ? 0.7 : 0.12);
  }
  const m = r.next();
  const mouth = m < 0.6 ? FEAT.SMILE : m < 0.9 ? FEAT.FLAT : FEAT.MOUTH_O;

  const look: Look = {
    // (wx) (season) named so lookTweak can dress it for the weather / season
    jacket: vary(r, jacket),
    pants: vary(r, ski && r.chance(0.3) ? r.pick(SKI_JACKETS) : r.pick(PANTS)),
    hat: vary(r, hat),
    glove: r.pick(GLOVES),
    boot: ski ? r.pick(SKI_BOOTS) : r.pick(BOOTS),
    scarf: vary(r, r.chance(0.35) ? jacket : r.pick(SCARVES)),
    skin: vary(r, r.pick(SKINS), 0.5),
    gear: kid && !ski ? r.pick(SLEDS) : r.pick(GEAR),
    hatType,
    scale,
    bulk,
    accent,
    hair: senior ? r.pick(GREY_HAIR) : r.pick(HAIR),
    feat: f,
    mouth,
    stoop: senior ? r.range(0.1, 0.2) : 0,
    limb,
    seed: r.next(),
  };
  return lookTweak ? lookTweak(look, outfit) : look; // (wx) (season)
}

/** (wx) (season) Optional outfit tweak (Santa hats at Christmas, student caps on Vappu, bundled up at −30). Must not use the Rng. */
let lookTweak: ((l: Look, outfit: Outfit) => Look) | null = null;
export function setLookTweak(f: ((l: Look, outfit: Outfit) => Look) | null): void {
  lookTweak = f;
}

/** The player's signature outfit (orange jacket, teal beanie, as before). */
export function playerLook(): Look {
  return {
    jacket: C("#ff5a1f"),
    pants: C("#23324f"),
    hat: C("#1fd1c1"),
    glove: C("#1a1a1a"),
    boot: C("#ffe14a"),
    scarf: C("#ff2fae"),
    skin: C("#f0c8a8"),
    gear: C("#ffe14a"),
    hatType: 0,
    scale: 1,
    bulk: 1.05,
    accent: C("#ffe14a"),
    hair: C("#6b4a2e"),
    feat: FEAT.HAIR | FEAT.POCKETS | FEAT.MITTEN | FEAT.STRIPE | FEAT.LACES,
    mouth: FEAT.SMILE,
    stoop: 0,
    limb: 1,
    seed: 0.61,
  };
}

const TOWELS = ["#f4f4f0", "#f4f4f0", "#e8eef6", "#f2e6c8", "#cfe3f0"].map(C);
const SAUNA_HAT = C("#d8c8a0");
/** body features a towel doesn't hide (hair, face); everything that belongs to clothes is dropped */
const KEEP_BARE = FEAT.HAIR | FEAT.BEARD | FEAT.MUSTACHE | FEAT.BRAIDS | FEAT.PONYTAIL | FEAT.SMILE | FEAT.MOUTH_O | FEAT.FLAT;
const bareCache = new WeakMap<Look, Look>();

/**
 * Finnish sauna style: bare skin, a towel wrapped round the hips (pelvis + thighs), barefoot, a felt
 * sauna hat. Cached per source look (call it every frame).
 */
export function bareLook(look: Look): Look {
  if (look.bare) return look;
  let b = bareCache.get(look);
  if (b) return b;
  const seed = look.seed ?? 0.37;
  b = {
    ...look,
    jacket: look.skin,
    scarf: look.skin,
    glove: look.skin,
    boot: look.skin,
    accent: look.skin,
    pants: TOWELS[Math.floor(seed * 997) % TOWELS.length],
    hat: SAUNA_HAT,
    hatType: 0,
    bulk: Math.min(look.bulk, 1) * 0.86,
    feat: (look.feat ?? FEAT.HAIR | FEAT.SMILE) & KEEP_BARE, // no MITTEN: the rig draws the five-finger "glove" = a bare hand
    bare: true,
  };
  bareCache.set(look, b);
  return b;
}

/** Hot-tub sitters use the sauna look; ordinary outdoor seats keep their clothes. */
export function lookForSeat(look: Look, seatKind: SeatKind): Look {
  return seatKind === "tub" ? bareLook(look) : look;
}
