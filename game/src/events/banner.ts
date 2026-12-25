import * as THREE from "three";
import { box, C, cyl, Proto } from "../world/mesh";

export const BANNER_WORDS = {
  race: "POROKISAT",
  slalom: "MAALI",
  foam: "VAAHTO",
  air: "BIG AIR",
  derby: "DERBY",
} as const;
export type BannerUse = keyof typeof BANNER_WORDS;

const USES = Object.keys(BANNER_WORDS) as BannerUse[];
const RED = "#d11a2a";
const W = 512,
  ROW = 72,
  PLAIN = 16,
  H = PLAIN + ROW * USES.length;
const WORD_H = 0.7,
  WORD_W = (WORD_H * W) / ROW;

/** One row a word, white on the banner's red, under a plain white strip for the parts without words. */
export function bannerTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, PLAIN);
  g.fillStyle = RED;
  g.fillRect(0, PLAIN, W, H - PLAIN);
  g.fillStyle = "#fff";
  g.font = "bold 66px 'Trebuchet MS', 'Segoe UI', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  USES.forEach((use, i) => g.fillText(BANNER_WORDS[use], W / 2, PLAIN + ROW * (i + 0.5) + 4, W - 24));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const plain = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  const uv = geo.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 1 - PLAIN / 2 / H);
  return geo;
};

function word(use: BannerUse): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(WORD_W, WORD_H);
  const uv = geo.getAttribute("uv");
  const top = PLAIN + ROW * USES.indexOf(use);
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (top + ROW * (1 - uv.getY(i))) / H);
  return geo;
}

/** Metres from the middle to each post: the race has six sleighs side by side, the derby three with room for a fourth. */
const HALF_M: Record<BannerUse, number> = { race: 10, slalom: 5, foam: 3, air: 7, derby: 6.6 };
export const bannerHalf = (use: BannerUse): number => HALF_M[use];
/** Metres that the posts go on below the foot, for banners on sloping ground. */
const FOOTING_M: Partial<Record<BannerUse, number>> = { race: 1, slalom: 1, air: 3 };
export const bannerFooting = (use: BannerUse): number => FOOTING_M[use] ?? 0;
const POST_H = 4;
const WORD_EVERY_M = 6.5;

export function bannerGeo(use: BannerUse): THREE.BufferGeometry {
  const half = bannerHalf(use);
  const footing = bannerFooting(use);
  const pole = C("#333333"),
    white = C("#ffffff");
  const post = (x: number) => ({ geo: plain(cyl(0.06, 0.06, POST_H + footing, 6)).translate(x, (POST_H - footing) / 2, 0), color: pole });
  const words = Math.max(1, Math.floor((half * 2) / WORD_EVERY_M));
  const wordAt = Array.from({ length: words }, (_, i) => (i - (words - 1) / 2) * WORD_EVERY_M);
  const p = new Proto(
    [
      post(-half),
      post(half),
      { geo: plain(box(half * 2, 0.9, 0.05)).translate(0, 3.5, 0), color: C(RED) },
      ...wordAt.flatMap((x) => [
        { geo: word(use).translate(x, 3.5, 0.035), color: white },
        { geo: word(use).rotateY(Math.PI).translate(x, 3.5, -0.035), color: white },
      ]),
    ],
    true,
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p.pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(p.nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(p.col, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(p.uv!, 2));
  g.setIndex(new THREE.BufferAttribute(p.idx, 1));
  g.computeBoundingSphere();
  return g;
}
