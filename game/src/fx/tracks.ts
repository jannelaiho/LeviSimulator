// Dynamic tracks in the snow: footprints, ski grooves, butt-slide / fall trenches, carve spray and tyre /
// snowmobile / groomer tracks from the local player, remote players and nearby NPCs and traffic.
//
// One instanced mesh of small terrain-conforming quads (a ring buffer, capped per quality tier). Each quad
// samples a canvas-built atlas (R = depression depth, G = raised lip) and is drawn with "modulate 2x" blending
// (dst * 2 * src): it only darkens / brightens the snow already rendered underneath, so it matches the
// terrain, roads, lamp light and night automatically. The atlas height is lit against the scene's key light
// (low polar twilight / moon) for a pressed-in look, with a blue-grey tint in the hollows.
//
// Heights are computed in the vertex shader exactly like the terrain (same height texture, near-field micro
// relief and coarse-mesh morph, road ribbon lift) so the decals hug the ground; plus a pull toward the camera.
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { SimState } from "../sim";
import type { RemotePlayer } from "../net/remotes";
import { F, mountFromWire } from "../net/protocol"; // (ride) mountFromWire
import { rideNow } from "../player/rideNow";
import { HEIGHT_GLSL, type TerrainUniforms, type Heightfield } from "../world/terrain";
import { VEHICLE_SPECS, vehicleSink } from "../sim/vehicle";
import type { VehicleKind } from "../sim/driveTypes";
import { npcBodies, npcCars } from "../drive/npcBridge";
import { quality, type Tier } from "../render/quality";
import { initSnowDepth, snowSoftness } from "./snowDepth";

/** world internals this needs (src/world/index.ts `ground`) */
export interface TrackGround {
  hf: Heightfield;
  uniforms: TerrainUniforms;
  heightTex: THREE.Texture;
  detailTex: THREE.Texture;
}

// ---------------------------------------------------------------- atlas
const TILE = 256,
  COLS = 4,
  ROWS = 2;
const enum T {
  Boot = 0,
  Posthole = 1,
  Ski = 2,
  Tyre = 3,
  Sled = 4, // snowmobile: lugged belt + two ski lines
  Trench = 5,
  Spray = 6,
  Lugs = 7, // groomer / snowcat track
}

type Draw = (c: CanvasRenderingContext2D, ox: number, oy: number) => void;

function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function makeAtlas(): THREE.DataTexture {
  const W = TILE * COLS,
    H = TILE * ROWS;
  const out = new Uint8Array(W * H * 4);
  /** render one channel of one tile; tiled ones are drawn 3x on a tall canvas and the middle copy kept */
  const tile = (index: number, ch: number, tiled: boolean, blur: number, draw: Draw) => {
    const c = document.createElement("canvas");
    c.width = TILE;
    c.height = tiled ? TILE * 3 : TILE;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.fillStyle = "#000";
    x.fillRect(0, 0, c.width, c.height);
    x.filter = blur > 0 ? `blur(${blur}px)` : "none";
    if (tiled) for (let k = 0; k < 3; k++) draw(x, 0, k * TILE);
    else draw(x, 0, 0);
    const d = x.getImageData(0, tiled ? TILE : 0, TILE, TILE).data;
    const tx = (index % COLS) * TILE,
      ty = Math.floor(index / COLS) * TILE;
    for (let y = 0; y < TILE; y++)
      for (let xx = 0; xx < TILE; xx++) {
        const v = d[(y * TILE + xx) * 4];
        out[((ty + y) * W + tx + xx) * 4 + ch] = Math.max(out[((ty + y) * W + tx + xx) * 4 + ch], v);
      }
  };
  const gray = (v: number) => `rgb(${v},${v},${v})`;
  const ell = (c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rot = 0) => {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    c.fill();
  };
  // ---- 0 boot print (forward = top), right foot (left is mirrored in the shader)
  const sole = (c: CanvasRenderingContext2D, ox: number, oy: number, grow = 0) => {
    ell(c, ox + 132, oy + 80, 46 + grow, 62 + grow, 0.08);
    ell(c, ox + 122, oy + 186, 38 + grow, 50 + grow);
    c.fillRect(ox + 92 - grow, oy + 90, 64 + grow * 2, 90);
  };
  tile(T.Boot, 0, false, 3, (c, ox, oy) => {
    c.fillStyle = gray(200);
    sole(c, ox, oy);
    // lug pattern: deeper bars across the sole
    c.save();
    c.beginPath();
    c.ellipse(ox + 132, oy + 80, 44, 60, 0.08, 0, Math.PI * 2);
    c.ellipse(ox + 122, oy + 186, 36, 48, 0, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = gray(255);
    for (let y = 26; y < 240; y += 17) {
      if (y > 128 && y < 146) continue; // arch
      c.fillRect(ox + 70, oy + y, 130, 8);
    }
    c.restore();
  });
  tile(T.Boot, 1, false, 6, (c, ox, oy) => {
    c.fillStyle = gray(150);
    sole(c, ox, oy, 12);
    c.globalCompositeOperation = "destination-out";
    sole(c, ox, oy, 0);
    c.globalCompositeOperation = "source-over";
  });
  // ---- 1 deep posthole: boot hole at the front, drag trench behind, broken lumpy rim
  tile(T.Posthole, 0, false, 7, (c, ox, oy) => {
    c.fillStyle = gray(150);
    c.beginPath();
    c.moveTo(ox + 100, oy + 250);
    c.quadraticCurveTo(ox + 90, oy + 120, ox + 98, oy + 70);
    c.lineTo(ox + 158, oy + 70);
    c.quadraticCurveTo(ox + 166, oy + 120, ox + 156, oy + 250);
    c.fill();
    c.fillStyle = gray(255);
    ell(c, ox + 128, oy + 74, 44, 56);
    ell(c, ox + 126, oy + 120, 38, 40);
  });
  tile(T.Posthole, 1, false, 5, (c, ox, oy) => {
    const r = rnd(7);
    c.fillStyle = gray(200);
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2;
      const front = Math.sin(a) < 0; // top half
      const rx = front ? 62 : 46,
        ry = front ? 72 : 120;
      const cy = front ? 80 : 150;
      ell(c, ox + 128 + Math.cos(a) * rx * (1 + r() * 0.15), oy + cy + Math.sin(a) * ry * (1 + r() * 0.08), 7 + r() * 10, 7 + r() * 9);
    }
    c.globalCompositeOperation = "destination-out";
    c.fillStyle = "#fff";
    ell(c, ox + 128, oy + 80, 46, 58);
    c.fillRect(ox + 98, oy + 80, 60, 180);
    c.globalCompositeOperation = "source-over";
  });
  // ---- 2 ski grooves (two skis, ~0.18 m apart on a 0.45 m wide tile)
  tile(T.Ski, 0, true, 2, (c, ox, oy) => {
    c.fillStyle = gray(235);
    c.fillRect(ox + 66, oy, 22, TILE);
    c.fillRect(ox + 168, oy, 22, TILE);
  });
  tile(T.Ski, 1, true, 4, (c, ox, oy) => {
    c.fillStyle = gray(130);
    for (const x0 of [56, 86, 158, 188]) c.fillRect(ox + x0, oy, 12, TILE);
  });
  // ---- 3 tyre tread: a band with chevron blocks
  tile(T.Tyre, 0, true, 2, (c, ox, oy) => {
    c.fillStyle = gray(150);
    c.fillRect(ox + 30, oy, 196, TILE);
    c.fillStyle = gray(255);
    for (let y = -32; y < TILE + 32; y += 32) {
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(ox + 128 + s * 6, oy + y);
        c.lineTo(ox + 128 + s * 92, oy + y + 14);
        c.lineTo(ox + 128 + s * 92, oy + y + 28);
        c.lineTo(ox + 128 + s * 6, oy + y + 14);
        c.fill();
      }
    }
  });
  tile(T.Tyre, 1, true, 4, (c, ox, oy) => {
    c.fillStyle = gray(150);
    c.fillRect(ox + 10, oy, 16, TILE);
    c.fillRect(ox + 230, oy, 16, TILE);
  });
  // ---- 4 snowmobile: lugged belt in the middle, ski runners at the edges
  tile(T.Sled, 0, true, 2, (c, ox, oy) => {
    c.fillStyle = gray(140);
    c.fillRect(ox + 84, oy, 88, TILE);
    c.fillStyle = gray(255);
    for (let y = 0; y < TILE; y += 21) c.fillRect(ox + 84, oy + y, 88, 9);
    c.fillStyle = gray(200);
    c.fillRect(ox + 6, oy, 10, TILE);
    c.fillRect(ox + 240, oy, 10, TILE);
  });
  tile(T.Sled, 1, true, 4, (c, ox, oy) => {
    c.fillStyle = gray(140);
    c.fillRect(ox + 70, oy, 12, TILE);
    c.fillRect(ox + 174, oy, 12, TILE);
  });
  // ---- 5 trench: soft U with ragged walls (butt slide, wading, fall smear, deep ruts)
  tile(T.Trench, 0, true, 9, (c, ox, oy) => {
    const g = c.createLinearGradient(ox + 24, 0, ox + 232, 0);
    g.addColorStop(0, "#000");
    g.addColorStop(0.25, gray(190));
    g.addColorStop(0.5, gray(225));
    g.addColorStop(0.75, gray(190));
    g.addColorStop(1, "#000");
    c.fillStyle = g;
    c.fillRect(ox + 24, oy, 208, TILE);
    const r = rnd(11);
    c.fillStyle = gray(170);
    for (let i = 0; i < 18; i++) {
      const y = r() * TILE;
      ell(c, ox + (r() < 0.5 ? 40 : 216), oy + y, 10 + r() * 12, 14 + r() * 18);
    }
  });
  tile(T.Trench, 1, true, 6, (c, ox, oy) => {
    const r = rnd(5);
    c.fillStyle = gray(170);
    for (let i = 0; i < 46; i++) {
      const y = r() * TILE;
      const side = r() < 0.5;
      ell(c, ox + (side ? 16 + r() * 12 : 240 - r() * 12), oy + y, 6 + r() * 9, 6 + r() * 10);
    }
  });
  // ---- 6 carve spray: a scraped arc plus thrown snow speckles fanning out (outside of the turn = +x)
  tile(T.Spray, 0, false, 3, (c, ox, oy) => {
    c.strokeStyle = gray(150);
    c.lineWidth = 16;
    c.beginPath();
    c.arc(ox + 20, oy + 128, 100, -0.9, 0.9);
    c.stroke();
  });
  tile(T.Spray, 1, false, 1.5, (c, ox, oy) => {
    const r = rnd(3);
    for (let i = 0; i < 260; i++) {
      const a = (r() - 0.5) * 1.9;
      const d = 110 + Math.pow(r(), 0.7) * 120;
      const v = Math.round(255 * (1 - (d - 110) / 140));
      c.fillStyle = gray(Math.max(60, v));
      ell(c, ox + 20 + Math.cos(a) * d, oy + 128 + Math.sin(a) * d * 0.9, 2 + r() * 4, 2 + r() * 4);
    }
  });
  // ---- 7 groomer / tracked vehicle: full-width cleats
  tile(T.Lugs, 0, true, 2, (c, ox, oy) => {
    c.fillStyle = gray(120);
    c.fillRect(ox + 14, oy, 228, TILE);
    c.fillStyle = gray(220);
    for (let y = 0; y < TILE; y += 32) c.fillRect(ox + 14, oy + y, 228, 12);
  });
  tile(T.Lugs, 1, true, 4, (c, ox, oy) => {
    c.fillStyle = gray(140);
    c.fillRect(ox, oy, 12, TILE);
    c.fillRect(ox + 244, oy, 12, TILE);
  });
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- shader
const VERT = /* glsl */ `
uniform sampler2D uHeight, uDetail, uSurf;
uniform vec2 uOff;
uniform float uN, uCell, uHalf, uDetailR, uTime, uRange;
attribute vec4 iA; // centre x, z, forward x, z
attribute vec4 iB; // width, length, tile (+0.5 = mirrored), depth (m)
attribute vec4 iC; // birth, life, strength, repeat (m, 0 = single)
attribute vec2 iD; // along offset (m), y offset (kickers)
varying vec2 vL;     // local u (-0.5..0.5 across), along (m from the start, or v -0.5..0.5)
varying vec4 vI;     // tile, mirror, width, len-or-repeat
varying vec3 vF;     // forward x, z, fade
varying float vDepth;
${HEIGHT_GLSL}
void main() {
  float age = uTime - iC.x;
  float fade = iC.z * (1.0 - smoothstep(iC.y * 0.45, iC.y, age)) * step(-1.0, -age + iC.y);
  vec2 fw = iA.zw, rt = vec2(-fw.y, fw.x);
  vec2 xz = iA.xy + rt * (position.x * iB.x) + fw * (position.z * iB.y);
  float dc = length(xz - cameraPosition.xz);
  fade *= 1.0 - smoothstep(uRange * 0.75, uRange, dc);
  if (fade <= 0.003) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // terrain height exactly as the terrain shader (near-field patch with micro relief, coarse mesh beyond)
  float eD = max(abs(xz.x - uOff.x), abs(xz.y - uOff.y));
  vec4 sRd = texture(uSurf, (xz + uHalf) / (2.0 * uHalf));
  float y;
  if (uDetailR > 0.0 && eD < uDetailR) {
    float micro = (texture(uDetail, xz / 6.0).r - 0.5) * 0.12 + (texture(uDetail, xz / 1.7).r - 0.5) * 0.04;
    micro *= 1.0 - smoothstep(0.0, 0.05, max(sRd.b, sRd.a));
    float morph = smoothstep(uDetailR - 24.0, uDetailR - 3.0, eD);
    y = mix(hBil(xz) + micro, hCoarse(xz), morph);
  } else {
    y = max(hBil(xz), hCoarse(xz));
  }
  // (roadfeet) the road / footpath deck above the terrain (src/world/roads.ts) comes in iD.y with heightAt (roadDeck.ts)
  y += iD.y + 0.025;
  vec4 mv = modelViewMatrix * vec4(xz.x, y, xz.y, 1.0);
  float dv = length(mv.xyz);
  mv.xyz *= max(0.0, 1.0 - (0.04 + dv * 0.0007) / max(dv, 0.1));
  gl_Position = projectionMatrix * mv;
  float tiled = step(0.001, iC.w);
  vL = vec2(position.x, mix(position.z, position.z * iB.y + iD.x, tiled));
  vI = vec4(floor(iB.z), fract(iB.z) > 0.25 ? -1.0 : 1.0, iB.x, mix(iB.y, iC.w, tiled));
  vF = vec3(fw, fade);
  vDepth = iB.w;
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uLight;
uniform float uLightK;
varying vec2 vL;
varying vec4 vI;
varying vec3 vF;
varying float vDepth;
const vec2 TS = vec2(${(1 / COLS).toFixed(6)}, ${(1 / ROWS).toFixed(6)});
void main() {
  float tile = vI.x;
  bool tiled = tile == 2.0 || tile == 3.0 || tile == 4.0 || tile == 5.0 || tile == 7.0;
  float u = 0.5 + vL.x * vI.y;
  // forward = top of the tile (t = 0)
  float tt = tiled ? vL.y / vI.w : 0.5 - vL.y;
  if (!tiled && (tt < 0.0 || tt > 1.0)) discard;
  vec2 org = vec2(mod(tile, ${COLS}.0), floor(tile / ${COLS}.0)) * TS;
  vec2 pad = TS * (2.0 / ${TILE}.0);
  vec2 lc = vec2(u, tiled ? fract(tt) : tt);
  vec2 uv = org + pad + lc * (TS - 2.0 * pad);
  vec2 gdx = dFdx(vec2(u, tt)) * TS, gdy = dFdy(vec2(u, tt)) * TS;
  vec2 e = TS / ${TILE}.0 * 2.0;
  vec4 c0 = textureGrad(uAtlas, uv, gdx, gdy);
  float a = c0.r + c0.g;
  if (a < 0.004) discard;
  vec4 cu = textureGrad(uAtlas, uv + vec2(e.x, 0.0), gdx, gdy);
  vec4 cv = textureGrad(uAtlas, uv + vec2(0.0, e.y), gdx, gdy);
  // height: lip up, depression down (relative units)
  float h0 = c0.g * 0.3 - c0.r, hu = cu.g * 0.3 - cu.r, hv = cv.g * 0.3 - cv.r;
  // slope in metres per metre: (dh / d texel) * depth / (metres per texel)
  float mU = vI.z * 2.0 / ${TILE}.0, mV = vI.w * 2.0 / ${TILE}.0;
  float gu = (hu - h0) * vDepth / mU * vI.y;
  float gv = (hv - h0) * vDepth / mV * (tiled ? 1.0 : -1.0);
  vec2 fw = vF.xy, rt = vec2(-fw.y, fw.x);
  vec2 g = rt * gu + fw * gv;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float flat0 = max(uLight.y, 0.0);
  float shade = clamp(1.0 + (max(dot(n, uLight), 0.0) - flat0) * uLightK, 0.45, 1.35);
  float d = c0.r * vF.z, lip = c0.g * vF.z;
  float depthW = clamp(vDepth * 6.0, 0.35, 1.0);
  vec3 col = vec3(1.0 - d * 0.45 * depthW);
  col *= mix(vec3(1.0), vec3(0.8, 0.88, 1.0), clamp(d * depthW * 1.3, 0.0, 1.0)); // blue-grey in the hollows (lumifix: no >1 blue gain, it compounded into glowing blue streaks)
  col *= 1.0 + lip * 0.16;
  col *= mix(1.0, shade, clamp(a * 3.0, 0.0, 1.0) * vF.z);
  col = clamp(col, vec3(0.6), vec3(1.12)); // (lumifix) one decal darkens / brightens the snow by a bounded amount
  gl_FragColor = vec4(col * 0.5, 1.0);
}
`;

// ---------------------------------------------------------------- tiers
const TIER: Record<Tier, { cap: number; life: number; npc: boolean; range: number }> = {
  low: { cap: 1500, life: 90, npc: false, range: 90 },
  medium: { cap: 5000, life: 240, npc: true, range: 150 },
  high: { cap: 8000, life: 420, npc: true, range: 150 },
};
const MAX_CAP = 8000;
/** (lumifix) longest single strip quad (m) */
const STRIP_MAX = 1.5;

/** one emitter: something that leaves a trail (a walker, a ski pair, a wheel) */
interface Em {
  x: number;
  z: number;
  /** start of the current strip segment */
  sx: number;
  sz: number;
  /** metres since the last footprint */
  acc: number;
  side: number;
  along: number;
  dx: number;
  dz: number;
  seen: number;
  sprayT: number;
}

const _n = new THREE.Vector3();

export interface TrackDeps {
  scene: THREE.Scene;
  world: World & { ground: TrackGround };
  npcs: NpcSystem;
  remotes: () => Iterable<RemotePlayer>;
}

export class Tracks {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private aA: THREE.InstancedBufferAttribute;
  private aB: THREE.InstancedBufferAttribute;
  private aC: THREE.InstancedBufferAttribute;
  private aD: THREE.InstancedBufferAttribute;
  private uni: Record<string, THREE.IUniform>;
  private head = 0;
  private filled = 0;
  private cap: number;
  private lo = Infinity;
  private hi = -1;
  private wrapped = false;
  private time = 0;
  private frame = 0;
  private ems = new Map<unknown, Em>();
  private light: THREE.DirectionalLight | null = null;
  private world: World & { ground: TrackGround };

  constructor(private d: TrackDeps) {
    this.world = d.world;
    const g = d.world.ground;
    initSnowDepth(g);
    // 2 x 3 grid in the unit square (x across, z along), so long strips bend with the ground
    const pos: number[] = [];
    const idx: number[] = [];
    const NX = 2,
      NZ = 3;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) pos.push(i / NX - 0.5, 0, j / NZ - 0.5);
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i,
          b = a + 1,
          c = a + NX + 1,
          e = c + 1;
        idx.push(a, c, b, b, c, e);
      }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const mk = (n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CAP * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.aA = mk(4);
    this.aB = mk(4);
    this.aC = mk(4);
    this.aD = mk(2);
    geo.setAttribute("iA", this.aA);
    geo.setAttribute("iB", this.aB);
    geo.setAttribute("iC", this.aC);
    geo.setAttribute("iD", this.aD);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.geo = geo;
    const u = g.uniforms;
    this.uni = {
      uHeight: { value: g.heightTex },
      uDetail: { value: g.detailTex },
      uSurf: u.uSurf,
      uOff: u.uOff,
      uDetailR: u.uDetailR,
      uN: { value: g.hf.n },
      uCell: { value: g.hf.cell },
      uHalf: { value: g.hf.half },
      uTime: { value: 0 },
      uRange: { value: 150 },
      uAtlas: { value: makeAtlas() },
      uLight: { value: new THREE.Vector3(0, 0.3, 1).normalize() },
      uLightK: { value: 2.0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide, // the (u, along) frame is mirrored relative to (x, z)
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "snow-tracks";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // after the (transparent) footpath ribbons
    this.mesh.matrixAutoUpdate = false;
    d.scene.add(this.mesh);
    this.cap = TIER[quality.tier].cap;
    quality.onChange((t) => {
      this.cap = TIER[t].cap;
      this.head = this.filled = 0;
      this.geo.instanceCount = 0;
      this.layers.clear(); // (lumifix)
    });
    d.scene.traverse((o) => {
      if (!this.light && (o as THREE.DirectionalLight).isDirectionalLight) this.light = o as THREE.DirectionalLight;
    });
  }

  /** (forest) An animal paw / hoof print at (x, z) heading (fx, fz); size 1 = a fox (src/npc/forestLife.ts). */
  paw(x: number, z: number, fx: number, fz: number, size = 1): void {
    if (snowSoftness(x, z) < 0.2) return; // nothing on packed roads
    this.push(x, z, fx, fz, 0.09 * size, 0.2 * size, T.Posthole, false, 0.05 + 0.03 * size, 0.7, TIER[quality.tier].life, 0, 0);
  }

  /** snow softness at a point (debug) */
  softAt(x: number, z: number): number {
    return snowSoftness(x, z);
  }

  /** number of live decals (debug) */
  get count(): number {
    return this.filled;
  }

  // ---------------------------------------------------------------- emitting
  /**
   * (lumifix) Layer budget: the decals blend "modulate 2x", so N quads over the same spot multiply (a lit lip
   * x1.5 ten times = x60, a hollow x0.55 ten times = black). NPCs pacing the same lines (Lumisota fighters
   * going fort <-> snow pile for minutes) stacked 40 deep and drew long glowing blue/white streaks under bloom.
   * At most `layerCap` live decals per ~0.8 m cell; the count drains as they expire.
   */
  private layers = new Map<number, { n: number; t: number; life: number }>();
  private layerCap = 3;
  private layerOk(x: number, z: number, life: number): boolean {
    const k = ((Math.floor(x / 0.8) & 0xffff) << 16) | (Math.floor(z / 0.8) & 0xffff);
    let c = this.layers.get(k);
    if (!c) this.layers.set(k, (c = { n: 0, t: this.time, life }));
    else if (this.time - c.t > c.life) {
      c.n = 0;
      c.t = this.time;
    }
    if (c.n >= this.layerCap) return false;
    c.n++;
    c.life = Math.max(c.life, life);
    return true;
  }

  private push(
    x: number,
    z: number,
    fx: number,
    fz: number,
    w: number,
    l: number,
    tile: number,
    mirror: boolean,
    depth: number,
    strength: number,
    life: number,
    rep: number,
    along: number,
  ): void {
    if (strength <= 0.01) return;
    if (!this.layerOk(x, z, life)) return; // (lumifix)
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    if (this.head === 0) this.wrapped = true;
    this.filled = Math.min(this.cap, this.filled + 1);
    const A = this.aA.array as Float32Array,
      B = this.aB.array as Float32Array,
      C = this.aC.array as Float32Array,
      D = this.aD.array as Float32Array;
    A[i * 4] = x;
    A[i * 4 + 1] = z;
    A[i * 4 + 2] = fx;
    A[i * 4 + 3] = fz;
    B[i * 4] = w;
    B[i * 4 + 1] = l;
    B[i * 4 + 2] = tile + (mirror ? 0.5 : 0);
    B[i * 4 + 3] = depth;
    C[i * 4] = this.time;
    C[i * 4 + 1] = life;
    C[i * 4 + 2] = Math.min(1, strength);
    C[i * 4 + 3] = rep;
    D[i * 2] = rep > 0 ? along % (rep * 64) : 0;
    // kickers and the road deck are part of heightAt but not of the height texture (roadfeet)
    D[i * 2 + 1] = this.world.heightAt(x, z) - this.world.ground.hf.heightAt(x, z);
    D[i * 2 + 1] += this.world.snowBankAt?.(x, z) ?? 0; // (banks) holes / grooves on the snowbank's surface
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }

  private em(key: unknown, x: number, z: number): Em {
    let e = this.ems.get(key);
    if (!e || Math.abs(e.x - x) + Math.abs(e.z - z) > 6) {
      // new, or teleported / respawned: start fresh here
      e = e ?? { x, z, sx: x, sz: z, acc: 0, side: 1, along: 0, dx: 0, dz: -1, seen: 0, sprayT: 0 };
      e.x = e.sx = x;
      e.z = e.sz = z;
      e.acc = 0;
      this.ems.set(key, e);
    }
    e.seen = this.frame;
    return e;
  }

  /** footprints (+ a wading trench in deep powder) */
  private walk(key: unknown, x: number, z: number, speed: number, life: number, npc: boolean): void {
    const e = this.em(key, x, z);
    const ddx = x - e.x,
      ddz = z - e.z;
    const d = Math.hypot(ddx, ddz);
    if (d < 0.02) return;
    e.dx += (ddx / d - e.dx) * 0.5;
    e.dz += (ddz / d - e.dz) * 0.5;
    const dl = Math.hypot(e.dx, e.dz) || 1;
    const fx = e.dx / dl,
      fz = e.dz / dl;
    e.x = x;
    e.z = z;
    e.acc += d;
    const stride = Math.min(1.15, Math.max(0.62, 0.45 + speed * 0.17));
    const bank = this.world.snowBankAt?.(x, z) ?? 0; // (banks) boot holes punched into a snowbank
    const soft = bank > 0.08 ? Math.max(snowSoftness(x, z), Math.min(1, 0.75 + bank * 0.3)) : snowSoftness(x, z);
    if (npc && soft < 0.2) {
      e.acc = Math.min(e.acc, stride); // NPCs on ploughed roads: nothing (keeps the pool for the interesting stuff)
      e.sx = x;
      e.sz = z;
      return;
    }
    if (e.acc >= stride) {
      e.acc = Math.min(e.acc - stride, stride);
      e.side = -e.side;
      const rx = -fz * e.side * 0.12,
        rz = fx * e.side * 0.12;
      const deep = soft > 0.62;
      if (deep) {
        // posthole with a drag mark behind it (the hole sits at the front of the tile)
        const k = (soft - 0.62) / 0.38;
        this.push(x + rx - fx * 0.12, z + rz - fz * 0.12, fx, fz, 0.24, 0.62, T.Posthole, e.side < 0, 0.12 + 0.14 * k, 0.85 + 0.15 * k, life, 0, 0);
      } else {
        const st = soft < 0.2 ? 0.45 : 0.75;
        this.push(x + rx, z + rz, fx, fz, 0.14, 0.32, T.Boot, e.side < 0, soft < 0.2 ? 0.02 : 0.045, st, soft < 0.2 ? life * 0.5 : life, 0, 0);
      }
    }
    // scuffed trench in deep powder
    if (soft > 0.7 && bank <= 0.05) this.strip(e, x, z, 1.1, 0.55, T.Trench, 0.1 * soft, (0.75 * (soft - 0.6)) / 0.4, life, 1.4, 0, 0);
    else {
      e.sx = x;
      e.sz = z;
    }
  }

  /**
   * Lay a strip quad from the emitter's segment start to (x, z) once it is `seg` m long.
   * off = lateral offset (m, right of travel) of the strip centre from the emitter path.
   */
  private strip(
    e: Em,
    x: number,
    z: number,
    seg: number,
    w: number,
    tile: number,
    depth: number,
    strength: number,
    life: number,
    rep: number,
    off: number,
    minSeg = 0.05,
  ): boolean {
    const dx = x - e.sx,
      dz = z - e.sz;
    const d = Math.hypot(dx, dz);
    if (d < seg) return false;
    // (lumifix) never one long quad: a step much longer than a normal segment (a snap, a fast slide, a respawn
    // nudged under the teleport check) starts over here; a normal one is laid in pieces of at most STRIP_MAX m
    if (d > Math.max(seg, STRIP_MAX) + 1.5) {
      e.sx = x;
      e.sz = z;
      return false;
    }
    const fx = dx / d,
      fz = dz / d;
    if (d > minSeg) {
      const n = Math.ceil(d / STRIP_MAX),
        pl = d / n;
      for (let k = 0; k < n; k++) {
        const c = (k + 0.5) * pl;
        this.push(e.sx + fx * c - fz * off, e.sz + fz * c + fx * off, fx, fz, w, pl + 0.02, tile, false, depth, strength, life, rep, e.along + k * pl);
      }
    }
    e.along += d;
    e.sx = x;
    e.sz = z;
    return true;
  }

  private stripOnly(key: unknown, x: number, z: number): Em {
    const e = this.em(key, x, z);
    e.x = x;
    e.z = z;
    return e;
  }

  /** two parallel ski grooves; carve spray on hard turns */
  private ski(key: unknown, x: number, z: number, speed: number, steer: number, life: number, slip: number): void {
    const e = this.stripOnly(key, x, z);
    const soft = snowSoftness(x, z);
    const seg = Math.min(1.6, Math.max(0.45, speed * 0.07));
    const deep = Math.max(0, (soft - 0.4) / 0.6);
    const fx = e.dx,
      fz = e.dz;
    const moved = Math.hypot(x - e.sx, z - e.sz);
    if (moved > 0.01) {
      e.dx = (x - e.sx) / moved;
      e.dz = (z - e.sz) / moved;
    }
    // skidding sideways: a wider scraped band instead of clean grooves
    if (slip > 0.35 && speed > 4) this.strip(e, x, z, seg, 0.6 + slip * 0.6, T.Trench, 0.03 + deep * 0.1, 0.35 + deep * 0.4, life, 1.2, 0);
    else this.strip(e, x, z, seg, 0.45, T.Ski, 0.03 + deep * 0.12, 0.55 + deep * 0.45, life, 1.0, 0);
    e.sprayT -= 1;
    if ((Math.abs(steer) > 0.6 || slip > 0.3) && speed > 7 && e.sprayT <= 0) {
      e.sprayT = 12;
      const s = Math.sign(steer || 1);
      // tile's +u side is the outside of the turn: right turn (steer > 0) throws snow left
      const ox = -fz * -s * 0.4,
        oz = fx * -s * 0.4;
      this.push(x + ox, z + oz, fx, fz, 1.5, 1.6, T.Spray, s > 0, 0.05 + deep * 0.08, 0.6 + deep * 0.4, life * 0.7, 0, 0);
    }
  }

  /** wide smear / trench (butt slide, a tumble after a fall) */
  private smear(key: unknown, x: number, z: number, w: number, strength: number, life: number): void {
    const e = this.stripOnly(key, x, z);
    const soft = snowSoftness(x, z);
    this.strip(e, x, z, 0.7, w, T.Trench, 0.06 + 0.14 * soft, strength * (0.5 + 0.5 * soft), life, 1.6, 0);
  }

  /** a vehicle: rear wheels / belt / runners at its current pose */
  private vehicle(key: string | object, kind: VehicleKind | "bus" | "plough", x: number, z: number, yaw: number, speed: number, life: number, sink = 0): void {
    const spec = kind === "bus" ? { wid: 2.5, wheelbase: 5.6 } : kind === "plough" ? { wid: 2.5, wheelbase: 4.2 } : VEHICLE_SPECS[kind];
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const soft = snowSoftness(x, z);
    // the body sitting in the snow (sim/vehicle.ts vehicleSink) means proper ruts even at the edge of the powder
    const deep = Math.min(1, Math.max((soft - 0.45) / 0.55, sink / 0.3, 0));
    const seg = Math.min(2.4, Math.max(0.7, Math.abs(speed) * 0.09));
    const wheel = (k: string, lat: number, back: number, w: number, tile: number, depth: number, str: number, rep: number) => {
      const wx = x + rx * lat - fx * back,
        wz = z + rz * lat - fz * back;
      const e = this.stripOnly(typeof key === "string" ? key + k : this.subKey(key, k), wx, wz);
      return this.strip(e, wx, wz, seg, w, tile, depth, str, life, rep, 0);
    };
    if (kind === "snowmobile") {
      wheel("c", 0, 0.2, 1.05, T.Sled, 0.05 + deep * 0.18, 0.6 + deep * 0.4, 0.8);
      return;
    }
    if (kind === "kicksled") {
      wheel("c", 0, 0.3, 1.05, T.Ski, 0.02 + deep * 0.06, 0.45 + deep * 0.4, 1.0);
      return;
    }
    if (kind === "snowcat") {
      for (const s of [-1, 1]) wheel(s > 0 ? "r" : "l", s * (spec.wid / 2 - 0.6), 0, 1.2, T.Lugs, 0.06 + deep * 0.1, 0.55 + deep * 0.3, 1.1);
      return;
    }
    const lat = spec.wid / 2 - 0.25;
    const back = spec.wheelbase / 2;
    const w = 0.24 + deep * 0.08;
    for (const s of [-1, 1]) {
      wheel(s > 0 ? "r" : "l", s * lat, back, w, T.Tyre, 0.03 + deep * 0.12, (soft < 0.2 ? 0.45 : 0.7) + deep * 0.3, 0.9);
    }
    if (deep > 0.15) {
      // one rut strip per side following the wheel strips (separate emitters so segments line up)
      for (const s of [-1, 1]) {
        const wx = x + rx * s * lat - fx * back,
          wz = z + rz * s * lat - fz * back;
        const e = this.stripOnly(typeof key === "string" ? key + "rut" + s : this.subKey(key, "rut" + s), wx, wz);
        this.strip(e, wx, wz, seg, w + 0.3, T.Trench, 0.08 + deep * 0.14, 0.4 + deep * 0.4, life, 1.8, 0);
      }
    }
  }

  private subs = new WeakMap<object, Record<string, object>>();
  private subKey(o: object, k: string): object {
    let r = this.subs.get(o);
    if (!r) this.subs.set(o, (r = {}));
    return (r[k] ??= {});
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, state: SimState, camera: THREE.Camera, paused: boolean): void {
    if (this.light) {
      _n.copy(this.light.position).sub(this.light.target.position);
      if (_n.lengthSq() > 0) (this.uni.uLight.value as THREE.Vector3).copy(_n.normalize());
    }
    const tier = TIER[quality.tier];
    this.uni.uRange.value = tier.range;
    if (paused || dt <= 0) {
      this.uni.uTime.value = this.time;
      return;
    }
    this.time += dt;
    this.frame++;
    this.uni.uTime.value = this.time;
    const cam = camera.position;
    const R2 = tier.range * tier.range;
    const near = (x: number, z: number, r2 = R2) => (x - cam.x) ** 2 + (z - cam.z) ** 2 < r2;
    const life = tier.life;

    // ---- local player
    this.layerCap = 5; // (lumifix) your own trail may overlap a little more than the crowd's
    const p = state.player;
    if (!state.interior && near(p.x, p.z)) {
      const gy = this.world.heightAt(p.x, p.z);
      const onGround = p.grounded && p.y < gy + 0.4 + (this.world.snowBankAt?.(p.x, p.z) ?? 0) && p.y > gy - 0.5; // (banks) standing on a bank counts
      const knocked = (state.brawl?.downT ?? 0) > 0; // (netsync) knocked flat and sliding: a body trench, not footprints
      if (knocked && onGround && (p.mode === "walk" || p.mode === "ski")) {
        if (Math.hypot(p.vx, p.vz) > 0.8) this.smear("me", p.x, p.z, 1.0, 0.9, life);
        else this.ems.delete("me");
      } else if (p.mode === "walk" && onGround && rideNow.me)
        this.ems.delete("me"); // (ride) on a reindeer: its hoof prints (src/player/reindeerRide.ts), not boots
      else if (p.mode === "walk" && onGround) this.walk("me", p.x, p.z, p.speed, life, false);
      else if (p.mode === "ski" && p.butt && onGround) this.smear("me", p.x, p.z, 0.6, 0.9, life);
      else if (p.mode === "ski" && onGround) {
        const sp = Math.hypot(p.vx, p.vz);
        const fx = -Math.sin(p.yaw),
          fz = -Math.cos(p.yaw);
        const slip = sp > 1 ? Math.min(1, Math.abs(fx * p.vz - fz * p.vx) / sp) : 0;
        this.ski("me", p.x, p.z, sp, p.steer, life, slip);
      } else if (p.mode === "crashed" && Math.hypot(p.vx, p.vz) > 0.8 && onGround) this.smear("me", p.x, p.z, 1.0, 0.9, life);
      else this.ems.delete("me");
    }
    this.layerCap = 3; // (lumifix)
    // ---- vehicles in the sim (yours, parked ones that roll, the stolen ones)
    const drive = state.drive;
    if (drive && !state.interior)
      for (const v of drive.vehicles) {
        if (!near(v.x, v.z) || Math.abs(v.speed) < 0.3) continue;
        if (v.y > this.world.heightAt(v.x, v.z) + 0.5 || v.flip) continue;
        this.vehicle("v" + v.id, v.kind, v.x, v.z, v.yaw, v.speed, life, vehicleSink(v));
      }
    // ---- remote players
    for (const r of this.d.remotes()) {
      const s = r.cur;
      if (!s || !r.visible || s.interior || !near(s.x, s.z)) continue;
      const key = "r" + r.id;
      const grounded = (s.flags & F.grounded) !== 0;
      if (s.mode === "drive" && r.car) {
        if (Math.abs(r.car.speed) > 0.3 && r.car.y < this.world.heightAt(r.car.x, r.car.z) + 0.5)
          this.vehicle(key + "car", r.car.kind, r.car.x, r.car.z, r.car.yaw, r.car.speed, life);
      } else if (s.flags & F.down && (s.mode === "walk" || s.mode === "ski")) {
        // (netsync) knocked down (brawl / run over): sliding body trench like the local player, no footprints
        if (s.speed > 0.8) this.smear(key, s.x, s.z, 1.0, 0.9, life);
        else this.ems.delete(key);
      } else if (s.mode === "walk" && s.veh === 0 && grounded && mountFromWire(s.vcol))
        this.ems.delete(key); // (ride) riding a reindeer: hoof prints come from reindeerRide.ts
      else if (s.mode === "walk" && s.veh === 0 && grounded) this.walk(key, s.x, s.z, s.speed, life, false);
      else if (s.mode === "ski" && grounded && s.flags & F.seated) this.smear(key, s.x, s.z, 0.6, 0.9, life);
      else if (s.mode === "ski" && grounded) this.ski(key, s.x, s.z, s.speed, s.steer, life, 0);
      else if (s.mode === "crashed" && s.speed > 0.8) this.smear(key, s.x, s.z, 1.0, 0.9, life);
    }
    // ---- NPC pedestrians and traffic near the camera
    if (tier.npc && !state.interior) {
      const NR2 = 75 * 75;
      for (const b of npcBodies(this.d.npcs)) {
        if (b.r > 0.7 || b.role === "driver" || "fallT" in b || !near(b.x, b.z, NR2)) continue;
        if (b.kind && b.kind !== "person" && b.kind !== "kid" && b.kind !== "patrol" && b.kind !== "bouncer") continue;
        if (Math.abs(b.y - this.world.heightAt(b.x, b.z)) > 0.4) continue;
        this.walk(b, b.x, b.z, 1.4, life * 0.6, true);
      }
      const CR2 = 120 * 120;
      for (const c of npcCars(this.d.npcs)) {
        if (!near(c.x, c.z, CR2) || Math.abs(c.v) < 0.5) continue;
        const k: VehicleKind | "bus" | "plough" =
          c.type === 2
            ? "bus"
            : c.type === 3
              ? "snowmobile"
              : c.type === 4
                ? "plough"
                : c.type === 5
                  ? "snowcat"
                  : c.type === 6
                    ? "police"
                    : c.type === 1
                      ? "taxi"
                      : "car";
        this.vehicle(c, k, c.x, c.z, c.yaw, c.v, life * 0.5);
      }
    }
    // forget emitters not seen for a while
    if ((this.frame & 255) === 0) for (const [k, e] of this.ems) if (this.frame - e.seen > 120) this.ems.delete(k);
    if ((this.frame & 1023) === 0) for (const [k, c] of this.layers) if (this.time - c.t > c.life) this.layers.delete(k); // (lumifix)
    this.upload();
  }

  private upload(): void {
    this.geo.instanceCount = this.filled;
    if (this.hi < 0) return;
    for (const [a, n] of [
      [this.aA, 4],
      [this.aB, 4],
      [this.aC, 4],
      [this.aD, 2],
    ] as const) {
      a.clearUpdateRanges();
      if (this.wrapped) a.addUpdateRange(0, this.cap * n);
      else a.addUpdateRange(this.lo * n, (this.hi - this.lo + 1) * n);
      a.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
    this.wrapped = false;
  }
}
