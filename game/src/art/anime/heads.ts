import type * as THREE from "three";
import { KINDS } from "../../npc/body/cast";
import type { BodyData } from "../../npc/body/mesh";

const SKIN = 4;
const HAIR = 5;
const EYE = 11;
const BROWS = 0;
const MUSTACHE = 2;
const HAIR_SHELL = 5;
const HEAD_BONE = 2;
const SKIN_SLOT = 25 * 3 + 6;
const HAIR_SLOT = 25 * 3 + 8;

const kind = (name: (typeof KINDS)[number]): number => KINDS.indexOf(name);

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Forehead to chin, seen from the side: height, then how far forward (-z) the drawn face stands. */
const PROFILE = [
  [0.022, -0.06],
  [0.034, -0.08],
  [0.052, -0.083],
  [0.08, -0.084],
  [0.108, -0.0845],
  [0.135, -0.087],
  [0.17, -0.08],
] as const;
function profile(y: number): number {
  for (let i = 1; i < PROFILE.length; i++) {
    const [y1, z1] = PROFILE[i];
    const [y0, z0] = PROFILE[i - 1];
    if (y <= y1) return z0 + (z1 - z0) * smooth(y0, y1, y);
  }
  return PROFILE[PROFILE.length - 1][1];
}

/** Narrows the jaw to a chin. Everything worn on the head goes through it too, so it all still fits. */
const taper = (y: number): number => 1 - 0.17 * smooth(0.098, 0.034, y) * smooth(-0.03, 0.02, y);

function drawHead(g: THREE.BufferGeometry, neckY: number, head: number): void {
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const nor = g.getAttribute("normal") as THREE.BufferAttribute;
  const meta = g.getAttribute("aMeta");
  const bone = g.getAttribute("aBone");
  for (let v = 0; v < pos.count; v++) {
    const mat = meta.getX(v);
    const show = meta.getY(v);
    if (mat === EYE || (mat === HAIR && show === BROWS)) {
      pos.setXYZ(v, 0, neckY + 0.13 * head, 0);
      continue;
    }
    const onHead = mat === SKIN || (mat >= HAIR && bone.getX(v) === HEAD_BONE);
    let x = pos.getX(v) / head;
    let y = (pos.getY(v) - neckY) / head;
    let z = pos.getZ(v) / head;
    if (!onHead || y < -0.03 || y > 0.4 || Math.abs(x) > 0.2) continue;
    const ax = Math.abs(x);
    if (mat === SKIN) {
      const front = smooth(-0.02, -0.05, z);
      const nose = front * (1 - smooth(0.011, 0.022, ax)) * smooth(0.07, 0.077, y) * (1 - smooth(0.1, 0.112, y));
      const flat = front * (1 - smooth(0.05, 0.074, ax)) * smooth(0.02, 0.036, y) * (1 - smooth(0.15, 0.172, y)) * (1 - nose);
      z += (profile(y) + 4.6 * ax * ax - z) * flat;
      const ridge = y > 0.087 ? smooth(0.114, 0.087, y) : smooth(0.074, 0.087, y);
      z += (profile(y) - 0.0185 * ridge * Math.max(0, 1 - ax / 0.018) - z) * nose * 0.85;
      const round = smooth(0.012, 0.03, y) * (1 - smooth(0.084, 0.092, ax) * smooth(0.06, 0.07, y) * (1 - smooth(0.14, 0.15, y))) * (1 - nose);
      let nx = x / 0.0885;
      let ny = ((y - 0.115) / 0.1) * 0.55;
      let nz = (z - 0.012) / 0.082;
      const n = Math.hypot(nx, ny, nz) || 1;
      nx = nor.getX(v) + (nx / n - nor.getX(v)) * round;
      ny = nor.getY(v) + (ny / n - nor.getY(v)) * round;
      nz = nor.getZ(v) + (nz / n - nor.getZ(v)) * round;
      const m = Math.hypot(nx, ny, nz) || 1;
      nor.setXYZ(v, nx / m, ny / m, nz / m);
    } else if (mat === HAIR) {
      if (show === MUSTACHE) {
        y = 0.0665 + (y - 0.068) * 1.7;
        x *= 1.2;
        z -= 0.002;
      }
      const around = Math.atan2(x, z);
      const lock = Math.sin(around * 9 + y * 26) * 0.55;
      const nx = nor.getX(v) + Math.cos(around) * lock;
      const nz = nor.getZ(v) - Math.sin(around) * lock;
      const m = Math.hypot(nx, nor.getY(v), nz) || 1;
      nor.setXYZ(v, nx / m, nor.getY(v) / m, nz / m);
    }
    if (mat === SKIN && ax > 0.084 && y > 0.06 && y < 0.14) x *= 1 - 0.45 * (1 - 0.084 / ax);
    x *= taper(y);
    pos.setXYZ(v, x * head, y * head + neckY, z * head);
  }
}

/** Reshapes heads and hair of the character body before its meshes are made; bones and vertex layout stay as they are. */
export function animeHeads(body: BodyData): BodyData {
  for (const g of body.levels) drawHead(g, body.joints.neckY, body.joints.head);
  return body;
}

/** Hair is only pushed about below the back edge of a hat, by Look.hatType or HAT in cast.ts; heights in head units. */
export const HAT_RIM: Record<number, number> = { 0: 0.112, 1: 0.085, 2: 0.045, 4: 0.112, 5: 0.112, 6: 0.112 };

/** A haircut for each kind of person: how the one hair mesh is pulled about. h is in head units above the neck. */
export const ANIME_HEADS_GLSL = `
void animeHead(inout vec3 h, int m, int show) {
  if (m == 4) {
    vC2 = cell(${HAIR_SLOT}).rgb;
    if (vBits.y == 1) vWorn.x = min(vWorn.x, 0.1);
  }
  if (m != 5) return;
  vC2 = cell(${SKIN_SLOT}).rgb;
  if (show != ${HAIR_SHELL}) return;
  vec3 grown = h;
  int kind = int(vPar.w + 0.5);
  int hat = vBits.y;
  bool open = hat == 3;
  bool crown = open || hat == 6;
  float a = atan(h.x, -h.z), up = smoothstep(0.17, 0.23, h.y), low = smoothstep(0.17, 0.12, h.y);
  float back = smoothstep(0.0, 0.07, h.z), brow = smoothstep(0.02, -0.05, h.z) * smoothstep(0.2, 0.16, h.y);
  float seed = vPar.x * 40.0;
  float tuft = abs(fract(a * 1.9 + seed) - 0.5) * 2.0;
  float cut = kind == 0 || kind > ${KINDS.length - 1} ? fract(vPar.x * 17.3) * 4.0 : -1.0;
  if (kind == ${kind("partyGoer")} || cut >= 3.0) {
    if (open) {
      float lift = smoothstep(0.155, 0.23, h.y) * smoothstep(0.1, -0.06, h.z);
      h += lift * vec3(0.035 + 0.02 * tuft, 0.035 + 0.055 * tuft, -0.035);
      h += up * (1.0 - lift) * vec3(0.03, 0.01 + 0.03 * tuft, 0.02);
      h.x *= 1.0 - 0.06 * low;
    }
  } else if (kind == ${kind("skiInstructor")} || cut >= 2.0) {
    if (crown) h += up * vec3(h.x * 0.35, 0.012 + 0.05 * tuft, 0.03 * tuft);
    h += back * low * vec3(0.0, -0.014 * tuft, 0.02 * tuft);
  } else if (kind == ${kind("oldRacer")} || cut >= 1.0) {
    if (crown) h += up * vec3(0.0, 0.006 + 0.012 * tuft, 0.02);
    h += back * vec3(h.x * 0.15, 0.0, 0.028 + 0.034 * tuft) * smoothstep(0.24, 0.12, h.y);
  } else if (kind == ${kind("dogWalker")}) {
    float side = smoothstep(-0.045, 0.0, h.z);
    float hem = smoothstep(0.15, 0.085, h.y) * side;
    h.y -= hem * (0.045 + 0.016 * tuft);
    h.xz *= 1.0 + 0.2 * hem;
    if (crown) h.y += up * 0.012;
  } else if (kind == ${kind("teenager")}) {
    h.y -= brow * (0.012 + 0.03 * tuft) * smoothstep(0.03, -0.05, h.x);
    h.z -= brow * 0.006;
  } else if (kind == ${kind("tiredParent")}) {
    h += back * low * vec3(h.x * 0.12, -0.016 * tuft, 0.022 * tuft);
  } else if (crown) h += up * vec3(0.0, 0.02 * tuft, 0.0);
  if (open || hat == 7) return;
  float rim = hat == 1 ? ${HAT_RIM[1]} : hat == 2 ? ${HAT_RIM[2]} : ${HAT_RIM[0]};
  float loose = max(smoothstep(rim, rim - 0.035, grown.y), hat == 6 ? smoothstep(0.185, 0.205, grown.y) : 0.0);
  h = mix(grown, h, loose);
}
`;
