import { freeAfterUpload } from "../render/freeAfterUpload";
import { hiDetail, quality, smallMaps } from "../render/quality";
import { LOW_END } from "../ui/device";
import { FLOOD_TINT_GLSL } from "./floodTint";
import { halved } from "./halved";
import { paintBands } from "./paintBands";
import { VILLAGE_LIGHT_GLSL, type VillageLightMap, type VillageLightUniforms } from "./villageLight";
import * as THREE from "three";
import { artMaterial } from "../art/hooks";

/** what a lamp's glass still reflects in a power cut */
export const DEAD_LIGHT = 0.12;

export interface LightSource {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  intensity: number;
  distance: number;
  flicker?: boolean;
  /** has its own supply, so a power cut in the village leaves it on */
  ownPower?: boolean;
  highNightScale?: number;
}

/** A coarser map holds what stays lit in a power cut. Shaders that read a blurred level of it pick the level by the size of the map. */
const OWN_POWER_RES = 2048;
const OWN_POWER_RES_LOW = 1024;

export interface GlowUniforms {
  villageLight?: VillageLightUniforms;
  uGlowMap: { value: THREE.Texture | null };
  uGlowStrength: { value: number };
  uFloodStrength: { value: number };
}

export function applyGlow(mat: THREE.Material, u: GlowUniforms, half: number, opts: { groundAttr?: boolean; scale?: number; fade?: number } = {}): void {
  const uScale = { value: opts.scale ?? 1 };
  const uFade = { value: opts.fade ?? 9 };
  const spill = opts.groundAttr ? u.villageLight : undefined;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, spill);
    shader.uniforms.uGlowMap = u.uGlowMap;
    shader.uniforms.uGlowStrength = u.uGlowStrength;
    shader.uniforms.uFloodStrength = u.uFloodStrength;
    shader.uniforms.uGlowScale = uScale;
    shader.uniforms.uGlowFade = uFade;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vGWPos;
varying float vGH;
${opts.groundAttr ? "attribute float aGround;" : ""}`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
{
  vec4 gwp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  gwp = instanceMatrix * gwp;
  #endif
  gwp = modelMatrix * gwp;
  vGWPos = gwp.xyz;
  vGH = ${opts.groundAttr ? "max(gwp.y - aGround, 0.0)" : "0.0"};
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vGWPos;
varying float vGH;
uniform sampler2D uGlowMap;
uniform float uGlowStrength;
uniform float uFloodStrength;
uniform float uGlowScale;
uniform float uGlowFade;
${spill ? VILLAGE_LIGHT_GLSL : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
{
  vec2 gl2 = texture2D(uGlowMap, (vGWPos.xz + ${half.toFixed(1)}) / ${(half * 2).toFixed(1)}).rg;
  float gl = gl2.r;
  float fall = clamp(1.0 - vGH / uGlowFade, 0.0, 1.0);
  ${opts.groundAttr ? "diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 0.45, vGH));\n  totalEmissiveRadiance += diffuseColor.rgb * hemisphereLights[0].skyColor * 2.2 * (1.0 - 0.6 * smoothstep(0.3, 9.0, vGH));" : ""}
  ${spill ? "totalEmissiveRadiance += diffuseColor.rgb * villageLight(vGWPos.xz, uGlowStrength) * (1.0 - smoothstep(0.1, 2.8, vGH));" : ""}
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * gl * gl * uGlowStrength * uGlowScale * fall;
  totalEmissiveRadiance += diffuseColor.rgb * ${FLOOD_TINT_GLSL} * gl2.g * gl2.g * uFloodStrength * uGlowScale * fall;
}`,
      );
  };
  mat.customProgramCacheKey = () => `glow-${half}-${opts.groundAttr ? 1 : 0}-${spill ? 1 : 0}`;
}

interface Pool {
  x: number;
  z: number;
  r: number;
  strength: number;
  flood: boolean;
  widened: boolean;
}

export class GlowMap {
  private readonly pools: Pool[] = [];
  private s: number;
  constructor(
    private half: number,
    private res = 4096,
    readonly village?: VillageLightMap,
    /** what still shines in a power cut */
    readonly ownPower: GlowMap | null = new GlowMap(
      half,
      Math.min(res, quality.tier === "low" || LOW_END ? OWN_POWER_RES_LOW : OWN_POWER_RES),
      undefined,
      null,
    ),
  ) {
    this.s = res / (half * 2);
  }
  add(x: number, z: number, radius: number, strength: number, { flood = false, ownPower = flood }: { flood?: boolean; ownPower?: boolean } = {}): void {
    if (ownPower) this.ownPower?.add(x, z, radius, strength, { flood });
    const wanted = radius * this.s;
    const r = Math.max(1.5, wanted);
    this.pools.push({ x: (x + this.half) * this.s, z: (z + this.half) * this.s, r, strength, flood, widened: r > wanted });
  }
  private paint(g: CanvasRenderingContext2D, top: number, bottom: number): void {
    for (const { x, z, r, strength, flood, widened } of this.pools) {
      if (z + r < top || z - r > bottom) continue;
      // a pool widened to fit a coarse map would pile up with its neighbours into more light than they give
      g.globalCompositeOperation = !this.ownPower && widened ? "lighten" : "lighter";
      const fade = g.createRadialGradient(x, z, 0, x, z, r);
      const v = Math.round(255 * strength);
      const w = Math.round(v * 0.45);
      const rgb = (n: number) => (flood ? `rgb(0,${n},0)` : `rgb(${n},0,0)`);
      fade.addColorStop(0, rgb(v));
      fade.addColorStop(0.4, rgb(w));
      fade.addColorStop(1, rgb(0));
      g.fillStyle = fade;
      g.fillRect(x - r, z - r, r * 2, r * 2);
    }
  }
  build(): THREE.DataTexture {
    const small = !!this.ownPower && smallMaps();
    const size = small ? this.res / 2 : this.res;
    const px = new Uint16Array(size * size);
    paintBands(
      this.res,
      (g, top, bottom) => this.paint(g, top, bottom),
      (d, first) => {
        const from = small ? halved(d, this.res) : d;
        const at = small ? first / 4 : first;
        for (let i = 0; i < from.length; i++) px[at + i] = from[i];
      },
    );
    this.pools.length = 0;
    const t = new THREE.DataTexture(new Uint8Array(px.buffer), size, size, THREE.RGFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    freeAfterUpload(t);
    return t;
  }
}

const REACH2 = 300 * 300;
const SEARCH_S = 0.25;
const FADE_S = 0.6;
const KEEP2 = 1.2;
const JUMP2 = 40 * 40;

interface Slot {
  light: THREE.PointLight;
  source: LightSource | null;
  share: number;
  leaving: boolean;
}

/** A few real lights lent to the lamps nearest the camera. A light fades out at one lamp before it fades in at the next. */
export class LightPool {
  private slots: Slot[] = [];
  private timer = 0;
  private order: number[] = [];
  private dist = new Float32Array(0);
  private readonly nearer = (a: number, b: number): number => this.dist[a] - this.dist[b];
  private readonly seen = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0);
  private time = 0;
  private pinned: LightSource | null = null;
  private pinnedBehind: LightSource | null = null;
  strength = 1;
  villageNight = 0;
  /** 0 in a power cut: only fires, which flicker, and lamps with their own power still give light */
  mains = 1;
  constructor(
    scene: THREE.Scene,
    private sources: LightSource[],
    count = 6,
  ) {
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 20, 2);
      light.position.set(0, -9999, 0);
      scene.add(light);
      this.slots.push({ light, source: null, share: 0, leaving: false });
    }
    this.order = sources.map((_, i) => i);
  }
  add(light: LightSource): void {
    this.order.push(this.sources.push(light) - 1);
  }
  /** Keeps the last lamp for `light`. One pinned `behind` shows only while nothing else is pinned. */
  pin(light: LightSource | null, behind = false): void {
    if (!light && (behind ? this.pinnedBehind : this.pinned)) this.timer = 0;
    if (behind) this.pinnedBehind = light;
    else this.pinned = light;
  }
  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    const pin = this.pinned ?? this.pinnedBehind;
    const free = pin ? this.slots.length - 1 : this.slots.length;
    const jumped = !(this.seen.distanceToSquared(camera.position) < JUMP2);
    this.seen.copy(camera.position);
    if (pin) this.giveUpFarthest(camera.position);
    this.timer -= dt;
    if (jumped || this.timer <= 0) this.search(camera.position, free);
    const step = dt / FADE_S;
    for (let k = 0; k < free; k++) {
      const slot = this.slots[k];
      if (slot.leaving) {
        slot.share = jumped ? 0 : slot.share - step;
        if (slot.share <= 0) this.empty(slot);
      }
      if (!slot.source && !this.take(slot, free)) {
        slot.light.intensity = 0;
        continue;
      }
      if (!slot.leaving) slot.share = jumped ? 1 : Math.min(1, slot.share + step);
      this.shine(slot, k);
    }
    if (pin) this.hold(this.slots[free], pin);
  }

  private giveUpFarthest(p: THREE.Vector3): void {
    const last = this.slots[this.slots.length - 1];
    if (!last.source) return;
    let far = last;
    for (const slot of this.slots) {
      if (!slot.source) {
        far = slot;
        break;
      }
      if (slot.light.position.distanceToSquared(p) > far.light.position.distanceToSquared(p)) far = slot;
    }
    const { source, share, leaving } = last;
    last.source = far.source;
    last.share = far.share;
    last.leaving = far.leaving;
    far.source = source;
    far.share = share;
    far.leaving = leaving;
    this.timer = 0;
  }

  private search(p: THREE.Vector3, free: number): void {
    this.timer = SEARCH_S;
    const n = this.sources.length;
    if (this.dist.length !== n) this.dist = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = this.sources[i];
      this.dist[i] = (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2;
    }
    this.order.sort(this.nearer);
    const last = Math.min(free, n) - 1;
    let edge = Number.POSITIVE_INFINITY;
    for (let k = 0; k <= last; k++) {
      const i = this.order[k];
      if (this.held(this.sources[i])) continue;
      edge = Math.max(this.dist[i] * KEEP2, this.dist[this.order[last]]);
      break;
    }
    for (const slot of this.slots) {
      if (!slot.source) continue;
      const d = (slot.source.x - p.x) ** 2 + (slot.source.y - p.y) ** 2 + (slot.source.z - p.z) ** 2;
      slot.leaving = d > edge || d > REACH2;
    }
  }

  private take(slot: Slot, free: number): boolean {
    for (let k = 0; k < free && k < this.order.length; k++) {
      const i = this.order[k];
      if (this.dist[i] > REACH2) return false;
      const source = this.sources[i];
      if (this.held(source)) continue;
      slot.source = source;
      return true;
    }
    return false;
  }

  private held(source: LightSource): boolean {
    for (const slot of this.slots) if (slot.source === source) return true;
    return false;
  }

  private empty(slot: Slot): void {
    slot.source = null;
    slot.share = 0;
    slot.leaving = false;
    slot.light.intensity = 0;
  }

  private shine(slot: Slot, k: number): void {
    const s = slot.source as LightSource;
    const l = slot.light;
    l.position.set(s.x, s.y, s.z);
    l.color.copy(s.color);
    l.distance = s.distance;
    const villageNight = hiDetail() ? this.villageNight : 0;
    const power = s.flicker || s.ownPower ? 1 : this.mains;
    l.intensity = s.intensity * this.strength * power * slot.share * (1 - (1 - (s.highNightScale ?? 1)) * villageNight);
    if (!s.flicker) return;
    const t = this.time * 9 + k * 3.1;
    l.intensity *= 0.78 + 0.14 * Math.sin(t) + 0.08 * Math.sin(t * 2.7 + 1.3);
  }

  private hold(slot: Slot, pin: LightSource): void {
    this.empty(slot);
    const l = slot.light;
    l.position.set(pin.x, pin.y, pin.z);
    l.color.copy(pin.color);
    l.distance = pin.distance;
    l.intensity = pin.intensity;
  }
}

export function haloTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.15, "rgba(255,240,200,0.8)");
  g.addColorStop(0.45, "rgba(255,190,110,0.18)");
  g.addColorStop(1, "rgba(255,160,80,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function haloPoints(positions: number[], color: THREE.ColorRepresentation, size: number): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const m = new THREE.PointsMaterial({
    map: haloTexture(),
    color,
    size,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  artMaterial("lampHalos", m);
  const p = new THREE.Points(g, m);
  p.renderOrder = 10;
  return p;
}
