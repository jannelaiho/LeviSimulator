import * as THREE from "three";
import { HAT, STANCE, type Cast } from "./cast";
import { FEAT, type Look } from "../rigTypes";

/** Cloth codes after the ones in CLOTH: read by hanten() in body/shader.ts. */
export const HANTEN = { crest: 6, striped: 7, quilted: 8 } as const;

const C = (hex: string) => new THREE.Color(hex);
const tint = (c: THREE.Color): number => c.r + c.g * 2 + c.b * 4;

const INDIGO = "#22365c";
const COATS = [INDIGO, "#33241b", "#5e2a22", "#3c4a5e", "#22365c", "#6d5a41", "#2b2b30"];
const BANDS = ["#17161a", "#e9e4d6", "#17161a", "#6b2a20"];
const LEGS = ["#1f2430", "#2b2622", "#17181c", "#3a3a40"];
const HEADS = ["#e9e4d6", "#e9e4d6", "#33466a", "#7d3025", "#5a5349"];
const HAIR = ["#141214", "#1c1816", "#141214", "#3a3634"];

/** An inn porter waiting in the snow for a guest whose bus is late. */
export function porterLook(): Look {
  const jacket = C("#20304d");
  const hat = C("#ece7da");
  const cast: Cast = {
    kind: 0,
    belly: -0.25,
    hem: 1,
    flare: 0,
    headWide: -0.06,
    headLong: 0.07,
    jaw: 0.1,
    nose: 0.2,
    noseDrop: 0.2,
    ears: 0.55,
    lid: 0.55,
    brow: 0.1,
    age: 0.92,
    mouth: -0.12,
    stubble: 0.25,
    goggleTan: 0,
    dirt: 0,
    glasses: 0,
    scarf: 0,
    cloth: HANTEN.crest,
    hat: HAT.headband,
    slump: 0.75,
    leanBack: 0,
    wide: 0.05,
    stance: 0,
    shuffle: 0.35,
    jacketTint: tint(jacket),
    hatTint: tint(hat),
  };
  return {
    jacket,
    pants: C("#23262e"),
    hat,
    glove: C("#d9b08c"),
    boot: C("#1a1b1f"),
    scarf: C("#ece7da"),
    skin: C("#d9b08c"),
    gear: C("#8f2f22"),
    accent: C("#121318"),
    hair: C("#a3a19b"),
    hatType: 0,
    scale: 0.97,
    bulk: 0.95,
    limb: 0.92,
    stoop: 0.09,
    seed: 0.61,
    feat: FEAT.HAIR | FEAT.GLOVE,
    mouth: FEAT.FLAT,
    cast,
  };
}

/** Dresses a rolled villager for the snow country; build, face and bearing stay their own. */
export function japanVillager(look: Look, cast: Cast): Look {
  const seed = look.seed ?? 0.37;
  const pick = (from: readonly string[], k: number) => C(from[Math.floor((Math.sin(seed * 917.3 + k * 78.233) * 0.5 + 0.5) * 0.9999 * from.length)]);
  const jacket = pick(COATS, 31);
  const hat = pick(HEADS, 32);
  const helmet = look.hatType === 1;
  const cloths = [HANTEN.striped, HANTEN.quilted, HANTEN.quilted];
  const hats = [HAT.headband, HAT.none, HAT.plain, HAT.headband, HAT.hood];
  return {
    ...look,
    jacket,
    hat: helmet ? look.hat : hat,
    hatType: helmet ? 1 : 0,
    pants: pick(LEGS, 33),
    accent: pick(BANDS, 34),
    hair: cast.age > 0.7 ? look.hair : pick(HAIR, 35),
    skin: C("#deb592").lerp(look.skin, 0.25),
    feat: (look.feat ?? 0) & (FEAT.HAIR | FEAT.PONYTAIL | FEAT.MITTEN | FEAT.GLOVE | FEAT.LACES | FEAT.BUCKLES | FEAT.SMILE | FEAT.FLAT),
    cast: {
      ...cast,
      hem: 1 + (cast.hem - 1) * 0.35,
      cloth: cloths[Math.floor(seed * 971) % 3],
      hat: hats[Math.floor(seed * 577) % 5],
      stance: cast.stance === STANCE.hips ? STANCE.clasped : cast.stance,
      jacketTint: tint(jacket),
      hatTint: tint(hat),
    },
  };
}

const FACE = "'Yuji Syuku', 'Hiragino Mincho ProN', 'Noto Serif JP', 'IPAPGothic', serif";

/** Left half: the bath sign 湯 for the back of the coat. Right half: the inn's name down the collar. */
export function crestTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = g.strokeStyle = "#fff";
  g.lineWidth = 11;
  g.beginPath();
  g.arc(128, 128, 118, 0, Math.PI * 2);
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.font = `900 168px ${FACE}`;
  g.lineWidth = 3;
  g.fillText("湯", 128, 134);
  g.strokeText("湯", 128, 134);
  g.font = `700 37px ${FACE}`;
  g.lineWidth = 2;
  [..."旅館暴れ豚"].forEach((ch, i) => {
    g.fillText(ch, 384, 28 + i * 50);
    g.strokeText(ch, 384, 28 + i * 50);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export const HANTEN_GLSL = `
uniform sampler2D uCrest;
void hanten(inout vec3 col, inout float ro, bool sleeve, float s, float ax, float y) {
  bool chest = vBN.z < 0.05 && !sleeve;
  vec3 paper = vec3(0.78, 0.75, 0.67);
  vec3 under = CLOTH == 6 ? vec3(0.012, 0.014, 0.02) : vec3(0.3, 0.28, 0.25);
  float weave = 0.9 + 0.2 * grain(vec3(vB.x * 90.0, vB.y * 420.0, vB.z * 90.0)) * gFine;
  if (CLOTH == 7) {
    float across = sleeve ? vB.z : (chest || vBN.z > 0.5) ? vB.x : vB.z;
    col = mix(col, paper * 0.75, line(abs(fract(across * 26.0) - 0.5) / 26.0, 0.0016));
  } else if (CLOTH == 8) {
    vec2 q = sleeve ? vec2(s, vB.z) : vec2(y, chest || vBN.z > 0.5 ? vB.x : vB.z);
    vec2 k = abs(fract(q * 15.0) - 0.5);
    col *= 0.72 + 0.5 * smoothstep(0.02, 0.2, min(k.x, k.y));
  }
  ro = 0.92;
  if (sleeve) {
    if (s > UPPER_ARM + 0.27 * 0.62 + 0.002) { col = under; return; }
    if (CLOTH == 6) col = mix(col, paper, line(s - 0.405, 0.007));
    col *= weave;
    return;
  }
  float mid = mix(0.035, 0.078, smoothstep(-0.1, 0.44, y));
  if (chest && ax < mid - 0.02) { col = under; return; }
  if (chest && abs(ax - mid) < 0.021 || y > 0.452) {
    col = vC2;
    if (CLOTH == 6 && chest) {
      vec2 uv = vec2(0.75 + (vB.x > 0.0 ? mid - vB.x : -mid - vB.x) / 0.042 * 0.083, (y - 0.03) / 0.34);
      if (uv.y > 0.0 && uv.y < 1.0) col = mix(col, paper, texture2D(uCrest, uv).r);
    }
    col *= weave;
    return;
  }
  if (CLOTH == 6) {
    if (vBN.z > 0.0) {
      vec2 uv = vec2(vB.x, y - 0.19) / 0.3 + 0.5;
      if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) col = mix(col, paper, texture2D(uCrest, vec2(uv.x * 0.5, uv.y)).r);
    }
    float around = atan(vB.x, vB.z) * 9.0;
    float key = step(0.5, fract(around)) * 0.026;
    col = mix(col, paper, max(line(y + 0.2, 0.004), line(y + 0.232 + key - 0.013, 0.006)));
  }
  col *= weave;
}
`;
