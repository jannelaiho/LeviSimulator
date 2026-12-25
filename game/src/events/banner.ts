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

const HALF_WIDTH_M = 3;
/** The derby's stands across the course, and three sleighs drive under it side by side with room for a fourth. */
const WIDER: Partial<Record<BannerUse, number>> = { derby: 6.6 };
/** Metres from the middle of a banner to each of its posts. */
export const bannerHalf = (use: BannerUse): number => WIDER[use] ?? HALF_WIDTH_M;

export function bannerGeo(use: BannerUse): THREE.BufferGeometry {
  const half = bannerHalf(use);
  const pole = C("#333333"),
    white = C("#ffffff");
  const p = new Proto(
    [
      { geo: plain(cyl(0.06, 0.06, 4, 6)).translate(-half, 2, 0), color: pole },
      { geo: plain(cyl(0.06, 0.06, 4, 6)).translate(half, 2, 0), color: pole },
      { geo: plain(box(half * 2, 0.9, 0.05)).translate(0, 3.5, 0), color: C(RED) },
      { geo: word(use).translate(0, 3.5, 0.035), color: white },
      { geo: word(use).rotateY(Math.PI).translate(0, 3.5, -0.035), color: white },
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
