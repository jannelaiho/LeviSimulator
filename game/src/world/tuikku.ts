/**
 * (tuikku) Tuikkuu, the fell's famous panorama restaurant, built to read as the real one at a glance:
 *
 *  - an octagon (the OSM footprint) with a rough fieldstone ground floor and a dark stained timber upper floor
 *    wrapped in a ribbon of panorama windows (warm and lit from inside at dusk / night), under a low octagonal
 *    pyramid roof with a vent cluster at the apex and a tall fieldstone chimney on the west wall;
 *  - "TUIKKUU" in blue letters standing on the roof edge, facing the road and the car park (south-east);
 *  - the raised sun deck on the west side at upper-floor level (stone base with lit windows, plank railing,
 *    picnic tables, furled parasols, deckchairs, a little outside bar, string lights) with an outside stair;
 *  - the sun terrace on the slope below it (rows of deckchairs facing the evening sun / the Pallas fells),
 *    the small green octagonal pavilion to the west, ski racks on the piste side, snowmobiles by the track,
 *    three blue flags, an old gnarled pine.
 *
 * Town.ts still runs this building and the pavilion through its builder (same random draws, so nothing else in
 * the village changes) but into throwaway builders (tuikkuSink); collision is still the footprint (WorldQueries),
 * the deck / stair / racks / sleds / tables are added here as climbable boxes. Six materials, two LOD groups.
 */
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import { applyGlow, haloPoints, type GlowMap, type GlowUniforms, type LightSource } from "./lights";
import { Builder } from "./roofs";
import { Chunked } from "./mesh";
import { addSeat } from "./seats";
import { quality } from "../render/quality";
import { TUIKKU_BUILDING, TUIKKU_PAVILION, tuikkuPlan, type TuikkuPlan } from "./tuikkuPlan";
import { panoStats, setTuikkuViewSource } from "./tuikkuView";

// ------------------------------------------------------------------ town.ts hook
/** town.ts: throwaway builders for the buildings drawn here (null for every other building). */
export function tuikkuSink(id: string, half: number): { walls: Builder; roofs: Builder; det: Chunked; glo: Chunked; fine: Chunked } | null {
  if (id !== TUIKKU_BUILDING && id !== TUIKKU_PAVILION) return null;
  return { walls: new Builder(), roofs: new Builder(), det: new Chunked(300, half), glo: new Chunked(600, half), fine: new Chunked(120, half) };
}

// ------------------------------------------------------------------ geometry accumulator
type V3 = [number, number, number];
const _m = new THREE.Matrix4(),
  _n = new THREE.Matrix3(),
  _v = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _s = new THREE.Vector3(),
  _p = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
const cylCache = new Map<string, THREE.BufferGeometry>();
function unitCyl(seg: number, k: number): THREE.BufferGeometry {
  const key = seg + ":" + k;
  let g = cylCache.get(key);
  if (!g) cylCache.set(key, (g = new THREE.CylinderGeometry(k, 1, 1, seg, 1, false).translate(0, 0.5, 0).toNonIndexed()));
  return g;
}

class G {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  get tris(): number {
    return this.pos.length / 9;
  }
  private v(p: V3, n: THREE.Vector3, c: THREE.Color, u = 0, w = 0): void {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.uv.push(u, w);
  }
  /** quad a-b-c-d counter-clockwise seen from the front; uv = 8 numbers (a, b, c, d) */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.ColorRepresentation, uv?: number[]): void {
    const col = _c.set(color);
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      .cross(_p.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]))
      .normalize();
    const u = uv ?? [0, 0, 0, 0, 0, 0, 0, 0];
    this.v(a, _v, col, u[0], u[1]);
    this.v(b, _v, col, u[2], u[3]);
    this.v(c, _v, col, u[4], u[5]);
    this.v(a, _v, col, u[0], u[1]);
    this.v(c, _v, col, u[4], u[5]);
    this.v(d, _v, col, u[6], u[7]);
  }
  tri(a: V3, b: V3, c: V3, color: THREE.ColorRepresentation): void {
    const col = _c.set(color);
    _v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
      .cross(_p.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]))
      .normalize();
    this.v(a, _v, col);
    this.v(b, _v, col);
    this.v(c, _v, col);
  }
  geo(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.ColorRepresentation): void {
    const col = _c.set(color);
    _n.getNormalMatrix(m);
    const pa = g.getAttribute("position"),
      na = g.getAttribute("normal");
    const e = m.elements;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i),
        y = pa.getY(i),
        z = pa.getZ(i);
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      _v.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(_n).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      this.col.push(col.r, col.g, col.b);
      this.uv.push(0, 0);
    }
  }
  /** box: bottom centre (x, y0, z), size w (local x) × h × d (local z), turned by yaw, tilted by pitch about local x */
  box(x: number, y0: number, z: number, w: number, h: number, d: number, yaw: number, color: THREE.ColorRepresentation, pitch = 0): void {
    _q.setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
    _m.compose(_p.set(x, y0, z), _q, _s.set(w, h, d));
    this.geo(UNIT_BOX, _m, color);
  }
  /** cylinder / cone from y0 up h, bottom radius r, top radius r·k */
  cyl(x: number, y0: number, z: number, r: number, h: number, color: THREE.ColorRepresentation, seg = 8, k = 1, tiltX = 0, tiltZ = 0): void {
    _q.setFromEuler(new THREE.Euler(tiltX, 0, tiltZ));
    _m.compose(_p.set(x, y0, z), _q, _s.set(r, h, r));
    this.geo(unitCyl(seg, k), _m, color);
  }
  /** a thin box between two points (rails, stringers), w across, t thick */
  beam(a: V3, b: V3, w: number, t: number, color: THREE.ColorRepresentation): void {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    _v.set(dx, dy, dz).normalize();
    _q.setFromUnitVectors(UP, _v);
    _m.compose(_p.set(a[0], a[1], a[2]), _q, _s.set(w, len, t));
    this.geo(UNIT_BOX, _m, color);
  }
  build(uv = false): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// ------------------------------------------------------------------ textures (procedural, CC0 by construction)
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}
function texOf(c: HTMLCanvasElement, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
/** rough fieldstone masonry: rounded grey / brown-grey stones in dark mortar (one tile = 1.6 m) */
function stoneTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#3e3a36";
  g.fillRect(0, 0, 256, 256);
  const r = lcg(77);
  const greys = ["#8e8a84", "#7a756f", "#9b958c", "#6c6862", "#857a6c", "#a19a90", "#77716a"];
  for (let row = 0; row < 9; row++) {
    let x = -r() * 20;
    const y = row * 29 + 4;
    while (x < 270) {
      const w = 22 + r() * 30,
        h = 20 + r() * 9;
      for (const ox of [0, 256, -256])
        for (const oy of [0, 256, -256]) {
          g.fillStyle = greys[Math.floor(r() * greys.length) % greys.length];
          g.beginPath();
          g.ellipse(x + w / 2 + ox, y + h / 2 + oy + (r() - 0.5) * 4, w / 2, h / 2, (r() - 0.5) * 0.4, 0, Math.PI * 2);
          g.fill();
        }
      x += w + 2 + r() * 3;
    }
  }
  // light from above: a soft highlight on every stone's top, shade below
  const img = g.getImageData(0, 0, 256, 256),
    d = img.data;
  for (let y = 255; y > 0; y--)
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4,
        j = ((y - 1) * 256 + x) * 4;
      const dl = d[i] - d[j];
      if (dl > 30) for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, d[i + k] + 18);
      const n = (r() - 0.5) * 14;
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, d[i + k] + n));
    }
  g.putImageData(img, 0, 0);
  return texOf(c);
}
/** dark stained vertical boards (one tile = 1.6 m: eight boards) */
function boardTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const r = lcg(31);
  for (let i = 0; i < 8; i++) {
    const k = 0.85 + r() * 0.3;
    g.fillStyle = `rgb(${Math.round(70 * k)},${Math.round(50 * k)},${Math.round(36 * k)})`;
    g.fillRect(i * 32, 0, 32, 256);
    g.fillStyle = "rgba(255,230,200,0.05)";
    for (let s = 0; s < 6; s++) g.fillRect(i * 32 + 3 + r() * 26, 0, 1, 256);
    g.fillStyle = "#1b130d";
    g.fillRect(i * 32, 0, 2, 256);
    g.fillStyle = "rgba(255,240,220,0.08)";
    g.fillRect(i * 32 + 2, 0, 1, 256);
  }
  return texOf(c);
}
/** what you see through the panorama glass at night: warm room, pendant lamps, beams, people at the window tables */
function interiorTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  const r = lcg(1989);
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, "#7a4a24");
  bg.addColorStop(0.25, "#ffbf74");
  bg.addColorStop(0.7, "#e08a3e");
  bg.addColorStop(1, "#5a3218");
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 256);
  // ceiling beams converging (the octagon's rafters)
  g.strokeStyle = "rgba(60,32,14,0.85)";
  g.lineWidth = 6;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(i * 96 - 20, 0);
    g.lineTo(256 + (i - 2.5) * 30, 40);
    g.stroke();
  }
  // pendant lamps
  for (let i = 0; i < 7; i++) {
    const x = 30 + i * 72 + r() * 10,
      y = 52 + r() * 14;
    const gr = g.createRadialGradient(x, y, 0, x, y, 30);
    gr.addColorStop(0, "rgba(255,248,220,1)");
    gr.addColorStop(0.25, "rgba(255,220,150,0.7)");
    gr.addColorStop(1, "rgba(255,200,120,0)");
    g.fillStyle = gr;
    g.fillRect(x - 30, y - 30, 60, 60);
    g.fillStyle = "rgba(40,22,10,0.9)";
    g.fillRect(x - 1, 0, 2, y - 6);
  }
  // back wall: bar shelves glow
  g.fillStyle = "rgba(255,226,170,0.35)";
  g.fillRect(0, 118, 512, 6);
  // people at the window tables: heads + shoulders, a few standing
  for (let i = 0; i < 14; i++) {
    const x = r() * 512,
      stand = r() < 0.3;
    const y = stand ? 120 + r() * 10 : 150 + r() * 14;
    g.fillStyle = `rgba(${30 + r() * 30},${18 + r() * 14},${12 + r() * 10},0.92)`;
    g.beginPath();
    g.ellipse(x, y + 34, 22, 30, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(x, y, 12, 0, Math.PI * 2);
    g.fill();
  }
  // tables at the glass
  g.fillStyle = "rgba(48,26,12,0.95)";
  for (let i = 0; i < 6; i++) g.fillRect(i * 88 + r() * 20, 196, 64, 8);
  g.fillStyle = "rgba(30,16,8,1)";
  g.fillRect(0, 214, 512, 42);
  // candles on the tables
  for (let i = 0; i < 8; i++) {
    const x = r() * 512;
    g.fillStyle = "rgba(255,236,170,1)";
    g.fillRect(x, 190, 3, 6);
  }
  return texOf(c);
}
/** the glass by day: dark, reflecting the blue twilight sky (the emissive interior shows faintly through) */
function glassDayTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, "#5c7088");
  gr.addColorStop(0.45, "#33414f");
  gr.addColorStop(1, "#1f262e");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "rgba(220,235,255,0.12)";
  g.beginPath();
  g.moveTo(10, 0);
  g.lineTo(26, 0);
  g.lineTo(6, 64);
  g.lineTo(-10, 64);
  g.fill();
  return texOf(c);
}
/** the parody name in blue letters (transparent background) */
function signTexture(text: string, color: string): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 192);
  g.font = "900 150px 'Trebuchet MS', 'Segoe UI', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = 14;
  g.strokeStyle = "#f4f6fa";
  g.strokeText(text, 512, 100);
  g.fillStyle = color;
  g.fillText(text, 512, 100);
  const t = texOf(c, false);
  t.anisotropy = 8;
  return t;
}
function plateTexture(text: string, sub: string): THREE.CanvasTexture {
  const [c, g] = canvas(512, 160);
  g.fillStyle = "#1e2a3c";
  g.fillRect(0, 0, 512, 160);
  g.strokeStyle = "#d8e4f4";
  g.lineWidth = 6;
  g.strokeRect(8, 8, 496, 144);
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.font = "bold 70px 'Trebuchet MS', sans-serif";
  g.fillText(text, 256, 82);
  g.font = "26px 'Trebuchet MS', sans-serif";
  g.fillStyle = "#a9c6ff";
  g.fillText(sub, 256, 130);
  return texOf(c, false);
}

// ------------------------------------------------------------------ colours
const STONE_TINT = "#ffffff";
const WOOD = "#3a2a1e",
  WOOD_D = "#24180f",
  WOOD_L = "#6b4e36";
const ROOF = "#2a2c2f",
  FASCIA = "#1f2023",
  SNOW = "#f2f6fc",
  SNOW_SH = "#dde6f2",
  RAIL_W = "#e6e6de";
const METAL = "#8e9499";
/** height of a deckchair's sling under the sitter's hips (m) */
const DECKCHAIR_SEAT = 0.36;

export interface TuikkuStats {
  tris: { shell: number; detail: number; glass: number; total: number };
}

export class TuikkuSite {
  readonly group = new THREE.Group();
  readonly plan: TuikkuPlan;
  private detail = new THREE.Group();
  private stoneMat: THREE.MeshLambertMaterial;
  private woodMat: THREE.MeshLambertMaterial;
  private solidMat: THREE.MeshLambertMaterial;
  private glassMat: THREE.MeshLambertMaterial;
  private glowMat: THREE.MeshBasicMaterial;
  private signMat: THREE.MeshBasicMaterial;
  private halo: THREE.Points;
  readonly stats: TuikkuStats;

  static create(
    hf: Heightfield,
    f: WorldFeatures,
    q: WorldQueries,
    glow: GlowMap,
    lights: LightSource[],
    glowU: GlowUniforms,
    town: THREE.Group,
  ): TuikkuSite | null {
    const plan = tuikkuPlan(f, (x, z) => hf.heightAt(x, z));
    return plan ? new TuikkuSite(plan, hf, q, glow, lights, glowU, town) : null;
  }

  private constructor(plan: TuikkuPlan, hf: Heightfield, q: WorldQueries, glow: GlowMap, lights: LightSource[], glowU: GlowUniforms, town: THREE.Group) {
    this.plan = plan;
    this.group.name = "tuikku";
    this.group.userData.pano = panoStats; // debug: how the window view painting went
    this.group.userData.plan = plan; // debug: deck / stair / seats for checks
    this.detail.name = "tuikku-detail";
    const H = (x: number, z: number) => hf.heightAt(x, z);
    const stone = new G(),
      wood = new G(),
      solid = new G(),
      glass = new G(),
      glowG = new G(),
      det = new G();
    const haloPos: number[] = [];

    this.stoneMat = new THREE.MeshLambertMaterial({ map: stoneTexture(), vertexColors: true });
    this.woodMat = new THREE.MeshLambertMaterial({ map: boardTexture(), vertexColors: true });
    this.solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.glassMat = new THREE.MeshLambertMaterial({
      map: glassDayTexture(),
      emissiveMap: interiorTexture(),
      emissive: new THREE.Color(1, 1, 1),
      emissiveIntensity: 0.8,
    });
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    for (const m of [this.stoneMat, this.woodMat, this.solidMat]) applyGlow(m, glowU, hf.half, { scale: 1.2 });

    const P = plan,
      pts = P.pts,
      n = pts.length;
    const T = 1.6; // texture tile (m)
    // ================================================================ the octagon
    let along = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % n];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.3) continue;
      const ux = (bx - ax) / L,
        uz = (bz - az) / L,
        nx = -uz,
        nz = ux;
      const at = (s: number, y: number, out = 0): V3 => [ax + ux * s + nx * out, y, az + uz * s + nz * out];
      const u0 = along / T,
        u1 = (along + L) / T;
      along += L;
      const y0 = P.low - 0.5;
      // fieldstone ground floor
      stone.quad(at(0, y0), at(L, y0), at(L, P.floor2), at(0, P.floor2), STONE_TINT, [u0, y0 / T, u1, y0 / T, u1, P.floor2 / T, u0, P.floor2 / T]);
      // timber upper floor: spandrel, the window ribbon, the head band
      const g0 = P.floor2 + 0.85,
        g1 = P.top - 0.42;
      wood.quad(at(0, P.floor2), at(L, P.floor2), at(L, g0), at(0, g0), "#ffffff", [u0, 0, u1, 0, u1, 0.85 / T, u0, 0.85 / T]);
      wood.quad(at(0, g1), at(L, g1), at(L, P.top), at(0, P.top), "#ffffff", [u0, 0, u1, 0, u1, 0.42 / T, u0, 0.42 / T]);
      // stone/timber joint: a dark beam
      det.box(ax + (ux * L) / 2 + nx * 0.06, P.floor2 - 0.12, az + (uz * L) / 2 + nz * 0.06, L + 0.1, 0.18, 0.14, Math.atan2(ux, uz) - Math.PI / 2, WOOD_D);
      // glass panels between mullions (texture: 6 m of room per repeat, offset per wall so it never lines up)
      const np = Math.max(2, Math.round(L / 1.45));
      const pw = L / np;
      for (let k = 0; k < np; k++) {
        const s0 = k * pw + 0.06,
          s1 = (k + 1) * pw - 0.06;
        const tu0 = (i * 1.7 + s0 / 6) % 4,
          tu1 = tu0 + (s1 - s0) / 6;
        glass.quad(at(s0, g0, -0.04), at(s1, g0, -0.04), at(s1, g1, -0.04), at(s0, g1, -0.04), "#ffffff", [tu0, 0, tu1, 0, tu1, 1, tu0, 1]);
      }
      // mullions, sill, head
      const yaw = Math.atan2(ux, uz) - Math.PI / 2; // box local x along the wall
      for (let k = 0; k <= np; k++) {
        const s = k * pw;
        solid.box(ax + ux * s + nx * 0.03, g0, az + uz * s + nz * 0.03, 0.13, g1 - g0, 0.12, yaw, WOOD_D);
      }
      solid.box(ax + (ux * L) / 2 + nx * 0.08, g0 - 0.08, az + (uz * L) / 2 + nz * 0.08, L, 0.1, 0.22, yaw, WOOD_D);
      solid.box(ax + (ux * L) / 2 + nx * 0.09, g0 + 0.02, az + (uz * L) / 2 + nz * 0.09, L, 0.05, 0.2, yaw, SNOW_SH);
      solid.box(ax + (ux * L) / 2 + nx * 0.03, g1 - 0.04, az + (uz * L) / 2 + nz * 0.03, L, 0.1, 0.12, yaw, WOOD_D);
      // corner posts
      solid.box(ax + nx * 0.02, P.floor2, az + nz * 0.02, 0.22, P.top - P.floor2, 0.22, yaw, WOOD_D);

      // ground-floor windows in the stone (not on the deck side, not round the door)
      const westish = nx < -0.8;
      if (!westish && i !== P.doorEdge && L > 4) {
        const nw = L > 7 ? 2 : 1;
        for (let k = 0; k < nw; k++) {
          const s = (L * (k + 1)) / (nw + 1);
          const wy0 = P.ground + 0.85,
            wy1 = P.ground + 2.2,
            ww = 1.15;
          glass.quad(at(s - ww / 2, wy0, 0.02), at(s + ww / 2, wy0, 0.02), at(s + ww / 2, wy1, 0.02), at(s - ww / 2, wy1, 0.02), "#ffffff", [
            0.1 + k * 0.3,
            0.15,
            0.32 + k * 0.3,
            0.15,
            0.32 + k * 0.3,
            0.75,
            0.1 + k * 0.3,
            0.75,
          ]);
          const [fx, , fz] = at(s, 0, 0.05);
          det.box(fx, wy0 - 0.1, fz, ww + 0.2, 0.1, 0.2, yaw, WOOD_D);
          det.box(fx, wy1, fz, ww + 0.2, 0.12, 0.16, yaw, WOOD_D);
          det.box(fx, wy0 - 0.06, fz + nz * 0.02, ww + 0.16, 0.06, 0.24, yaw, SNOW);
          for (const sg of [-1, 1]) det.box(fx + ux * sg * (ww / 2 + 0.04), wy0, fz + uz * sg * (ww / 2 + 0.04), 0.1, wy1 - wy0, 0.14, yaw, WOOD_D);
        }
      }
      // the north side's own ground-floor door (as in the photos from the lift side)
      if (nz < -0.85) {
        const s = L * 0.3,
          [fx, , fz] = at(s, 0, 0.06);
        const gy = H(fx + nx, fz + nz);
        det.box(fx, gy, fz, 1.1, 2.15, 0.12, yaw, "#3a2618");
        det.box(fx, gy + 2.15, fz, 1.35, 0.14, 0.18, yaw, WOOD_D);
        glowG.box(fx + ux * 0.9 + nx * 0.06, gy + 2.3, fz + uz * 0.9 + nz * 0.06, 0.16, 0.22, 0.1, yaw, "#ffd9a0");
        haloPos.push(fx + ux * 0.9 + nx * 0.25, gy + 2.4, fz + uz * 0.9 + nz * 0.25);
      }
      // glass doors from the upper floor onto the deck (west wall)
      if (westish) {
        for (const s of [L * 0.32, L * 0.68]) {
          const [fx, , fz] = at(s, 0, 0.07);
          for (const sg of [-1, 1]) solid.box(fx + ux * sg * 0.62, P.floor2, fz + uz * sg * 0.62, 0.12, 2.25, 0.14, yaw, WOOD_D);
          solid.box(fx, P.floor2 + 2.2, fz, 1.36, 0.12, 0.16, yaw, WOOD_D);
          solid.box(fx, P.floor2, fz, 0.06, 2.2, 0.1, yaw, WOOD_D);
        }
      }
    }

    // ---- main entrance at the venue door: glass double door, timber canopy, two lamps, name plate
    {
      const i = P.doorEdge,
        [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % n];
      const L = Math.hypot(bx - ax, bz - az),
        ux = (bx - ax) / L,
        uz = (bz - az) / L,
        nx = -uz,
        nz = ux;
      const s = Math.max(1.3, Math.min(L - 1.3, (P.door[0] - ax) * ux + (P.door[1] - az) * uz));
      const x = ax + ux * s,
        z = az + uz * s;
      const y = H(x + nx * 0.8, z + nz * 0.8);
      const yaw = Math.atan2(ux, uz) - Math.PI / 2;
      det.box(x + nx * 0.05, y, z + nz * 0.05, 2.1, 2.5, 0.14, yaw, WOOD_D);
      glass.quad(
        [x - ux * 0.9 + nx * 0.14, y, z - uz * 0.9 + nz * 0.14],
        [x + ux * 0.9 + nx * 0.14, y, z + uz * 0.9 + nz * 0.14],
        [x + ux * 0.9 + nx * 0.14, y + 2.3, z + uz * 0.9 + nz * 0.14],
        [x - ux * 0.9 + nx * 0.14, y + 2.3, z - uz * 0.9 + nz * 0.14],
        "#ffffff",
        [0.4, 0.1, 0.7, 0.1, 0.7, 0.9, 0.4, 0.9],
      );
      det.box(x + nx * 0.16, y, z + nz * 0.16, 0.06, 2.3, 0.06, yaw, WOOD_D);
      // canopy on two posts with a snow load
      det.box(x + nx * 1.0, y + 2.75, z + nz * 1.0, 3.0, 0.16, 2.0, yaw, WOOD);
      det.box(x + nx * 1.0, y + 2.91, z + nz * 1.0, 3.1, 0.24, 2.1, yaw, SNOW);
      for (const sg of [-1, 1]) det.box(x + ux * sg * 1.35 + nx * 1.85, y, z + uz * sg * 1.35 + nz * 1.85, 0.16, 2.75, 0.16, yaw, WOOD);
      for (const sg of [-1, 1]) {
        glowG.box(x + ux * sg * 1.2 + nx * 0.12, y + 2.4, z + uz * sg * 1.2 + nz * 0.12, 0.2, 0.26, 0.12, yaw, "#ffd9a0");
        haloPos.push(x + ux * sg * 1.2 + nx * 0.4, y + 2.5, z + uz * sg * 1.2 + nz * 0.4);
      }
      // a doormat of trodden snow and a step
      det.box(x + nx * 0.9, y - 0.25, z + nz * 0.9, 2.4, 0.3, 1.4, yaw, "#c9d2dc");
      // name plate over the canopy
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(2.0, 0.62),
        new THREE.MeshBasicMaterial({ map: plateTexture("TUIKKUU", "panorama restaurant · après-ski"), toneMapped: false }),
      );
      plate.position.set(x + nx * 0.1, y + 3.55, z + nz * 0.1);
      plate.rotation.y = Math.atan2(nx, nz);
      plate.name = "tuikku-plate";
      this.group.add(plate);
      glow.add(x + nx * 3, z + nz * 3, 7, 0.4);
    }

    // ================================================================ roof: low octagonal pyramid, snow-loaded
    const eave: [number, number][] = pts.map(([x, z]) => {
      const dx = x - P.cx,
        dz = z - P.cz,
        d = Math.hypot(dx, dz) || 1;
      return [x + (dx / d) * P.overhang * 1.08, z + (dz / d) * P.overhang * 1.08];
    });
    const ey = P.top - 0.12,
      apex: V3 = [P.cx, P.apex, P.cz];
    for (let i = 0; i < n; i++) {
      const a = eave[i],
        b = eave[(i + 1) % n],
        pa = pts[i],
        pb = pts[(i + 1) % n];
      // soffit (underside of the overhang)
      solid.quad([pa[0], P.top, pa[1]], [pb[0], P.top, pb[1]], [b[0], ey - 0.38, b[1]], [a[0], ey - 0.38, a[1]], WOOD_D);
      // fascia board
      solid.quad([a[0], ey - 0.38, a[1]], [b[0], ey - 0.38, b[1]], [b[0], ey + 0.06, b[1]], [a[0], ey + 0.06, a[1]], FASCIA);
      // dark roof edge strip, then snow up to the apex
      const k = 0.1; // share of the slope left bare at the eave
      const ia: V3 = [a[0] + (apex[0] - a[0]) * k, ey + (apex[1] - ey) * k + 0.06, a[1] + (apex[2] - a[1]) * k];
      const ib: V3 = [b[0] + (apex[0] - b[0]) * k, ey + (apex[1] - ey) * k + 0.06, b[1] + (apex[2] - b[1]) * k];
      solid.quad([a[0], ey + 0.06, a[1]], [b[0], ey + 0.06, b[1]], ib, ia, ROOF);
      const sa: V3 = [ia[0], ia[1] + 0.2, ia[2]],
        sb: V3 = [ib[0], ib[1] + 0.2, ib[2]];
      solid.tri(sa, sb, [apex[0], apex[1] + 0.22, apex[2]], i % 2 ? SNOW : SNOW_SH);
      solid.quad(ia, ib, sb, sa, SNOW_SH); // the snow layer's front edge
    }
    // vent / chimney boxes at the apex (as on the real roof)
    for (const [dx, dz, w, h] of [
      [-0.9, 0.5, 0.8, 1.5],
      [0.8, -0.6, 0.7, 1.1],
    ] as const) {
      const x = P.cx + dx,
        z = P.cz + dz;
      solid.box(x, P.apex - 1.0, z, w, h + 1.0, w, 0, ROOF);
      solid.box(x, P.apex + h, z, w + 0.14, 0.1, w + 0.14, 0, FASCIA);
      solid.box(x, P.apex + h + 0.1, z, w + 0.1, 0.18, w + 0.1, 0, SNOW);
    }
    // the tall fieldstone chimney against the west wall
    {
      const c = P.chimney,
        y0 = P.low - 0.5,
        x0 = c.x - c.w / 2,
        x1 = c.x + c.w / 2,
        z0 = c.z - c.d / 2,
        z1 = c.z + c.d / 2;
      const yt = c.top;
      const faces: [V3, V3, V3, V3, number][] = [
        [[x0, y0, z1], [x1, y0, z1], [x1, yt, z1], [x0, yt, z1], c.w],
        [[x1, y0, z0], [x0, y0, z0], [x0, yt, z0], [x1, yt, z0], c.w],
        [[x0, y0, z0], [x0, y0, z1], [x0, yt, z1], [x0, yt, z0], c.d],
        [[x1, y0, z1], [x1, y0, z0], [x1, yt, z0], [x1, yt, z1], c.d],
      ];
      for (const [a, b, cc, d, w] of faces) stone.quad(a, b, cc, d, STONE_TINT, [0, y0 / T, w / T, y0 / T, w / T, yt / T, 0, yt / T]);
      solid.box(c.x, yt, c.z, c.w + 0.2, 0.14, c.d + 0.2, 0, FASCIA);
      solid.box(c.x, yt + 0.14, c.z, c.w + 0.12, 0.2, c.d + 0.12, 0, SNOW);
      solid.box(c.x - 0.25, yt + 0.14, c.z, 0.3, 0.55, 0.3, 0, "#5a5550");
      q.addBox(c.x, c.z, c.w / 2, c.d / 2, 0, yt - H(c.x, c.z), 7);
    }
    // icicles along the north eaves
    {
      const r = lcg(4512);
      for (let i = 0; i < n; i++) {
        const a = eave[i],
          b = eave[(i + 1) % n];
        const mz = (a[1] + b[1]) / 2 - P.cz;
        if (mz > -3) continue;
        for (let s = 0.2; s < 0.95; s += 0.05 + r() * 0.12) {
          const x = a[0] + (b[0] - a[0]) * s,
            z = a[1] + (b[1] - a[1]) * s,
            len = 0.15 + r() * r() * 0.9;
          det.cyl(x, ey - 0.38 - len, z, 0.05, len, "#dceaff", 4, 0.05);
        }
      }
    }

    // ---- the parody sign: blue letters standing on the roof edge, facing the road / car park (SE)
    {
      let best = 0,
        bs = -Infinity;
      for (let i = 0; i < n; i++) {
        const a = eave[i],
          b = eave[(i + 1) % n];
        const mx = (a[0] + b[0]) / 2 - P.cx,
          mz = (a[1] + b[1]) / 2 - P.cz;
        const sc = (mx * 0.62 + mz * 0.78) / Math.hypot(mx, mz);
        if (sc > bs) {
          bs = sc;
          best = i;
        }
      }
      const a = eave[best],
        b = eave[(best + 1) % n];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]),
        ux = (b[0] - a[0]) / L,
        uz = (b[1] - a[1]) / L;
      const nx = -uz,
        nz = ux;
      const w = Math.min(L * 1.15, 8.2),
        h = w * 0.19;
      this.signMat = new THREE.MeshBasicMaterial({
        map: signTexture("TUIKKUU", "#2f6fe0"),
        transparent: true,
        alphaTest: 0.35,
        depthWrite: true,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.signMat);
      const mx = (a[0] + b[0]) / 2 - nx * 0.55,
        mz = (a[1] + b[1]) / 2 - nz * 0.55;
      sign.position.set(mx, ey + 0.15 + h / 2 + (0.55 * (P.apex - ey)) / Math.hypot(a[0] - P.cx, a[1] - P.cz), mz);
      sign.rotation.y = Math.atan2(nx, nz);
      sign.name = "tuikku-sign";
      this.group.add(sign);
      // two dark posts behind the letters
      for (const sg of [-0.3, 0.3])
        solid.box(mx + ux * sg * w - nx * 0.08, ey, mz + uz * sg * w - nz * 0.08, 0.1, sign.position.y - ey + h * 0.3, 0.1, 0, FASCIA);
    }

    // ================================================================ the raised sun deck (west)
    const D = P.deck;
    {
      const y0 = Math.min(H(D.x0, D.z0), H(D.x0, D.z1), H(D.x1, D.z0), H(D.x1, D.z1)) - 0.5,
        yt = D.top - 0.32;
      const sides: [V3, V3, number][] = [
        [[D.x0, 0, D.z0], [D.x0, 0, D.z1], D.z1 - D.z0], // west face
        [[D.x1, 0, D.z0], [D.x0, 0, D.z0], D.x1 - D.x0], // north
        [[D.x0, 0, D.z1], [D.x1, 0, D.z1], D.x1 - D.x0], // south
      ];
      // winding: outward normals (west -x, north -z, south +z)
      for (const [a, b, w] of sides) {
        stone.quad([a[0], y0, a[2]], [b[0], y0, b[2]], [b[0], yt, b[2]], [a[0], yt, a[2]], STONE_TINT, [0, y0 / T, w / T, y0 / T, w / T, yt / T, 0, yt / T]);
      }
      // lit windows of the ground-floor extension under the deck (big ones on the west, as in the night photos)
      const win = (x: number, z: number, ox: number, oz: number, w: number) => {
        const gy = H(x + ox, z + oz);
        const wy0 = Math.max(gy + 0.5, D.top - 3.3),
          wy1 = D.top - 1.0;
        if (wy1 - wy0 < 0.8) return;
        const tx = oz,
          tz = -ox; // along the wall (outward normal = (-tz, tx))
        const p = (s: number, y: number): V3 => [x + tx * s + ox * 0.02, y, z + tz * s + oz * 0.02];
        glass.quad(p(-w / 2, wy0), p(w / 2, wy0), p(w / 2, wy1), p(-w / 2, wy1), "#ffffff", [0.05, 0.2, 0.05 + w / 6, 0.2, 0.05 + w / 6, 0.85, 0.05, 0.85]);
        const yaw = Math.atan2(tx, tz) - Math.PI / 2;
        det.box(x + ox * 0.05, wy0 - 0.12, z + oz * 0.05, w + 0.24, 0.12, 0.22, yaw, WOOD_D);
        det.box(x + ox * 0.05, wy1, z + oz * 0.05, w + 0.24, 0.12, 0.18, yaw, WOOD_D);
        for (let s = -w / 2; s <= w / 2 + 0.01; s += w / Math.max(1, Math.round(w / 1.2)))
          det.box(x + tx * s + ox * 0.05, wy0, z + tz * s + oz * 0.05, 0.1, wy1 - wy0, 0.12, yaw, WOOD_D);
        glow.add(x + ox * 3, z + oz * 3, 6, 0.35);
      };
      win(D.x0, D.z0 + 3.0, -1, 0, 3.2);
      win(D.x0, D.z1 - 3.0, -1, 0, 3.2);
      win(D.x0 + 4.5, D.z1, 0, 1, 2.4);
      // deck slab + planks (boards run east-west), a snow fringe in the corners
      solid.box((D.x0 + D.x1) / 2, D.top - 0.34, (D.z0 + D.z1) / 2, D.x1 - D.x0 + 0.3, 0.3, D.z1 - D.z0 + 0.3, 0, WOOD_D);
      wood.quad([D.x0, D.top - 0.03, D.z1], [D.x1, D.top - 0.03, D.z1], [D.x1, D.top - 0.03, D.z0], [D.x0, D.top - 0.03, D.z0], "#c9a582", [
        0,
        0,
        0,
        (D.x1 - D.x0) / T,
        (D.z1 - D.z0) / T,
        (D.x1 - D.x0) / T,
        (D.z1 - D.z0) / T,
        0,
      ]);
      const r = lcg(808);
      for (let i = 0; i < 9; i++) {
        const along = r(),
          side = Math.floor(r() * 3);
        const x = side === 0 ? D.x0 + 0.5 : D.x0 + 0.5 + along * (D.x1 - D.x0 - 1);
        const z = side === 0 ? D.z0 + 0.5 + along * (D.z1 - D.z0 - 1) : side === 1 ? D.z0 + 0.45 : D.z1 - 0.45;
        det.box(x, D.top - 0.03, z, side === 0 ? 0.6 : 1.2 + r(), 0.07, side === 0 ? 1.2 + r() : 0.6, 0, SNOW);
      }
      // solid plank railing (posts every ~1.5 m, two wide boards, a cap rail), open at the stair landing
      const railH = 1.05;
      const rail = (x0: number, z0: number, x1: number, z1: number) => {
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 0.2) return;
        const ux = (x1 - x0) / L,
          uz = (z1 - z0) / L,
          yaw = Math.atan2(ux, uz) - Math.PI / 2;
        const np = Math.max(1, Math.round(L / 1.5));
        for (let k = 0; k <= np; k++) det.box(x0 + (ux * L * k) / np, D.top - 0.3, z0 + (uz * L * k) / np, 0.12, railH + 0.32, 0.12, yaw, WOOD);
        const mx = (x0 + x1) / 2,
          mz = (z0 + z1) / 2;
        det.box(mx, D.top + 0.18, mz, L, 0.24, 0.05, yaw, WOOD);
        det.box(mx, D.top + 0.56, mz, L, 0.24, 0.05, yaw, WOOD);
        det.box(mx, D.top + railH - 0.06, mz, L + 0.1, 0.08, 0.16, yaw, WOOD_L);
        det.box(mx, D.top + railH + 0.02, mz, L + 0.1, 0.05, 0.14, yaw, SNOW);
        // collision: a thin wall you can't walk through on the deck (top = rail height)
        q.addBox(mx, mz, L / 2, 0.1, -Math.atan2(uz, ux), D.top + railH - H(mx, mz), 0);
      };
      rail(D.x0, D.z0, D.x0, D.z1); // west
      rail(D.x0, D.z1, D.x1 - 0.2, D.z1); // south
      rail(D.x0, D.z0, P.stair.landX0, D.z0); // north, west of the landing
      rail(P.stair.landX1, D.z0, D.x1 - 0.2, D.z0); // north, east of the landing
      // string lights along the west railing (glow at night)
      for (let k = 0; k <= 12; k++) {
        const z = D.z0 + ((D.z1 - D.z0) * k) / 12,
          sag = Math.sin(((k % 3) / 3) * Math.PI) * 0.12;
        glowG.box(D.x0, D.top + railH + 0.28 - sag, z, 0.09, 0.09, 0.09, 0, k % 2 ? "#ffd79a" : "#fff1c8");
        haloPos.push(D.x0, D.top + railH + 0.3 - sag, z);
      }
      for (let k = 0; k < 4; k++) det.box(D.x0, D.top + railH, D.z0 + ((D.z1 - D.z0) * (k + 0.5)) / 4, 0.05, 0.6, 0.05, 0, WOOD_D);
      // collision + climbable top: the deck block (you stand on it from the stair; its sides are stone walls)
      q.addBox((D.x0 + D.x1) / 2, (D.z0 + D.z1) / 2, (D.x1 - D.x0) / 2, (D.z1 - D.z0) / 2, 0, D.top - H((D.x0 + D.x1) / 2, (D.z0 + D.z1) / 2), 0);
      // light over the deck (one pool source, like a venue sign)
      lights.push({ x: (D.x0 + D.x1) / 2 - 2, y: D.top + 3, z: (D.z0 + D.z1) / 2, color: new THREE.Color("#ffc890"), intensity: 70, distance: 20 });
      glow.add(D.x0 - 4, (D.z0 + D.z1) / 2, 14, 0.45);
    }

    // ---- outside stair (north face of the deck), rising west onto a landing at deck level
    {
      const S = P.stair,
        wz0 = S.z0,
        wz1 = S.z1;
      for (const st of P.steps) {
        det.box(st.x, st.top - 0.07, st.z, st.hw * 2 + 0.02, 0.07, st.hd * 2, 0, WOOD);
        det.box(st.x, st.top - 0.005, st.z, st.hw * 2 - 0.08, 0.02, st.hd * 2 - 0.2, 0, SNOW_SH);
        q.addBox(st.x, st.z, st.hw, st.hd, 0, st.top - H(st.x, st.z), 0);
      }
      const first = P.steps[0],
        last = P.steps[P.steps.length - 2];
      const gb = H(S.x1, (wz0 + wz1) / 2);
      for (const z of [wz0 + 0.05, wz1 - 0.05]) {
        det.beam([S.x1, gb - 0.2, z], [last.x - last.hw, last.top - 0.1, z], 0.08, 0.28, WOOD_D);
        // support posts down to the ground
        for (let k = 0; k < P.steps.length - 1; k += 4) {
          const st = P.steps[k];
          const gy = H(st.x, z);
          if (st.top - gy > 0.8) det.box(st.x, gy - 0.2, z, 0.14, st.top - gy + 0.1, 0.14, 0, WOOD_D);
        }
      }
      // white handrail on the open north side (as in the photo from the summit), posts every few steps
      const hr = 0.95;
      det.beam([S.x1 + 0.1, first.top + hr - 0.3, wz0 + 0.05], [last.x - last.hw, last.top + hr, wz0 + 0.05], 0.07, 0.07, RAIL_W);
      det.beam([S.landX1, D.top + hr, wz0 + 0.05], [S.landX0, D.top + hr, wz0 + 0.05], 0.07, 0.07, RAIL_W);
      det.beam([S.landX0, D.top + hr, wz0 + 0.05], [S.landX0, D.top + hr, wz1], 0.07, 0.07, RAIL_W);
      for (let k = 0; k < P.steps.length; k += 3) {
        const st = P.steps[k];
        det.box(st.x, st.top - 0.07, wz0 + 0.05, 0.06, hr + 0.07, 0.06, 0, RAIL_W);
      }
      det.box(S.landX0, D.top, wz0 + 0.05, 0.06, hr, 0.06, 0, RAIL_W);
      // handrail collision along the open side (so the stair is not a free fall)
      const mx = (S.x0 + S.x1) / 2;
      q.addBox(mx, wz0 - 0.06, (S.x1 - S.x0) / 2, 0.06, 0, Math.max(1.2, D.top + hr - H(mx, wz0)), 7);
    }

    // ================================================================ furniture, deck + terrace
    const deckchair = (x: number, y: number, z: number, yaw: number, cloth: string) => {
      // frame: two low side rails, a sling seat and a reclined back (front = facing direction)
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      const sx = Math.cos(yaw),
        sz = -Math.sin(yaw);
      for (const s of [-1, 1]) det.box(x + sx * s * 0.29, y, z + sz * s * 0.29, 0.05, 0.3, 1.25, yaw, WOOD_L);
      det.box(x + fx * 0.15, y + DECKCHAIR_SEAT - 0.05, z + fz * 0.15, 0.56, 0.05, 0.62, yaw, cloth, 0.12);
      det.box(x - fx * 0.3, y + DECKCHAIR_SEAT - 0.03, z - fz * 0.3, 0.56, 0.05, 0.78, yaw, cloth, 0.95);
    };
    const cloths = ["#2f6fe0", "#e9eef4", "#2f6fe0", "#f2c94c"];
    // The outdoor seats (world/seats.ts) stand on the terrain: the deck's chairs and tables are drawn and the
    // terrace life sits people on them, but they are not offered to the player, who would sit at ground level
    // under the deck.
    P.deckChairs.forEach((c, i) => deckchair(c.x, D.top, c.z, c.yaw, cloths[i % cloths.length]));
    P.terraceChairs.forEach((c, i) => {
      const y = H(c.x, c.z);
      deckchair(c.x, y, c.z, c.yaw, cloths[(i * 3 + 1) % cloths.length]);
      addSeat(`tuikku:tc${i}`, c.x, c.z, y, c.yaw, DECKCHAIR_SEAT, 0.6, true);
      det.box(c.x, y - 0.25, c.z, 1.1, 0.3, 1.6, c.yaw, SNOW_SH); // a trodden snow pad
    });
    const picnic = (x: number, y: number, z: number, yaw: number, key: string, onDeck: boolean) => {
      // long axis along local x
      det.box(x, y + 0.72, z, 1.9, 0.06, 0.78, yaw, WOOD_L);
      det.box(x, y + 0.78, z, 1.8, 0.04, 0.7, yaw, SNOW);
      const cx = Math.cos(yaw),
        sz = -Math.sin(yaw); // local x axis in world
      const px = Math.sin(yaw),
        pz = Math.cos(yaw); // local z axis
      for (const s of [-1, 1]) {
        det.box(x + cx * s * 0.7, y, z + sz * s * 0.7, 0.08, 0.72, 0.7, yaw, WOOD);
        det.box(x + px * s * 0.68, y + 0.42, z + pz * s * 0.68, 1.9, 0.05, 0.28, yaw, WOOD_L);
        det.box(x + px * s * 0.68, y, z + pz * s * 0.68, 1.6, 0.42, 0.08, yaw, WOOD);
        // seat faces the table: away from the bench's side; level on sloping ground, so measured per slot
        if (!onDeck) addSeat(`tuikku:${key}${s > 0 ? "a" : "b"}`, x + px * s * 0.66, z + pz * s * 0.66, y, Math.atan2(px * s, pz * s), 0.47, 1.8, true);
      }
      q.addBox(x, z, 0.95, 0.4, yaw, (onDeck ? y - H(x, z) : 0) + 0.78, 0);
    };
    P.deckTables.forEach((t, i) => picnic(t.x, D.top, t.z, t.yaw, `dt${i}`, true));
    P.groundTables.forEach((t, i) => picnic(t.x, H(t.x, t.z), t.z, t.yaw, `gt${i}`, false));
    // furled parasols (winter): pole, the furled canopy, a weighted base
    for (const [x, z] of P.parasols) {
      det.cyl(x, D.top, z, 0.3, 0.12, "#3a3a3a", 8);
      det.cyl(x, D.top, z, 0.035, 2.7, "#d8d8d0", 6);
      det.cyl(x, D.top + 1.15, z, 0.16, 1.5, "#b8322a", 8, 0.25);
      det.cyl(x, D.top + 2.6, z, 0.17, 0.12, SNOW, 8, 0.4);
    }
    // the little outside bar on the deck: counter, back shelf, a lean-to roof, a lamp
    {
      const b = P.deckBar,
        y = D.top;
      const fx = -Math.sin(b.yaw),
        fz = -Math.cos(b.yaw),
        yaw = b.yaw;
      det.box(b.x, y, b.z, 2.6, 1.1, 0.7, yaw, WOOD);
      det.box(b.x + fx * 0.05, y + 1.1, b.z + fz * 0.05, 2.8, 0.06, 0.9, yaw, WOOD_L);
      det.box(b.x - fx * 1.0, y, b.z - fz * 1.0, 2.6, 1.6, 0.4, yaw, WOOD_D);
      for (let k = 0; k < 9; k++)
        det.box(
          b.x - fx * 0.95 + Math.cos(yaw) * (-1.1 + k * 0.27),
          y + 1.6,
          b.z - fz * 0.95 - Math.sin(yaw) * (-1.1 + k * 0.27),
          0.08,
          0.28,
          0.08,
          0,
          ["#2e6b3a", "#c8a040", "#7a2a20", "#dfe6ee"][k % 4],
        );
      for (const s of [-1, 1]) det.box(b.x + fx * 0.6 + Math.cos(yaw) * s * 1.3, y, b.z + fz * 0.6 - Math.sin(yaw) * s * 1.3, 0.12, 2.5, 0.12, yaw, WOOD_D);
      det.box(b.x + fx * 0.1, y + 2.5, b.z + fz * 0.1, 3.0, 0.12, 2.2, yaw, WOOD, -0.12);
      det.box(b.x + fx * 0.1, y + 2.64, b.z + fz * 0.1, 3.0, 0.16, 2.2, yaw, SNOW, -0.12);
      glowG.box(b.x + fx * 0.3, y + 2.3, b.z + fz * 0.3, 0.2, 0.15, 0.2, 0, "#ffd9a0");
      haloPos.push(b.x + fx * 0.3, y + 2.2, b.z + fz * 0.3);
      q.addBox(b.x, b.z, 1.3, 0.4, yaw, y + 1.1 - H(b.x, b.z), 0);
    }

    // ---- ski racks (galvanised bars, skis leaning in pairs), snowmobiles, flags, the pine
    {
      const r = lcg(55);
      const skiCols = ["#e8412c", "#1d5fd6", "#f2c200", "#111111", "#ffffff", "#2e9e44", "#ff5fa2", "#7a3aff"];
      for (const rk of P.racks) {
        const ax = Math.sin(rk.yaw),
          az = Math.cos(rk.yaw); // long axis
        const yaw = rk.yaw + Math.PI / 2;
        const gy = H(rk.x, rk.z);
        for (const s of [-0.5, 0.5]) det.box(rk.x + ax * s * rk.len, gy, rk.z + az * s * rk.len, 0.08, 1.15, 0.5, yaw, METAL);
        det.box(rk.x, gy + 1.05, rk.z, rk.len, 0.06, 0.06, yaw, METAL);
        det.box(rk.x, gy + 0.35, rk.z, rk.len, 0.05, 0.4, yaw, METAL);
        const px = Math.cos(rk.yaw),
          pz = -Math.sin(rk.yaw); // across the rack
        for (let s = -rk.len / 2 + 0.3; s < rk.len / 2 - 0.2; s += 0.32) {
          if (r() < 0.35) continue;
          const col = skiCols[Math.floor(r() * skiCols.length) % skiCols.length],
            side = r() < 0.5 ? 1 : -1;
          for (const o of [0, 0.09])
            det.box(rk.x + ax * (s + o) + px * side * 0.2, gy, rk.z + az * (s + o) + pz * side * 0.2, 0.08, 1.7, 0.02, rk.yaw + Math.PI / 2, col, side * 0.11);
        }
        q.addBox(rk.x, rk.z, 0.25, rk.len / 2, rk.yaw, 1.15, 7);
      }
      const sledCols = ["#111111", "#f2c200", "#c8141c", "#1d5fd6", "#111111"];
      P.sleds.forEach((sl, i) => {
        const gy = H(sl.x, sl.z),
          yaw = sl.yaw,
          fx = -Math.sin(yaw),
          fz = -Math.cos(yaw);
        const col = sledCols[i % sledCols.length];
        det.box(sl.x, gy + 0.18, sl.z, 0.95, 0.4, 2.6, yaw, "#202226"); // track tunnel
        det.box(sl.x + fx * 0.7, gy + 0.32, sl.z + fz * 0.7, 1.0, 0.5, 1.1, yaw, col, 0.25); // hood
        det.box(sl.x - fx * 0.35, gy + 0.58, sl.z - fz * 0.35, 0.5, 0.2, 1.2, yaw, "#141414"); // seat
        det.box(sl.x + fx * 0.25, gy + 0.85, sl.z + fz * 0.25, 0.8, 0.35, 0.05, yaw, "#9fb4c8", -0.5); // windshield
        det.box(sl.x + fx * 0.15, gy + 0.85, sl.z + fz * 0.15, 0.9, 0.05, 0.05, yaw, "#2a2a2a"); // handlebar
        for (const s of [-1, 1])
          det.box(sl.x + fx * 1.25 + Math.cos(yaw) * s * 0.45, gy, sl.z + fz * 1.25 - Math.sin(yaw) * s * 0.45, 0.1, 0.08, 1.0, yaw, "#2a2a2a");
        det.box(sl.x, gy + 0.56, sl.z, 0.9, 0.06, 2.0, yaw, SNOW);
        q.addBox(sl.x, sl.z, 0.55, 1.35, yaw, 1.0, 0);
      });
      for (const [x, z] of P.flags) {
        const gy = H(x, z);
        det.cyl(x, gy, z, 0.06, 8.0, "#f0f0f0", 6, 0.6);
        det.box(x + 0.75, gy + 6.6, z, 1.45, 0.95, 0.02, 0, "#1f5fbf");
        det.box(x + 0.75, gy + 6.95, z + 0.012, 1.45, 0.14, 0.02, 0, "#f4f6fa");
        q.addCircle(x, z, 0.1, 8.0, 7);
      }
      // old gnarled pine, wind-bent towards the east
      const [px, pz] = P.pine,
        gy = H(px, pz);
      det.cyl(px, gy - 0.2, pz, 0.28, 3.2, "#4a3a2c", 6, 0.6, 0, 0.18);
      det.cyl(px - 0.55, gy + 2.8, pz, 0.17, 2.6, "#4a3a2c", 6, 0.6, 0.1, -0.35);
      det.cyl(px + 0.4, gy + 2.6, pz + 0.3, 0.12, 2.0, "#4a3a2c", 5, 0.5, -0.3, 0.6);
      const crowns: [number, number, number, number][] = [
        [-1.1, 5.1, 0, 1.5],
        [0.9, 4.2, 0.5, 1.2],
        [-0.2, 6.0, -0.3, 1.1],
        [1.4, 5.4, -0.4, 0.9],
      ];
      for (const [dx, dy, dz, s] of crowns) {
        det.cyl(px + dx, gy + dy - 0.35 * s, pz + dz, s * 1.15, 0.7 * s, "#24382a", 7, 0.55);
        det.cyl(px + dx, gy + dy + 0.3 * s, pz + dz, s * 0.75, 0.3 * s, SNOW, 7, 0.4);
      }
      q.addCircle(px, pz, 0.35, 6, 7);
    }

    // ---- the green octagonal pavilion (the OSM shed west of the deck)
    if (P.pavilion) {
      const pv = P.pavilion,
        gy = Math.min(...pv.pts.map((p) => H(p[0], p[1])));
      const R = Math.min(2.6, Math.min(...pv.pts.map((p) => Math.hypot(p[0] - pv.cx, p[1] - pv.cz))) * 0.98);
      const wallTop = gy + 2.5,
        roofTop = wallTop + 2.2;
      const ring = Array.from({ length: 8 }, (_, k) => {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        return [pv.cx + Math.cos(a) * R, pv.cz + Math.sin(a) * R] as [number, number];
      });
      for (let k = 0; k < 8; k++) {
        const a = ring[k],
          b = ring[(k + 1) % 8];
        // ring is counter-clockwise in (x, z) seen from above: (x right, z down) => winding for outward faces is b->a
        wood.quad([b[0], gy - 0.3, b[1]], [a[0], gy - 0.3, a[1]], [a[0], wallTop, a[1]], [b[0], wallTop, b[1]], "#5fae7c", [0, 0, 1.5, 0, 1.5, 1.7, 0, 1.7]);
        const ea: [number, number] = [pv.cx + (a[0] - pv.cx) * 1.25, pv.cz + (a[1] - pv.cz) * 1.25],
          eb: [number, number] = [pv.cx + (b[0] - pv.cx) * 1.25, pv.cz + (b[1] - pv.cz) * 1.25];
        solid.tri([eb[0], wallTop - 0.1, eb[1]], [ea[0], wallTop - 0.1, ea[1]], [pv.cx, roofTop, pv.cz], k % 2 ? "#2f7a4c" : "#2a6c44");
        solid.tri([eb[0], wallTop + 0.05, eb[1]], [ea[0], wallTop + 0.05, ea[1]], [pv.cx, roofTop + 0.12, pv.cz], SNOW);
        solid.quad([eb[0], wallTop - 0.25, eb[1]], [ea[0], wallTop - 0.25, ea[1]], [ea[0], wallTop + 0.05, ea[1]], [eb[0], wallTop + 0.05, eb[1]], "#f0f0ea");
        // windows on every other side, the door facing the deck (east)
        const mx = (a[0] + b[0]) / 2,
          mz = (a[1] + b[1]) / 2,
          ox = mx - pv.cx,
          oz = mz - pv.cz,
          ol = Math.hypot(ox, oz);
        const yaw = Math.atan2(ox, oz);
        if (ox / ol > 0.85) {
          det.box(mx + (ox / ol) * 0.04, gy, mz + (oz / ol) * 0.04, 0.9, 2.0, 0.08, yaw, "#f0f0ea");
          det.box(mx + (ox / ol) * 0.06, gy, mz + (oz / ol) * 0.06, 0.75, 1.9, 0.08, yaw, "#2a5a3c");
        } else if (k % 2 === 0) {
          const tx = -oz / ol,
            tz = ox / ol;
          glass.quad(
            [mx - tx * 0.4 + (ox / ol) * 0.05, gy + 1.0, mz - tz * 0.4 + (oz / ol) * 0.05],
            [mx + tx * 0.4 + (ox / ol) * 0.05, gy + 1.0, mz + tz * 0.4 + (oz / ol) * 0.05],
            [mx + tx * 0.4 + (ox / ol) * 0.05, gy + 1.8, mz + tz * 0.4 + (oz / ol) * 0.05],
            [mx - tx * 0.4 + (ox / ol) * 0.05, gy + 1.8, mz - tz * 0.4 + (oz / ol) * 0.05],
            "#ffffff",
            [0.6, 0.3, 0.75, 0.3, 0.75, 0.7, 0.6, 0.7],
          );
          det.box(mx + (ox / ol) * 0.06, gy + 0.95, mz + (oz / ol) * 0.06, 0.95, 0.08, 0.1, yaw, "#f0f0ea");
        }
      }
      solid.cyl(pv.cx, roofTop, pv.cz, 0.06, 0.6, "#c8a040", 6, 0.3);
    }

    // ================================================================ meshes
    const mk = (g: G, mat: THREE.Material, name: string, uv: boolean, parent: THREE.Object3D) => {
      if (!g.pos.length) return null;
      const m = new THREE.Mesh(g.build(uv), mat);
      m.name = name;
      parent.add(m);
      return m;
    };
    mk(stone, this.stoneMat, "tuikku-stone", true, this.group);
    mk(wood, this.woodMat, "tuikku-timber", true, this.group);
    mk(solid, this.solidMat, "tuikku-roof", false, this.group);
    const gm = mk(glass, this.glassMat, "tuikku-glass", true, this.group);
    if (gm) gm.userData.noShadow = true;
    const glw = mk(glowG, this.glowMat, "tuikku-lamps", false, this.detail);
    if (glw) glw.userData.noShadow = true;
    mk(det, this.solidMat, "tuikku-props", false, this.detail);
    this.halo = haloPoints(haloPos, "#ffcf8a", 2.6);
    this.halo.name = "tuikku-halo";
    this.detail.add(this.halo);
    this.group.add(this.detail);
    this.stats = {
      tris: {
        shell: stone.tris + wood.tris + solid.tris,
        detail: det.tris + glowG.tris,
        glass: glass.tris,
        total: stone.tris + wood.tris + solid.tris + det.tris + glowG.tris + glass.tris + 4,
      },
    };

    // the generic venue sign town.ts hangs at the door: the roof letters and the door plate replace it
    const generic = town.getObjectByName("sign:" + P.venue.id);
    if (generic) generic.visible = false;
  }

  /** circles [x, z, r, …] the forest and the clutter keep clear of (deck, terrace, racks, sleds) */
  get clear(): number[] {
    const P = this.plan,
      D = P.deck;
    const out = [(D.x0 + D.x1) / 2, (D.z0 + D.z1) / 2, 9, D.x0 - 7, (D.z0 + D.z1) / 2 + 1, 10, (P.stair.x0 + P.stair.x1) / 2, P.stair.z0, 5];
    for (const r of P.racks) out.push(r.x, r.z, 3.5);
    out.push(P.sleds[2].x, P.sleds[2].z, 5.5, P.flags[1][0], P.flags[1][1], 4);
    return out;
  }

  /** the window view inside needs the forest (World load order: after the forest is planted) */
  setForest(densityAt: (x: number, z: number) => number, hf: Heightfield, f: WorldFeatures): void {
    setTuikkuViewSource({ plan: this.plan, heightAt: (x, z) => hf.heightAt(x, z), density: densityAt, features: f, half: hf.half });
  }

  /** 0 = day … 1 = night (World.setTimeOfDay) */
  setNight(n: number): void {
    this.glassMat.emissiveIntensity = 0.35 + 1.45 * n;
    this.stoneMat.color.setScalar(1.05 + 0.6 * n);
    this.woodMat.color.setScalar(1.1 + 0.7 * n);
    this.solidMat.color.setScalar(1 + 0.5 * n);
    this.glowMat.color.setScalar(0.55 + 0.6 * n);
    this.signMat.color.setScalar(0.8 + 0.45 * n);
    (this.halo.material as THREE.PointsMaterial).opacity = 0.15 + 0.85 * n;
  }

  /** distance culling of the small stuff (furniture, racks, lamps) */
  update(camera: THREE.Camera): void {
    const p = camera.position;
    const range = quality.tier === "low" ? 260 : 480;
    this.detail.visible = (p.x - this.plan.cx) ** 2 + (p.z - this.plan.cz) ** 2 < range * range;
  }
}
