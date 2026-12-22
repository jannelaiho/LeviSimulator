import * as THREE from "three";
import type { Look } from "../npc/rigTypes";
import { DEPTH_SKIN, FABRIC_F, FABRIC_PARS_F, HAIR_F, PERSON_PARS_V, SKIN_F, SKIN_LIGHT_F, SURROUND_F } from "./peopleShader";

export const BONES = 13;
const TEXELS = BONES * 3;
const TROUSERS = 1;
/** Rig-space pivots the bodies were posed on when they were built; they must match JOINTS in the asset script. */
export const REAL_RIG = { neckY: 0.56, shoulderX: 0.178, shoulderY: 0.45, uarm: 0.28, farm: 0.25 };
const PIVOT: readonly (readonly [number, number, number])[] = [
  [0, 0.92, 0],
  [0, 0.97, 0],
  [0, 1.53, 0],
  [-0.178, 1.42, 0],
  [0.178, 1.42, 0],
  [-0.178, 1.14, 0],
  [0.178, 1.14, 0],
  [-0.1, 0.92, 0],
  [0.1, 0.92, 0],
  [-0.1, 0.5, 0],
  [0.1, 0.5, 0],
  [-0.1, 0.08, 0],
  [0.1, 0.08, 0],
];

interface GroupInfo {
  n: number;
  i: number;
  pos: number;
  nor: number;
  uv: number;
  bi: number;
  bw: number;
  tag: number;
  idx: number;
}
type PersonFile = { groups: Record<"gear" | "skin" | "eye" | "hair", GroupInfo> };

async function loadPerson(name: string): Promise<Map<string, THREE.BufferGeometry>> {
  const [head, bin] = await Promise.all([
    fetch(`/realistic/${name}.json`).then((r) => r.json() as Promise<PersonFile>),
    fetch(`/realistic/${name}.bin`).then((r) => r.arrayBuffer()),
  ]);
  const out = new Map<string, THREE.BufferGeometry>();
  for (const [key, g] of Object.entries(head.groups)) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Int16Array(bin, g.pos, g.n * 4), 4, true));
    geo.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(bin, g.nor, g.n * 4), 4, true));
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(bin, g.uv, g.n * 2), 2));
    const bones = new Uint8Array(bin, g.bi, g.n * 4);
    const weights = new Uint8Array(bin, g.bw, g.n * 4);
    const tags = new Uint8Array(bin, g.tag, g.n * 4);
    for (let i = 0; i < bones.length; i++) if (key === "gear" && tags[i - (i % 4)] === TROUSERS && bones[i] >= 3 && bones[i] <= 6) weights[i] = 0;
    geo.setAttribute("aBone", new THREE.BufferAttribute(bones, 4));
    geo.setAttribute("aWeight", new THREE.BufferAttribute(weights, 4, true));
    geo.setAttribute("aTag", new THREE.BufferAttribute(tags, 4));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, g.idx, g.i), 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.2);
    out.set(key, geo);
  }
  return out;
}

const files = new Map<string, Promise<Map<string, THREE.BufferGeometry>>>();
function person(name: string): Promise<Map<string, THREE.BufferGeometry>> {
  let p = files.get(name);
  if (!p) files.set(name, (p = loadPerson(name)));
  return p;
}

const textures = new Map<string, THREE.Texture>();
function texture(file: string): THREE.Texture {
  let t = textures.get(file);
  if (!t) {
    t = new THREE.TextureLoader().load(`/realistic/${file}`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    textures.set(file, t);
  }
  return t;
}

function skinned(m: THREE.Material, bones: { value: THREE.DataTexture }, frag?: (f: string) => string): void {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = bones;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${PERSON_PARS_V}`)
      .replace("#include <beginnormal_vertex>", "mat4 personM = personSkin();\nvec3 objectNormal = mat3(personM) * normal.xyz;")
      .replace("#include <begin_vertex>", "vec3 transformed = personPlace();");
    if (frag) sh.fragmentShader = frag(sh.fragmentShader);
  };
}

export interface PersonStyle {
  dyed: THREE.Color;
  jacket: THREE.Color;
  pants: THREE.Color;
  hat: THREE.Color;
  boot: THREE.Color;
  accent: THREE.Color;
  skin: THREE.Color;
  seed: number;
}

/** How worn the clothes are, and whose: 0.7 the snowmobile guide, 1 the lift mechanic. */
const WORK: Record<string, number> = { guide: 0.7, mech: 1 };
const _m = new THREE.Matrix4();

/** Draws up to `cap` clothed people of one body in four draw calls, whatever the count. */
export class RealPeople {
  readonly group = new THREE.Group();
  ready = false;
  private work = 0;
  private n = 0;
  private bones: Float32Array;
  private tex: THREE.DataTexture;
  private meshes: THREE.InstancedMesh[] = [];
  private cols: THREE.InstancedBufferAttribute[] = [];

  constructor(
    readonly cap: number,
    detail: "" | "-lite" | "-far",
    sex: "m" | "f" | "mech" | "guide",
  ) {
    this.group.name = "real-people";
    this.work = WORK[sex] ?? 0;
    this.bones = new Float32Array(TEXELS * cap * 4);
    this.tex = new THREE.DataTexture(this.bones, TEXELS, cap, THREE.RGBAFormat, THREE.FloatType);
    this.tex.needsUpdate = true;
    for (let i = 0; i < 5; i++) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      this.cols.push(a);
    }
    void person(`person-${sex}${detail}`).then((g) => this.build(g, sex));
  }

  private build(geos: Map<string, THREE.BufferGeometry>, sex: string): void {
    const bones = { value: this.tex };
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    skinned(depth, bones);
    depth.customProgramCacheKey = () => DEPTH_SKIN;
    for (const [key, src] of geos) {
      const geo = src.clone();
      ["iJacket", "iPants", "iHat", "iBoot", "iSkin"].forEach((name, i) => geo.setAttribute(name, this.cols[i]));
      const mat = this.material(key, sex, bones);
      const im = new THREE.InstancedMesh(geo, mat, this.cap);
      for (let i = 0; i < this.cap; i++) im.setMatrixAt(i, _m.identity());
      im.name = `real-${key}`;
      im.frustumCulled = false;
      im.count = 0;
      im.customDepthMaterial = depth;
      if (key === "hair" || key === "eye") im.userData.noShadow = true;
      this.meshes.push(im);
      this.group.add(im);
    }
    this.ready = true;
  }

  private material(key: string, sex: string, bones: { value: THREE.DataTexture }): THREE.Material {
    if (key === "gear") {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
      skinned(m, bones, (f) =>
        f
          .replace("#include <common>", `#include <common>\n${FABRIC_PARS_F}`)
          .replace("#include <normal_fragment_maps>", FABRIC_F)
          .replace("#include <roughnessmap_fragment>", "float roughnessFactor = 0.7;")
          .replace("#include <metalnessmap_fragment>", "float metalnessFactor = 0.0;")
          .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SURROUND_F}`),
      );
      m.customProgramCacheKey = () => "real-gear";
      return m;
    }
    if (key === "skin") {
      const m = new THREE.MeshStandardMaterial({ map: texture(`skin-${sex}.jpg`), roughness: 0.5 });
      skinned(m, bones, (f) =>
        f
          .replace("#include <common>", `#include <common>\n${FABRIC_PARS_F}`)
          .replace("#include <normal_fragment_maps>", SKIN_F)
          .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SKIN_LIGHT_F}${SURROUND_F}`),
      );
      m.customProgramCacheKey = () => "real-skin";
      return m;
    }
    if (key === "eye") {
      const m = new THREE.MeshStandardMaterial({ map: texture("eye.jpg"), roughness: 0.12, color: 0xc9c4c0 });
      skinned(m, bones, (f) => f.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SURROUND_F}`));
      m.customProgramCacheKey = () => "real-eye";
      return m;
    }
    const long = sex === "guide";
    const m = new THREE.MeshStandardMaterial({
      map: texture(long ? "hair-guide.png" : "brow.png"),
      roughness: long ? 0.62 : 0.8,
      color: long ? 0xb09a86 : 0x9a8470,
      transparent: true,
      alphaTest: long ? 0.12 : 0.08,
      side: THREE.DoubleSide,
      depthWrite: long,
    });
    skinned(
      m,
      bones,
      long
        ? (f) => f.replace("#include <common>", `#include <common>\n${FABRIC_PARS_F}`).replace("#include <map_fragment>", `#include <map_fragment>\n${HAIR_F}`)
        : undefined,
    );
    m.customProgramCacheKey = () => (long ? "real-hair-long" : "real-hair");
    return m;
  }

  get full(): boolean {
    return this.n >= this.cap;
  }

  begin(): void {
    this.n = 0;
  }

  add(m: readonly THREE.Matrix4[], s: PersonStyle, onSkis: boolean): boolean {
    if (!this.ready || this.n >= this.cap) return false;
    const k = this.n++;
    const o = k * TEXELS * 4;
    const b = this.bones;
    for (let i = 0; i < BONES; i++) {
      const e = m[i].elements;
      const [px, py, pz] = PIVOT[i];
      for (let r = 0; r < 3; r++) {
        const q = o + i * 12 + r * 4;
        b[q] = e[r];
        b[q + 1] = e[r + 4];
        b[q + 2] = e[r + 8];
        b[q + 3] = e[r + 12] - (e[r] * px + e[r + 4] * py + e[r + 8] * pz);
      }
    }
    const put = (a: THREE.InstancedBufferAttribute, c: THREE.Color, w: number) => a.setXYZW(k, c.r, c.g, c.b, w);
    put(this.cols[0], s.jacket, k);
    put(this.cols[1], s.pants, onSkis ? 2 : 1);
    put(this.cols[2], s.hat, s.seed);
    put(this.cols[3], s.boot, this.work);
    put(this.cols[4], s.skin, 0);
    return true;
  }

  end(): void {
    for (const m of this.meshes) {
      m.count = this.n;
      m.visible = this.n > 0;
    }
    if (!this.n) return;
    this.tex.needsUpdate = true;
    for (const c of this.cols) c.needsUpdate = true;
  }
}

const _hsl = { h: 0, s: 0, l: 0 };
/** Dye as cloth takes it: the palette's pure hues lose some chroma and brightness. */
function dye(c: THREE.Color, sat: number, light: number): THREE.Color {
  c.getHSL(_hsl);
  return new THREE.Color().setHSL(_hsl.h, _hsl.s * sat, Math.min(_hsl.l * light, 0.62));
}
const styles = new WeakMap<Look, PersonStyle>();
export function styleOf(look: Look): PersonStyle {
  let s = styles.get(look);
  if (!s || !s.dyed.equals(look.jacket)) {
    s = {
      dyed: look.jacket.clone(),
      jacket: dye(look.jacket, 0.62, 0.85),
      pants: dye(look.pants, 0.55, 0.85),
      hat: dye(look.hat, 0.55, 0.85),
      boot: dye(look.boot, 0.35, 0.45),
      accent: dye(look.accent ?? look.jacket, 0.7, 0.7),
      skin: look.skin,
      seed: look.seed ?? 0.37,
    };
    styles.set(look, s);
  }
  return s;
}
