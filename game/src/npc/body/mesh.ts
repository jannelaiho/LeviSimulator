import { download } from "../../world/download";
import * as THREE from "three";
import { artMaterial } from "../../art/hooks";
import { FEAT, type Look } from "../rigTypes";
import { castOf, HAT, ownHat, ownJacket } from "./cast";
import type { Motion, Motions } from "./motion";
import { depthPatch, PICTURED, SAT_ON_HEM, surfacePatch } from "./shader";

type V3 = readonly [number, number, number];
export interface Joints {
  hipY: number;
  hipX: number;
  thigh: number;
  shin: number;
  torso: number;
  shX: number;
  shY: number;
  ua: number;
  fa: number;
  neck: number;
  head: number;
  arm: number;
  leg: number;
  shoulder: V3;
  elbow: V3;
  wrist: V3;
  hipAt: V3;
  knee: V3;
  ankle: V3;
  torsoY: number;
  neckY: number;
  eye: V3;
  eyeR: number;
  /** The gloved or bare hand, along the arm from the wrist: its knuckles, middle joints, and where the thumb begins across the palm. */
  fingers: { knuckle: number; middle: number; thumb: number };
}
interface Header {
  scale: number;
  bones: string[];
  joints: Joints;
  levels: { verts: number; index: number }[];
}
interface BodyData {
  joints: Joints;
  levels: THREE.BufferGeometry[];
  inverse: THREE.Matrix4[];
}

const VERTEX = 20;
export const BONES = 25;
export const TEXELS = BONES * 3 + 15;
export const BONE = {
  pelvis: 0,
  torso: 1,
  head: 2,
  upperArm: [3, 5],
  foreArm: [4, 6],
  thigh: [7, 10],
  shin: [8, 11],
  foot: [9, 12],
  hand: [23, 24],
} as const;
const HALF = { shoulder: [13, 14], elbow: [15, 16], hip: [17, 18], knee: [19, 20], neck: 21, waist: 22 } as const;
const BESIDE_HALF_BONES = [BONE.pelvis, BONE.torso, BONE.head, ...BONE.upperArm, ...BONE.foreArm, ...BONE.thigh, ...BONE.shin];

let data: BodyData | null = null;
export const bodyData = (): BodyData | null => data;

export function parseBody(file: ArrayBuffer): BodyData {
  const bytes = new DataView(file);
  const headLength = bytes.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headLength))) as Header;
  if (head.bones.length !== BONES) throw new Error("character body: wrong bone count");
  let at = 4 + headLength;
  const levels = head.levels.map(({ verts, index }) => {
    const position = new Float32Array(verts * 3);
    const normal = new Int8Array(verts * 4);
    const meta = new Uint8Array(verts * 4);
    const bone = new Uint8Array(verts * 4);
    const weight = new Uint8Array(verts * 4);
    for (let v = 0; v < verts; v++, at += VERTEX) {
      for (let k = 0; k < 3; k++) {
        position[v * 3 + k] = bytes.getInt16(at + k * 2, true) / head.scale;
        normal[v * 4 + k] = bytes.getInt8(at + 8 + k);
      }
      meta[v * 4] = bytes.getUint8(at + 6);
      meta[v * 4 + 1] = bytes.getUint8(at + 7);
      meta[v * 4 + 2] = bytes.getUint8(at + 11);
      for (let k = 0; k < 4; k++) {
        bone[v * 4 + k] = bytes.getUint8(at + 12 + k);
        weight[v * 4 + k] = bytes.getUint8(at + 16 + k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute("aMeta", new THREE.BufferAttribute(meta, 4));
    g.setAttribute("aBone", new THREE.BufferAttribute(bone, 4));
    g.setAttribute("aWeight", new THREE.BufferAttribute(weight, 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file.slice(at, at + index * 2)), 1));
    at += Math.ceil(index / 2) * 4;
    return g;
  });
  return { joints: head.joints, levels, inverse: bindPose(head.joints).map((m) => m.invert()) };
}

function bindPose(j: Joints): THREE.Matrix4[] {
  const at = (x: number, y: number) => new THREE.Matrix4().makeTranslation(x, y, 0);
  const tilt = (a: number) => new THREE.Matrix4().makeRotationZ(a);
  const b = Array.from({ length: BONES }, () => new THREE.Matrix4());
  b[BONE.pelvis] = at(0, j.hipY);
  b[BONE.torso] = at(0, j.torsoY);
  b[BONE.head] = at(0, j.neckY);
  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    const upper = at(side * j.shoulder[0], j.shoulder[1]).multiply(tilt(side * j.arm));
    const fore = upper.clone().multiply(at(0, -j.ua));
    const thigh = at(side * j.hipAt[0], j.hipAt[1]).multiply(tilt(side * j.leg));
    b[BONE.upperArm[i]] = upper;
    b[BONE.foreArm[i]] = fore;
    b[BONE.hand[i]] = fore.clone().multiply(at(0, -j.fa));
    b[BONE.thigh[i]] = thigh;
    b[BONE.shin[i]] = thigh.clone().multiply(at(0, -j.thigh));
    b[BONE.foot[i]] = at(side * j.ankle[0], j.ankle[1]);
  }
  return b;
}

export async function loadBody(): Promise<void> {
  if (data) return;
  data = parseBody(await download(new URL("./character.bin", import.meta.url).href));
}

/** The Blender-made racer: 28 bytes a vertex, its own picture, and a second shape for Comic strip. */
const PICTURED_VERTEX = 28;
let pictured: (BodyData & { picture: THREE.Texture }) | null = null;
export const picturedData = (): typeof pictured => pictured;
export async function loadPictured(comic: boolean): Promise<void> {
  if (pictured || !data) return;
  const url = comic ? new URL("./racer-comic.webp", import.meta.url) : new URL("./racer-painted.webp", import.meta.url);
  const [file, picture] = await Promise.all([download(new URL("./racer.bin", import.meta.url).href), new THREE.TextureLoader().loadAsync(url.href)]);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.flipY = false;
  picture.anisotropy = 4;
  const bytes = new DataView(file);
  const headLength = bytes.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, headLength))) as Header;
  let at = 4 + headLength;
  const levels = head.levels.map(({ verts, index }) => {
    const position = new Float32Array(verts * 3);
    const normal = new Int8Array(verts * 4);
    const meta = new Uint8Array(verts * 4);
    const bone = new Uint8Array(verts * 4);
    const weight = new Uint8Array(verts * 4);
    const uv = new Uint16Array(verts * 2);
    for (let v = 0; v < verts; v++, at += PICTURED_VERTEX) {
      for (let k = 0; k < 3; k++) {
        position[v * 3 + k] = bytes.getInt16(at + (comic ? 20 : 0) + k * 2, true) / head.scale;
        normal[v * 4 + k] = bytes.getInt8(at + 6 + k);
      }
      meta.set([PICTURED, 0, 255, bytes.getUint8(at + 9)], v * 4);
      for (let k = 0; k < 4; k++) {
        bone[v * 4 + k] = bytes.getUint8(at + 10 + k);
        weight[v * 4 + k] = bytes.getUint8(at + 14 + k);
      }
    }
    for (let v = 0; v < verts; v++, at += 4) {
      uv[v * 2] = bytes.getUint16(at, true);
      uv[v * 2 + 1] = bytes.getUint16(at + 2, true);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(position, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute("aMeta", new THREE.BufferAttribute(meta, 4));
    g.setAttribute("aBone", new THREE.BufferAttribute(bone, 4));
    g.setAttribute("aWeight", new THREE.BufferAttribute(weight, 4, true));
    g.setAttribute("aPictureAt", new THREE.BufferAttribute(uv, 2, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(file.slice(at, at + index * 2)), 1));
    at += Math.ceil(index / 2) * 4;
    return g;
  });
  pictured = { joints: data.joints, inverse: data.inverse, levels, picture };
}

const NO_COLOR = new THREE.Color("#4a3426");

export class BodyMeshes {
  readonly meshes: THREE.Mesh[] = [];
  readonly motions: Motions = new WeakMap();
  private readonly rows: THREE.InstancedBufferAttribute[] = [];
  private readonly counts: number[] = [];
  private readonly bones: { value: THREE.DataTexture };
  private array: Float32Array;
  private height: number;
  private readonly bone = Array.from({ length: BONES }, () => new THREE.Matrix4());
  private readonly turn = Array.from({ length: BONES }, () => new THREE.Quaternion());
  private readonly size = Array.from({ length: BONES }, () => new THREE.Vector3());
  private n = 0;

  constructor(
    private readonly capacity: number,
    name: string,
    private readonly body: BodyData,
    uniforms: { glow: { value: number }; time: { value: number } },
    picture: THREE.Texture | null = null,
  ) {
    this.height = Math.min(16, capacity);
    this.array = new Float32Array(TEXELS * this.height * 4);
    this.bones = { value: this.newTexture() };
    const shared = { ...(picture && { uPicture: { value: picture } }), uBones: this.bones, uNpcGlow: uniforms.glow, uNpcTime: uniforms.time };
    const surface = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
    surface.defines = { ...(surface.defines ?? {}), STYLE_RIM: "", ...(picture && { PICTURED: "" }) };
    surface.onBeforeCompile = (sh) => surfacePatch(sh, shared, body.joints);
    surface.customProgramCacheKey = () => "character-body";
    artMaterial("body", surface);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    if (picture) depth.defines = { ...(depth.defines ?? {}), PICTURED: "" };
    depth.onBeforeCompile = (sh) => depthPatch(sh, shared, body.joints);
    depth.customProgramCacheKey = () => "character-body-depth";
    artMaterial("bodyShadow", depth);
    body.levels.forEach((level, i) => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = level.index;
      for (const [k, a] of Object.entries(level.attributes)) g.setAttribute(k, a);
      const row = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      row.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute("aRow", row);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const m = new THREE.Mesh(g, surface);
      m.customDepthMaterial = depth;
      m.frustumCulled = false;
      m.userData.crowd = true;
      m.visible = false;
      m.name = `${name}-body-${i}`;
      this.rows.push(row);
      this.counts.push(0);
      this.meshes.push(m);
    });
  }

  private newTexture(): THREE.DataTexture {
    return new THREE.DataTexture(this.array, TEXELS, this.height, THREE.RGBAFormat, THREE.FloatType);
  }

  /** The whole texture is uploaded every frame, so it only gets as tall as the crowd needs. */
  private grow(): void {
    this.height = Math.min(this.capacity, this.height * 2);
    const old = this.array;
    this.array = new Float32Array(TEXELS * this.height * 4);
    this.array.set(old);
    this.bones.value.dispose();
    this.bones.value = this.newTexture();
  }

  begin(): void {
    this.n = 0;
    this.counts.fill(0);
  }

  set(bone: number, m: THREE.Matrix4, wide = 1): void {
    const b = this.bone[bone].copy(m);
    if (wide !== 1) b.scale(_v.set(wide, 1, wide));
    b.multiply(this.body.inverse[bone]);
  }

  /** Bones that sit halfway between two others keep a bent elbow or knee round. */
  private joints(level: number): void {
    const j = this.body.joints;
    if (level <= 1) for (const b of BESIDE_HALF_BONES) this.bone[b].decompose(_p, this.turn[b], this.size[b]);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.between(level, HALF.shoulder[i], BONE.torso, BONE.upperArm[i], side * j.shoulder[0], j.shoulder[1]);
      this.between(level, HALF.elbow[i], BONE.upperArm[i], BONE.foreArm[i], side * j.elbow[0], j.elbow[1]);
      this.between(level, HALF.hip[i], BONE.pelvis, BONE.thigh[i], side * j.hipAt[0], j.hipAt[1]);
      this.between(level, HALF.knee[i], BONE.thigh[i], BONE.shin[i], side * j.knee[0], j.knee[1]);
    }
    this.between(level, HALF.neck, BONE.torso, BONE.head, 0, j.neckY);
    this.between(level, HALF.waist, BONE.pelvis, BONE.torso, 0, j.torsoY);
  }

  private between(level: number, out: number, a: number, b: number, x: number, y: number): void {
    const h = this.bone[out];
    if (level > 1) {
      h.copy(this.bone[b]);
      return;
    }
    _q.copy(this.turn[a]).slerp(this.turn[b], 0.5);
    h.compose(_p, _q, _s.copy(this.size[a]).lerp(this.size[b], 0.5));
    const to = this.bone[b].elements;
    const e = h.elements;
    for (let r = 0; r < 3; r++) e[12 + r] = to[r] * x + to[4 + r] * y + to[12 + r] - (e[r] * x + e[4 + r] * y);
  }

  commit(
    level: number,
    look: Look,
    features: number,
    expression: number,
    flames: boolean,
    sway: number,
    sitting: number,
    underRoof: number,
    fistL: number,
    fistR: number,
    motion: Motion | undefined,
  ): void {
    if (this.n >= this.capacity) return;
    if (this.n >= this.height) this.grow();
    this.joints(level);
    const a = this.array;
    let o = this.n * TEXELS * 4;
    for (let b = 0; b < BONES; b++) {
      const e = this.bone[b].elements;
      for (let r = 0; r < 3; r++) {
        a[o++] = e[r];
        a[o++] = e[4 + r];
        a[o++] = e[8 + r];
        a[o++] = e[12 + r];
      }
    }
    o = this.color(o, look.jacket);
    o = this.color(o, look.pants);
    o = this.color(o, look.hat);
    o = this.color(o, look.glove);
    a[o - 1] = fistL;
    o = this.color(o, look.boot);
    a[o - 1] = fistR;
    o = this.color(o, look.scarf);
    a[o - 1] = 1 + (motion?.sway ?? 0);
    o = this.color(o, look.skin);
    a[o - 1] = 1 + (motion?.bounce ?? 0);
    o = this.color(o, look.accent ?? look.jacket);
    a[o - 1] = underRoof;
    o = this.color(o, look.hair ?? NO_COLOR);
    a[o++] = look.seed ?? 0.37;
    a[o++] = sway;
    const c = castOf(look);
    a[o++] = flames ? 1 : 0;
    a[o++] = c.kind;
    const hat = look.hatless && !look.bare ? HAT.none : ownHat(c, look) && !look.bare ? c.hat : look.hatType;
    const shown = hat === HAT.hood ? features & ~FEAT.PONYTAIL : features;
    a[o++] = (expression === 1 ? shown | FEAT.MOUTH_O : shown & ~FEAT.MOUTH_O) & 0xffffff; // a float holds 24 bits exactly
    const dressed = ownJacket(c, look);
    a[o++] = hat;
    a[o++] = look.bare ? 2 : look.knit ? 1 : 0;
    a[o++] = c.scarf + c.glasses * 2;
    a[o++] = c.belly;
    const hem = dressed ? c.hem : 1;
    a[o++] = hem + (Math.min(hem, SAT_ON_HEM) - hem) * sitting;
    a[o++] = dressed ? c.flare * (1 - sitting) : 0;
    a[o++] = c.ears;
    a[o++] = c.headWide;
    a[o++] = c.headLong;
    a[o++] = c.jaw;
    a[o++] = c.brow;
    a[o++] = c.nose;
    a[o++] = c.noseDrop;
    a[o++] = dressed ? c.dirt : 0;
    a[o++] = (dressed ? c.cloth : 0) + c.goggleTan * 0.5;
    a[o++] = c.lid;
    a[o++] = c.age;
    a[o++] = expression === 2 ? 1 : c.mouth;
    a[o++] = c.stubble;
    this.rows[level].array[this.counts[level]++] = this.n++;
  }

  private color(o: number, c: THREE.Color): number {
    const a = this.array;
    a[o] = c.r;
    a[o + 1] = c.g;
    a[o + 2] = c.b;
    a[o + 3] = 1;
    return o + 4;
  }

  end(): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      const n = this.counts[i];
      (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
      m.visible = n > 0;
      if (!n) continue;
      this.rows[i].clearUpdateRanges();
      this.rows[i].addUpdateRange(0, n);
      this.rows[i].needsUpdate = true;
    }
    if (this.n) this.bones.value.needsUpdate = true;
  }
}
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
