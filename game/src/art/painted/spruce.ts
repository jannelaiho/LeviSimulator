import * as THREE from "three";
import { rng } from "../../world/util";
import { paintBirchCard, paintedBirch, paintedPine, paintPineCard } from "./pines";
import { closeBough } from "./closeBough";
import { edit } from "./tag";
import { treeStrokes } from "./treeStrokes";

const DEEP = new THREE.Color("#22342f");
const MID = new THREE.Color("#34503f");
const TIP = new THREE.Color("#566f4c");
const SNOW = new THREE.Color("#e6e7df");
const BLUE = new THREE.Color("#b9cbd0");
const BARK = new THREE.Color("#4b3f38");

interface Growth {
  whorls: number;
  boughs: number;
  reach: number;
  snow: number;
  simple?: boolean;
  /** A bough is two triangles and its snow one. */
  far?: boolean;
  /** Every bough of the near level again, twig by twig. */
  close?: boolean;
  seed: number;
  low?: number;
  even?: boolean;
  /** Narrows straight to the tip, to fit the string of lights on the square's tree. */
  straight?: boolean;
}
const FOREST: readonly (readonly Growth[])[] = [
  [
    { whorls: 21, boughs: 7, reach: 0.17, snow: 0.55, seed: 3 },
    { whorls: 9, boughs: 4, reach: 0.17, snow: 0.6, seed: 4, simple: true, far: true },
    { whorls: 11, boughs: 5, reach: 0.17, snow: 0.55, seed: 5, simple: true },
  ],
  [
    { whorls: 21, boughs: 7, reach: 0.13, snow: 0.96, seed: 6 },
    { whorls: 9, boughs: 4, reach: 0.13, snow: 1, seed: 7, simple: true, far: true },
    { whorls: 11, boughs: 5, reach: 0.13, snow: 0.96, seed: 8, simple: true },
  ],
];
const SQUARE_SPRUCE: Growth = { whorls: 46, boughs: 19, reach: 0.225, snow: 0.4, seed: 11, low: 0.1, even: true, straight: true };
const YARD_SPRUCE: Growth = { whorls: 18, boughs: 8, reach: 0.18, snow: 0.6, seed: 21, simple: true };
const SQUARE_TREE = 7;
const HEIGHT = 5;

/** An old northern spruce: boughs hang like tired arms, each carrying what snow the wind has left it. Unit height. */
function paintedSpruce(g: Growth): THREE.BufferGeometry {
  const r = rng(g.seed);
  const twigs = rng(g.seed + 100);
  const { tri, done } = treeStrokes();
  const low = g.low ?? 0.07;
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2,
      a1 = ((s + 1) / 5) * Math.PI * 2;
    tri([Math.cos(a1) * 0.018, 0, Math.sin(a1) * 0.018], [Math.cos(a0) * 0.018, 0, Math.sin(a0) * 0.018], [0, 0.95, 0], BARK, BARK, DEEP, 0.1);
    const w = g.reach * (g.close ? 0.2 : g.simple ? 0.34 : 0.4);
    const wide = low + 0.16;
    const p0 = [Math.cos(a0) * w, wide, Math.sin(a0) * w],
      p1 = [Math.cos(a1) * w, wide, Math.sin(a1) * w];
    tri(p1, p0, [0, 0.93, 0], DEEP, DEEP, DEEP, 0.2);
    tri(p0, p1, [0, low - 0.01, 0], DEEP, DEEP, DEEP, 0.1);
  }
  const tone = new THREE.Color();
  for (let w = 0; w < g.whorls; w++) {
    const f = w / (g.whorls - 1);
    const y = low + 0.03 + f * (0.92 - low);
    const count = Math.max(3, Math.round(g.boughs * (1 - f * 0.55)));
    const turn = r() * 7;
    for (let k = 0; k < count; k++) {
      if (r() < 0.08) continue;
      const a = turn + ((k + (r() - 0.5) * 0.7) / count) * Math.PI * 2;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const L = g.reach * (g.straight ? 1 - 0.8 * f : 1 - 0.88 * Math.pow(f, 0.8)) * (g.even ? 0.8 + r() * 0.3 : 0.62 + r() * 0.62) + 0.008;
      const half = Math.min(L * 0.62, ((L * Math.PI) / count) * 1.6) * (0.8 + r() * 0.4);
      const sag = L * (0.42 + 0.42 * (1 - f) + r() * 0.3);
      const at = (along: number, side: number, lift = 0): number[] => {
        const drop = sag * along * along * (1.15 - 0.25 * along) + Math.abs(side) * half * 0.35;
        return [ca * L * along - sa * half * side, y - drop + lift, sa * L * along + ca * half * side];
      };
      const root = at(0.05, 0, 0.01),
        l = at(0.55, -1),
        m = at(0.62, 0),
        q = at(0.55, 1);
      const t0 = at(0.95, -0.55),
        t1 = at(1.0, 0.05),
        t2 = at(0.92, 0.62);
      const c = tone
        .copy(MID)
        .lerp(r() < 0.5 ? DEEP : TIP, r() * 0.6)
        .clone();
      const tip = c.clone().lerp(TIP, 0.55);
      if (g.close) {
        const laden = r() <= g.snow;
        closeBough(tri, at, L, half, laden ? Math.min(0.02, L * 0.1) * (0.7 + r() * 0.6) : 0, laden ? 0.25 + r() * 0.25 : 0, c, twigs);
        if (laden) r();
        continue;
      }
      if (g.far) {
        tri(root, t1, l, DEEP, tip, c, 0.4);
        tri(root, q, t1, DEEP, c, tip, 0.4);
        if (r() < g.snow) tri(at(0.12, 0, 0.012), at(0.7, 0.6, 0.012), at(0.7, -0.6, 0.012), SNOW, BLUE, SNOW, 0.65);
        continue;
      }
      tri(root, m, l, DEEP, c, c, 0.45);
      tri(root, q, m, DEEP, c, c, 0.45);
      tri(l, m, t0, c, c, tip, 0.35);
      tri(m, q, t2, c, c, tip, 0.35);
      tri(m, t1, l, c, tip, c, 0.35);
      tri(m, q, t1, c, c, tip, 0.35);
      if (r() > g.snow) continue;
      const load = Math.min(0.02, L * 0.1) * (0.7 + r() * 0.6);
      const push = 0.25 + r() * 0.25;
      const s0 = at(g.even ? 0.32 : 0.12, 0, load * 1.6),
        s1 = at(0.55, -0.72 * push * 2, load),
        s2 = at(0.6, 0.66 * push * 2, load),
        s3 = at(0.86, -0.1, load),
        top = at(0.5, 0, load * 2.1);
      tri(s0, top, s1, SNOW, SNOW, BLUE, 0.7);
      tri(s0, s2, top, SNOW, BLUE, SNOW, 0.7);
      if (g.simple) {
        tri(s1, top, s3, BLUE, SNOW, BLUE, 0.6);
        tri(top, s2, s3, SNOW, BLUE, BLUE, 0.6);
        continue;
      }
      tri(s1, top, s3, SNOW, SNOW, SNOW, 0.6);
      tri(top, s2, s3, SNOW, SNOW, SNOW, 0.6);
      const under = at(0.9, -0.1, -load * 0.4);
      tri(s1, s3, under, BLUE, BLUE, BLUE, 0.15);
      tri(s3, s2, under, BLUE, BLUE, BLUE, 0.15);
    }
  }
  tri([0.014, 0.9, 0], [-0.007, 0.9, 0.012], [0, 1, 0], MID, MID, TIP, 0.4);
  tri([-0.007, 0.9, -0.012], [0.014, 0.9, 0], [0, 1, 0], MID, MID, TIP, 0.4);
  tri([-0.007, 0.9, 0.012], [-0.007, 0.9, -0.012], [0, 1, 0], MID, MID, TIP, 0.4);
  return done();
}

export const forestTree = (type: number, lod: number): THREE.BufferGeometry =>
  type < 2 ? paintedSpruce(FOREST[type][lod]) : type === 2 ? paintedPine(lod) : paintedBirch(lod);

export const closeSpruce = (type: 0 | 1): THREE.BufferGeometry => paintedSpruce({ ...FOREST[type][0], close: true });

export const villageSpruce = (seed: number): THREE.BufferGeometry =>
  paintedSpruce(seed === SQUARE_TREE ? SQUARE_SPRUCE : { ...YARD_SPRUCE, seed: YARD_SPRUCE.seed + seed }).scale(HEIGHT, HEIGHT, HEIGHT);

const TREE_COLOR = `float toneT = treeHash(instanceMatrix[3].xz + 5.1);
  float white = smoothstep(0.3, 0.6, min(color.r, color.b));
  vColor.rgb = color.rgb * mix(mix(vec3(0.82, 0.95, 1.02), vec3(1.18, 1.08, 0.86), toneT), vec3(1.0), white);`;

/** Boughs already carry their own snow, so the game's rime and snow tint go. */
export function treeColors(vertexShader: string): string {
  const from = vertexShader.indexOf("vec3 ic = instanceColor.xyz;");
  const last = "smoothstep(0.0, 0.3, rime)));";
  const to = vertexShader.indexOf(last, from);
  if (from < 0 || to < 0) throw new Error("painted: the tree shader changed");
  return vertexShader.slice(0, from) + TREE_COLOR + vertexShader.slice(to + last.length);
}

/** The light that needles let through is green; on bare wood it turned a brown stem green in the shade. */
export const brownBark = (fragmentShader: string): string =>
  edit(
    fragmentShader,
    "totalEmissiveRadiance += uFillColor;",
    "totalEmissiveRadiance += mix(uFillColor, vec3(uFillColor.g * 0.66, uFillColor.g * 0.68, uFillColor.b), smoothstep(1.02, 1.2, vColor.r / max(vColor.g, 1e-4)));",
  );

/** The game leaves a card's alpha unset, and where that reads as 0 the alpha test throws the whole far forest away. */
export const cardAlpha = (vertexShader: string): string =>
  vertexShader.replace("vColor.rgb = vec3(instanceColor.r);", "vColor = vec4(vec3(instanceColor.r), 1.0);");

/** A far tree is a tenth of its card's size: without the smaller copies of the sheet it is whichever few dots the pixels happen to hit. */
export const farCard = (fragmentShader: string): string =>
  edit(
    fragmentShader,
    "#include <map_fragment>",
    `vec2 cardStep = fwidth(vMapUv) * vec2(textureSize(map, 0));
float shrunk = clamp(log2(max(cardStep.x, cardStep.y)) / 3.0, 0.0, 1.0);
vec4 card = texture2D(map, vMapUv);
// clear paper round a tree is black and darkens the smaller copies
card.rgb /= mix(1.0, max(card.a, 0.05), shrunk);
// and a thin trunk or crown covers less than half of its pixels there
card.a *= 1.0 + 0.5 * shrunk;
diffuseColor *= card;`,
  );

/** Far trees are cards from one sheet, one column a kind. */
export function paintCards(sheet: THREE.Texture | null): void {
  const canvas = sheet?.image as HTMLCanvasElement | undefined;
  const x = canvas?.getContext?.("2d");
  if (!sheet || !canvas || !x) return;
  const w = canvas.width / 4;
  const paint = [paintSpruceCard, paintCrustedCard, paintPineCard, paintBirchCard];
  for (let kind = 0; kind < 4; kind++) {
    x.save();
    x.translate(kind * w, 0);
    x.beginPath();
    x.rect(0, 0, w, canvas.height);
    x.clip();
    x.clearRect(0, 0, w, canvas.height);
    paint[kind](x, w, canvas.height);
    x.restore();
  }
  sheet.generateMipmaps = true;
  sheet.minFilter = THREE.LinearMipmapLinearFilter;
  sheet.needsUpdate = true;
}

function paintSpruceCard(x: CanvasRenderingContext2D, W: number, H: number, crusted = false): void {
  const r = rng(crusted ? 41 : 40);
  const reach = crusted ? 0.3 : 0.4;
  x.fillStyle = "#4b3f38";
  x.fillRect(W / 2 - 2, H - 22, 4, 22);
  for (let i = 0; i < 60; i++) {
    const f = i / 59;
    const y = H - 18 - f * (H - 30);
    const w = W * reach * (1 - 0.92 * Math.pow(f, 0.85)) * (0.6 + r() * 0.6) + 2;
    const side = i % 2 ? 1 : -1;
    x.fillStyle = ["#22342f", "#34503f", "#3d5945"][Math.floor(r() * 3)];
    x.beginPath();
    x.moveTo(W / 2, y - 9);
    x.quadraticCurveTo(W / 2 + side * w * 0.8, y - 6, W / 2 + side * w, y + 9 + r() * 5);
    x.quadraticCurveTo(W / 2 + side * w * 0.4, y + 9, W / 2 - side * 3, y + 4);
    x.fill();
    if (r() < (crusted ? 0.95 : 0.55)) {
      x.fillStyle = r() < 0.6 ? "#e6e7df" : "#b9cbd0";
      x.beginPath();
      x.ellipse(W / 2 + side * w * (0.35 + r() * 0.3), y - 2, w * 0.34, 3.4, side * 0.45, 0, 7);
      x.fill();
    }
  }
}

const paintCrustedCard = (x: CanvasRenderingContext2D, W: number, H: number): void => paintSpruceCard(x, W, H, true);
