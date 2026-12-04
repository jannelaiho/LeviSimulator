/** Random outfits for NPCs. Winter-resort palette: bright ski jackets, dark parkas, black pants. */
import * as THREE from "three";
import { FEAT, type Look } from "./rig";
import type { Rng } from "./rng";

const C = (h: string) => new THREE.Color(h);
const SKI_JACKETS = ["#e8412c", "#ff7a1a", "#ffd23a", "#2fb3e8", "#1d5fd6", "#3ac46a", "#c42a7a", "#7a3ad6", "#f2f2f2", "#16a6a0", "#ff4f8b", "#9bd93a"].map(C);
const PARKAS = ["#1b1e24", "#2b3340", "#3b4a3a", "#4a3a2c", "#6b6f78", "#7a1f2a", "#1f3550", "#c9c2b2", "#5a4b8a", "#24302a"].map(C);
const PANTS = ["#15171c", "#20242c", "#2c3444", "#3a3f4a", "#1d2a40", "#4a4f58", "#e9e9e9", "#3b2a1e"].map(C);
const HATS = ["#d62828", "#f0f0f0", "#1d3557", "#2a9d8f", "#e9c46a", "#f4a261", "#6d597a", "#111111", "#ff006e", "#8ac926", "#3a86ff", "#7f5539"].map(C);
const HELMETS = ["#f5f5f5", "#151515", "#d62828", "#2a6fdb", "#3a3a3a", "#ff8c1a", "#a0a0a0"].map(C);
const FURS = ["#5b4636", "#3a2e26", "#7a6a58", "#2a2a2a", "#9a8a78"].map(C);
const GLOVES = ["#111111", "#222222", "#3a2a1a", "#d62828", "#1d3557", "#555555"].map(C);
const BOOTS = ["#1a1a1a", "#3a2a1a", "#55402a", "#2a2a2a", "#6b5030"].map(C);
const SKI_BOOTS = ["#111111", "#f0f0f0", "#d62828", "#2a6fdb", "#ff8c1a"].map(C);
const SCARVES = ["#c1121f", "#f0f0f0", "#023e8a", "#ffb703", "#2d6a4f", "#9d4edd", "#333333"].map(C);
const SKINS = ["#f3d2bd", "#eac0a2", "#dca587", "#c68863", "#a8704c", "#7d4f33", "#f6dccb"].map(C);
const GEAR = ["#f2f2f2", "#111111", "#e63946", "#ffd166", "#06d6a0", "#118ab2", "#ff7b00", "#8338ec"].map(C);
const SLEDS = ["#e63946", "#1d4ed8", "#16a34a", "#f59e0b"].map(C);
const HAIR = ["#2a1c14", "#4a3426", "#6b4a2e", "#a0703a", "#d8b46a", "#e8d08a", "#8a3a1a", "#151515"].map(C);
const GREY_HAIR = ["#9a9a9a", "#c8c8c8", "#e8e8e8", "#7a7470"].map(C);
/** accent colours for two-tone jackets, pom-poms, stripes, gaiters, backpacks, cans */
const ACCENTS = ["#f2f2f2", "#111111", "#ffd23a", "#e8412c", "#2fb3e8", "#3ac46a", "#ff4f8b", "#1d5fd6", "#ff7a1a", "#7a3ad6", "#16a6a0"].map(C);

export type Outfit = "ski" | "street" | "local" | "kid";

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

  return {
    jacket,
    pants: ski && r.chance(0.35) ? r.pick(SKI_JACKETS) : r.pick(PANTS),
    hat,
    glove: r.pick(GLOVES),
    boot: ski ? r.pick(SKI_BOOTS) : r.pick(BOOTS),
    scarf: r.chance(0.5) ? jacket : r.pick(SCARVES),
    skin: r.pick(SKINS),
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
