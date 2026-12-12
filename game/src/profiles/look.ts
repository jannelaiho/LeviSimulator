/**
 * Character look parameters: what the creator edits, what is saved per character and what goes
 * on the wire. Built on the rig's Look fields (src/npc/rig.ts) — colours, hatType, scale, bulk, limb,
 * hair, accent and the FEAT bits — so geometry / clothing changes in the rig carry over for free.
 *
 * Wire: the old 7-number look [jacket, pants, hat, scarf, gear, skin index, hatType] plus 5 optional
 * extras [hair, feat bits, height q, build q, accent] (src/net/protocol.ts validLook). Old 7-number looks
 * still decode (defaults for the extras).
 */
import * as THREE from "three";
import { FEAT, type Look } from "../npc/rig";
import type { WireLook } from "../net/protocol";
import { FIRE_PANTS, FOUNDER_GEAR } from "../gift/gift";

/** Realistic skin tones, light → deep. Wire index: the first 7 are the old net/identity.ts tones (same order). */
export const SKIN_TONES = [0xf3d2bd, 0xeac0a2, 0xdca587, 0xc68863, 0xa8704c, 0x7d4f33, 0xf6dccb, 0xe3b48e, 0xb57d55, 0x8f5b3a, 0x5e3a26, 0x3f2618];
export const SKIN_ORDER = [6, 0, 1, 7, 2, 3, 8, 4, 9, 5, 10, 11];
/** The first 10 are natural shades a random character picks from; the rest are greys and dyes. */
export const HAIR_COLOURS = [
  0x151515, 0x2a1c14, 0x3a2a1e, 0x4a3426, 0x6b4a2e, 0x8a6038, 0xb89060, 0xd4b47a, 0x7a3a1e, 0xa4532a, 0x8a8a88, 0xd6d4d0, 0xe8dcc0, 0x9a2a3a, 0xc85a8a,
  0x3a5a9a, 0x3a7a6a, 0x6a4a9a,
];
export const JACKET_COLOURS = [
  0xc23a2c, 0xd8662a, 0xd9a92e, 0x2e8cc0, 0x24509e, 0x3a8a58, 0xa8336a, 0x5c3f96, 0xe6e4de, 0x17807c, 0x1c1f26, 0x2b3a52, 0x8a2a2e, 0x46525e, 0x3a4436,
  0xb8ae98, 0x6fb8d8, 0xe8a0b4, 0xa8d060, 0x7a1e3a, 0xc8b030, 0x9ab0a0, 0xd8c8a8, 0x2a2a6a,
];
export const PANTS_COLOURS = [
  0x141519, 0x22262e, 0x2c3444, 0x1d2a40, 0x383c44, 0x46494f, 0xd8d6d0, 0x3b2e22, 0x2e3a2c, 0xc23a2c, 0x24509e, 0x5c3f96, 0x8a7a5a, 0xd9a92e,
];
export const HAT_COLOURS = [
  0xb0302c, 0xe2dfd8, 0x1f3352, 0x2a7d74, 0xc9a456, 0xc98656, 0x5e4e6a, 0x1a1a1a, 0xc43a6e, 0x6e8a34, 0x3a6ab0, 0x6e4e36, 0x8a8a86, 0xd8662a, 0xe8a0b4,
  0x6fb8d8,
];
export const ACCENT_COLOURS = [0xe6e4de, 0x161616, 0xd9a92e, 0xc23a2c, 0x2e8cc0, 0x3a8a58, 0xd4587e, 0x24509e, 0xd8662a, 0x5e636b];
export const GEAR_COLOURS = [0xe8e8e6, 0x141414, 0xb83a3a, 0xd8b04a, 0x2a9a7a, 0x1e6e9a, 0xd8702a, 0x5e3aa0, 0x3a3d42, 0xa8d060, 0xc8ccd2, 0x7a4a2a];
export const HAIR_STYLES = ["Short", "Ponytail", "Braids", "Shaved"];
export const FACE_STYLES = ["Clean", "Moustache", "Beard", "Full beard"];
export const JACKET_STYLES = ["Plain", "Two-tone", "Stripe", "Fur hood", "Reflective", "Patrol", "Expedition"];
export const PANTS_STYLES = ["Plain", "Cargo"];
export const HAT_STYLES = ["Beanie", "Helmet & goggles", "Fur hat"];
export const HAND_STYLES = ["Mittens", "Gloves"];
export const BOOT_STYLES = ["Laced", "Ski boots", "Gaiters"];
export const OFF_ON = ["None", "On"];
export const SUIT_STYLES = ["Jacket & pants", "Overalls"];

export interface CharLook {
  skin: number;
  hair: number;
  hairStyle: number;
  face: number;
  height: number;
  build: number;
  jacket: number;
  jacketStyle: number;
  accent: number;
  pants: number;
  pantsStyle: number;
  hat: number;
  hatType: 0 | 1 | 2;
  goggles: boolean;
  scarf: number;
  gear: number;
  hands: number;
  boots: number;
  /** 0/1 (numbers so the creator's segmented buttons set them like every other style) */
  pack: number;
  pass: number;
  stickers: number;
  /** 1 = one-piece overalls: the pants take the jacket's colour */
  suit: number;
  wear: string[];
}

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
export function randomCharLook(): CharLook {
  const jacket = pick(JACKET_COLOURS);
  const hatType = (Math.random() < 0.35 ? 1 : 0) as 0 | 1;
  return {
    skin: pick(SKIN_ORDER),
    hair: pick(HAIR_COLOURS.slice(0, 10)),
    hairStyle: Math.random() < 0.7 ? 0 : pick([1, 2, 3]),
    face: Math.random() < 0.65 ? 0 : pick([1, 2, 3]),
    height: Math.round((0.94 + Math.random() * 0.12) * 100) / 100,
    build: Math.round((0.98 + Math.random() * 0.14) * 100) / 100,
    jacket,
    jacketStyle: Math.random() < 0.5 ? 0 : pick([1, 2, 3]),
    accent: pick(ACCENT_COLOURS.filter((c) => c !== jacket)),
    pants: pick(PANTS_COLOURS.slice(0, 8)),
    pantsStyle: Math.random() < 0.7 ? 0 : 1,
    hat: pick(HAT_COLOURS),
    hatType,
    goggles: hatType === 0 && Math.random() < 0.4,
    scarf: Math.random() < 0.4 ? jacket : pick(HAT_COLOURS),
    gear: pick(GEAR_COLOURS),
    hands: Math.random() < 0.7 ? 0 : 1,
    boots: Math.random() < 0.6 ? 0 : pick([1, 2]),
    pack: Math.random() < 0.15 ? 1 : 0,
    pass: Math.random() < 0.5 ? 1 : 0,
    stickers: hatType === 1 && Math.random() < 0.5 ? 1 : 0,
    suit: Math.random() < 0.12 ? 1 : 0,
    wear: [],
  };
}

const clampN = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const colour = (v: unknown, d: number): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : d);
export function cleanCharLook(v: unknown): CharLook {
  const o = (v && typeof v === "object" ? v : {}) as Partial<CharLook>;
  const d = randomCharLook();
  return {
    skin: Math.round(clampN(o.skin, 0, SKIN_TONES.length - 1, d.skin)),
    hair: colour(o.hair, d.hair),
    hairStyle: Math.round(clampN(o.hairStyle, 0, HAIR_STYLES.length - 1, 0)),
    face: Math.round(clampN(o.face, 0, FACE_STYLES.length - 1, 0)),
    height: clampN(o.height, 0.9, 1.1, 1),
    build: clampN(o.build, 0.95, 1.18, 1.05),
    jacket: colour(o.jacket, d.jacket),
    jacketStyle: Math.round(clampN(o.jacketStyle, 0, JACKET_STYLES.length - 1, 0)),
    accent: colour(o.accent, d.accent),
    pants: colour(o.pants, d.pants),
    pantsStyle: Math.round(clampN(o.pantsStyle, 0, PANTS_STYLES.length - 1, 0)),
    hat: colour(o.hat, d.hat),
    hatType: Math.round(clampN(o.hatType, 0, 2, 0)) as 0 | 1 | 2,
    goggles: !!o.goggles,
    scarf: colour(o.scarf, d.scarf),
    gear: colour(o.gear, d.gear),
    // saves from before these existed default to how every character looked then
    hands: Math.round(clampN(o.hands, 0, HAND_STYLES.length - 1, 0)),
    boots: Math.round(clampN(o.boots, 0, BOOT_STYLES.length - 1, 0)),
    pack: Math.round(clampN(o.pack, 0, 1, 0)),
    pass: Math.round(clampN(o.pass, 0, 1, 0)),
    stickers: Math.round(clampN(o.stickers, 0, 1, 0)),
    suit: Math.round(clampN(o.suit, 0, 1, 0)),
    wear: Array.isArray(o.wear) ? o.wear.filter((x): x is string => typeof x === "string" && x in REWARD_LOOKS).slice(0, 8) : [],
  };
}

export const REWARD_LOOKS: Record<string, { slot: "suit" | "jacket" | "hat" | "scarf" | "gear"; apply: (l: CharLook) => void }> = {
  gold_suit: { slot: "suit", apply: (l) => ((l.jacket = 0xc9a23a), (l.pants = 0xb8922f), (l.accent = 0x1c1f26), (l.jacketStyle = 2)) },
  fur_hat: { slot: "hat", apply: (l) => ((l.hatType = 2), (l.hat = 0x7a5a3e)) },
  leather: { slot: "jacket", apply: (l) => ((l.jacket = 0x1e1714), (l.jacketStyle = 0)) },
  party_scarf: { slot: "scarf", apply: (l) => (l.scarf = 0xc9a03a) },
  angler: { slot: "jacket", apply: (l) => ((l.jacket = 0x4a5236), (l.jacketStyle = 3)) },
  league: { slot: "jacket", apply: (l) => ((l.jacket = 0x1f2f4a), (l.accent = 0xd9a92e), (l.jacketStyle = 2)) },
  birch: { slot: "hat", apply: (l) => ((l.hatType = 0), (l.hat = 0xd8d0bc)) },
  // achievement outfits (src/achievements): existing shapes in new colours, so they travel in the old wire look
  achv_gold_skis: { slot: "gear", apply: (l) => (l.gear = 0xd4af37) },
  achv_gold_beanie: { slot: "hat", apply: (l) => ((l.hatType = 0), (l.hat = 0xd4af37)) },
  achv_bib: { slot: "jacket", apply: (l) => ((l.jacket = 0xe6e4de), (l.accent = 0xc23a2c), (l.jacketStyle = 1)) },
  achv_aurora_scarf: { slot: "scarf", apply: (l) => (l.scarf = 0x2fd29a) },
  achv_sauna_hat: { slot: "hat", apply: (l) => ((l.hatType = 2), (l.hat = 0xd9ccb0)) },
  achv_poro_parka: { slot: "jacket", apply: (l) => ((l.jacket = 0x6b4a32), (l.accent = 0xe6e4de), (l.jacketStyle = 3)) },
  achv_hivis: { slot: "jacket", apply: (l) => ((l.jacket = 0xd8e030), (l.accent = 0x2b3a52), (l.jacketStyle = 4)) },
  // Founding Tester gift (src/gift): the skis' colour is the mark other players read
  gift_fire_skis: { slot: "gear", apply: (l) => (l.gear = FOUNDER_GEAR) },
  gift_fire_overalls: { slot: "suit", apply: (l) => ((l.jacket = 0x1a1412), (l.pants = FIRE_PANTS), (l.accent = 0xe8321a), (l.jacketStyle = 0)) },
  gift_fire_beanie: { slot: "hat", apply: (l) => ((l.hatType = 0), (l.hat = 0x1a1412)) },
  // Local Legend favour (src/legend): Pirjo's ski school colours
  legend_ski_school: { slot: "jacket", apply: (l) => ((l.jacket = 0xb3202a), (l.accent = 0xf2f2f0), (l.jacketStyle = 2)) },
  // sold at the ski rental counters (src/shop): existing shapes in colours no picker offers
  shop_knit_scarf: { slot: "scarf", apply: (l) => (l.scarf = 0xe6dcc6) },
  shop_bobble_beanie: { slot: "hat", apply: (l) => ((l.hatType = 0), (l.hat = 0xb3262e)) },
  shop_down_parka: { slot: "jacket", apply: (l) => ((l.jacket = 0x86b8d8), (l.accent = 0xf0f2f4), (l.jacketStyle = 0)) },
  shop_race_skis: { slot: "gear", apply: (l) => (l.gear = 0x23262b) },
  shop_retro_suit: { slot: "suit", apply: (l) => ((l.jacket = 0x36cbbd), (l.pants = 0x36cbbd), (l.accent = 0xf24ea0), (l.jacketStyle = 1)) },
  shop_chrome_skis: { slot: "gear", apply: (l) => (l.gear = 0xdfe4ea) },
  legend_mokki_hat: { slot: "hat", apply: (l) => ((l.hatType = 2), (l.hat = 0x6e8b5a)) },
  legend_concierge_scarf: { slot: "scarf", apply: (l) => (l.scarf = 0x7a1f2b) },
  legend_souvenir_hat: { slot: "hat", apply: (l) => ((l.hatType = 0), (l.hat = 0x3d7ea6)) },
  legend_sculptor_smock: { slot: "jacket", apply: (l) => ((l.jacket = 0xcfd6dc), (l.accent = 0x8a6a3a), (l.jacketStyle = 3)) },
  legend_herder_coat: { slot: "jacket", apply: (l) => ((l.jacket = 0x3f5e8a), (l.accent = 0xb8322c), (l.jacketStyle = 3)) },
  legend_safari_suit: { slot: "suit", apply: (l) => ((l.jacket = 0x2f6b3a), (l.pants = 0x2a2f33), (l.accent = 0xe8a23a), (l.jacketStyle = 4)) },
  // dropped by the Yeti (src/yeti): its pale fur, in shapes that already exist
  yeti_parka: { slot: "jacket", apply: (l) => ((l.jacket = 0xe6edf2), (l.accent = 0xb9c6d0), (l.jacketStyle = 3)) },
  yeti_hat: { slot: "hat", apply: (l) => ((l.hatType = 2), (l.hat = 0xe6edf2)) },
  yeti_scarf: { slot: "scarf", apply: (l) => (l.scarf = 0xb9c6d0) },
  achv_midnight: { slot: "suit", apply: (l) => ((l.jacket = 0x14161c), (l.pants = 0x101114), (l.accent = 0xd4af37), (l.jacketStyle = 2)) },
};

export function effectiveLook(l: CharLook, unlocked?: string[]): CharLook {
  const o = { ...l, wear: [...l.wear] };
  let suitReward = false;
  for (const id of l.wear)
    if (REWARD_LOOKS[id] && (!unlocked || unlocked.includes(id))) {
      REWARD_LOOKS[id].apply(o);
      if (REWARD_LOOKS[id].slot === "suit") suitReward = true;
    }
  // After the rewards, so a reward jacket worn as overalls stays one colour; a reward suit sets its own pants.
  if (o.suit && !suitReward) o.pants = o.jacket;
  return o;
}

/** Every option is an existing rig feature bit below 1 << 24, so it reaches other players in the wire look's feat field. */
export function featOf(l: CharLook): number {
  let f = FEAT.POCKETS | FEAT.SMILE;
  if (l.hands === 0) f |= FEAT.MITTEN;
  f |= l.boots === 1 ? FEAT.BUCKLES : FEAT.LACES;
  if (l.boots === 2) f |= FEAT.GAITER;
  if (l.pack) f |= FEAT.BACKPACK;
  if (l.pass) f |= FEAT.PASS;
  if (l.stickers && l.hatType === 1) f |= FEAT.STICKERS;
  if (l.hairStyle !== 3) f |= FEAT.HAIR;
  if (l.hairStyle === 1) f |= FEAT.PONYTAIL;
  if (l.hairStyle === 2) f |= FEAT.BRAIDS;
  if (l.face === 1 || l.face === 3) f |= FEAT.MUSTACHE;
  if (l.face === 2 || l.face === 3) f |= FEAT.BEARD;
  if (l.jacketStyle === 1 || l.jacketStyle === 5 || l.jacketStyle === 6) f |= FEAT.TWO_TONE;
  if (l.jacketStyle === 2) f |= FEAT.STRIPE;
  if (l.jacketStyle === 3 || l.jacketStyle === 6) f |= FEAT.FUR_TRIM;
  if (l.jacketStyle === 4 || l.jacketStyle === 5) f |= FEAT.REFLECT;
  if (l.pantsStyle === 1) f |= FEAT.CARGO;
  if (l.goggles && l.hatType === 0) f |= FEAT.GOGGLES_UP;
  return f;
}

export function toRigLook(l: CharLook): Look {
  const c = (n: number) => new THREE.Color(n);
  return {
    jacket: c(l.jacket),
    pants: c(l.pants),
    hat: c(l.hat),
    glove: c(0x1a1a1a),
    boot: c(0x2a2a2a),
    scarf: c(l.scarf),
    skin: c(SKIN_TONES[l.skin] ?? SKIN_TONES[0]),
    gear: c(l.gear),
    hatType: l.hatType,
    scale: l.height,
    bulk: l.build,
    accent: c(l.accent),
    hair: c(l.hair),
    feat: featOf(l) | (l.pants === FIRE_PANTS ? FEAT.FLAMES : 0) | (l.gear === FOUNDER_GEAR ? FEAT.GEAR_FLAMES : 0),
    mouth: FEAT.SMILE,
    stoop: 0,
    limb: 0.9 + (l.build - 0.95) * 0.9,
    seed: 0.61,
  };
}

const q = (v: number, lo: number, hi: number) => Math.max(0, Math.min(255, Math.round(((v - lo) / (hi - lo)) * 255)));
const uq = (v: number, lo: number, hi: number) => lo + (v / 255) * (hi - lo);

export function toWire(l: CharLook): WireLook {
  return [l.jacket, l.pants, l.hat, l.scarf, l.gear, l.skin, l.hatType, l.hair, featOf(l) & 0xffffff, q(l.height, 0.9, 1.1), q(l.build, 0.95, 1.18), l.accent];
}

/** Old (7-number) wire look → creator parameters (migration of the single-save identity). */
export function fromWire(w: WireLook): CharLook {
  const base = randomCharLook();
  return cleanCharLook({ ...base, jacket: w[0], pants: w[1], hat: w[2], scarf: w[3], gear: w[4], skin: w[5], hatType: w[6], goggles: false, wear: [] });
}

/** Apply the optional wire extras (and the extended skin tones) to a decoded remote look. */
export function wireExtras(look: Look, w: WireLook): Look {
  if (w[5] >= 0 && w[5] < SKIN_TONES.length) look.skin = new THREE.Color(SKIN_TONES[w[5]]);
  if (w.length < 12) return look;
  look.hair = new THREE.Color(w[7]!);
  look.feat = w[8]! | (w[1] === FIRE_PANTS ? FEAT.FLAMES : 0) | (w[4] === FOUNDER_GEAR ? FEAT.GEAR_FLAMES : 0);
  look.scale = uq(w[9]!, 0.9, 1.1);
  look.bulk = uq(w[10]!, 0.95, 1.18);
  look.limb = 0.9 + (look.bulk - 0.95) * 0.9;
  look.accent = new THREE.Color(w[11]!);
  return look;
}

export const hex = (n: number): string => `#${n.toString(16).padStart(6, "0")}`;
