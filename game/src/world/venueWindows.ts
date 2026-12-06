// See-through shop windows on venue buildings: the ground floor of each venue's street wall gets a
// glass storefront with a lit room behind it and people inside (a few NPC patrons by hour, plus remote
// players who are in that venue's interior, mapped from their interior-local position).
//
// How it stays cheap:
//  - the wall itself is not rebuilt: the shared town wall/log material gets a tiny fragment `discard`
//    for the nearest few storefronts (uniform list, refreshed each frame), so the window band becomes a hole;
//  - behind every storefront sits a static "room box" (back wall with light pools, floor, ceiling,
//    pendant lamps); rooms, frames and glass of ALL venues are merged into 3 meshes, and storefronts
//    that are not cut this frame are collapsed in the vertex shader (per-venue on/off uniform);
//  - figures use one CharacterBatch (instanced), only for venues within ~80 m that face the camera.
import * as THREE from "three";
import type { Town, VenueFront } from "./town";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import { dancePose, occupancy, sitPose } from "../interiors/life";
import { gigOn } from "../interiors/band";
import type { InteriorLayout } from "../interiors/layout";
import type { RemoteLike } from "../interiors";
import type { VenueData, VenueKind } from "../types";

/** storefronts cut into the walls at once (nearest first) */
const MAX_CUT = 16;
const CUT_RANGE = 150;
const FIG_RANGE = 80;
// net flag bits (src/net/protocol.ts F)
const NF = { seated: 16, dance: 256, cup: 4096 };

interface Slot {
  s: number;
  d: number;
  look: Look;
  seed: number;
  th: number;
  sit: boolean;
  /** facing: angle from the inward normal */
  face: number;
  pose: Pose;
}

interface Win {
  idx: number;
  venue: VenueFront["venue"];
  kind: VenueKind;
  ax: number;
  az: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  /** two window runs along the wall either side of the door: [a0,a1], [b0,b1] (empty = [0,0]) */
  segs: [number, number, number, number];
  doorS: number;
  y0: number;
  y1: number;
  base: number;
  depth: number;
  cx: number;
  cz: number;
  radius: number;
  slots: Slot[];
}

const KIND_COLORS: Record<VenueKind, { wall: string; floor: string; accent: string; accent2?: string }> = {
  bar: { wall: "#7a4a2a", floor: "#3a2416", accent: "#ffb347" },
  club: { wall: "#3a1a4a", floor: "#150a1c", accent: "#ff4fd8", accent2: "#3fd8ff" },
  restaurant: { wall: "#c99a6a", floor: "#5a3a24", accent: "#ffd28a" },
  cafe: { wall: "#dcb88e", floor: "#6a4a30", accent: "#ffe2aa" },
  hotel: { wall: "#bfa07e", floor: "#4a3628", accent: "#ffd8a0" },
  shop: { wall: "#dad6ce", floor: "#8a8a88", accent: "#ffffff" },
  rental: { wall: "#d0d4da", floor: "#7a7e84", accent: "#e8f2ff" },
  sauna: { wall: "#a87848", floor: "#5a3a20", accent: "#ffb060" },
};

class Geo {
  pos: number[] = [];
  col: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  ven: number[] = [];
  v = 0;
  /** quad a-b-c-d (any winding; materials are double sided or normals given) */
  quad(a: number[], b: number[], c: number[], d: number[], ca: THREE.Color, cb = ca, cc = cb, cd = ca, n = [0, 1, 0], uv?: number[][]): void {
    const P = [a, b, c, a, c, d];
    const C = [ca, cb, cc, ca, cc, cd];
    const U = uv ? [uv[0], uv[1], uv[2], uv[0], uv[2], uv[3]] : null;
    for (let i = 0; i < 6; i++) {
      this.pos.push(P[i][0], P[i][1], P[i][2]);
      this.col.push(C[i].r, C[i].g, C[i].b);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(U ? U[i][0] : 0, U ? U[i][1] : 0);
      this.ven.push(this.v);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("aVen", new THREE.Float32BufferAttribute(this.ven, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Collapse vertices of storefronts that are not cut this frame (and scale their colour by the on value). */
function venueSwitch(mat: THREE.Material, act: { value: Float32Array }, key: string, extra?: (sh: THREE.WebGLProgramParametersWithUniforms) => void): void {
  const n = act.value.length;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVwAct = act;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nattribute float aVen;\nuniform float uVwAct[${n}];`).replace(
      "#include <begin_vertex>",
      `float vwAct = uVwAct[int(aVen + 0.5)];
vec3 transformed = vwAct > 0.0 ? vec3(position) : vec3(0.0);
#ifdef USE_COLOR
vColor.rgb *= vwAct;
#endif`,
    );
    extra?.(sh);
  };
  mat.customProgramCacheKey = () => key;
}

function glassTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a3a3a";
  g.fillRect(0, 0, 128, 128);
  // a couple of soft diagonal reflection streaks
  g.translate(64, 64);
  g.rotate(-0.6);
  for (const [x, w, a] of [
    [-30, 26, 0.55],
    [8, 9, 0.4],
    [34, 16, 0.3],
  ] as const) {
    const gr = g.createLinearGradient(x - w, 0, x + w, 0);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(0.5, `rgba(255,255,255,${a})`);
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(x - w, -120, w * 2, 240);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class VenueWindows {
  readonly group = new THREE.Group();
  readonly batch = new CharacterBatch(110, "venue-window-people");
  private wins: Win[] = [];
  private byVenue = new Map<string, Win>();
  private act: { value: Float32Array };
  private cut = { value: new Float32Array(MAX_CUT * 12) };
  private cutN = { value: 0 };
  private roomMat: THREE.MeshBasicMaterial;
  private glassMat: THREE.MeshBasicMaterial;
  private night = 1;
  private remotePoses = new Map<number, { pose: Pose; phase: number }>();
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sph = new THREE.Sphere();
  private spans = new Map<string, [number, number]>();
  /** x extent of the walkable ground-floor rooms around the entrance */
  private roomSpan(id: string, lay: InteriorLayout): [number, number] {
    let r = this.spans.get(id);
    if (!r) {
      let x0 = Infinity,
        x1 = -Infinity;
      for (const m of lay.rooms) {
        if (m.closed || m.outdoor || Math.abs((m.x0 + m.x1) / 2 - lay.spawn.x) > 25) continue;
        x0 = Math.min(x0, m.x0);
        x1 = Math.max(x1, m.x1);
      }
      r = x0 < x1 ? [x0 + 0.5, x1 - 0.5] : [lay.spawn.x - 5, lay.spawn.x + 5];
      this.spans.set(id, r);
    }
    return r;
  }
  /** venues cut / figures drawn last frame (debug) */
  stats = { cut: 0, figures: 0, remotes: 0 };

  constructor(town: Town, venues: readonly VenueData[]) {
    this.group.name = "venue-windows";
    for (const f of town.venueFronts) {
      const w = this.makeWin(f, this.wins.length);
      if (w) {
        this.wins.push(w);
        this.byVenue.set(f.venue.id, w);
      }
    }
    this.act = { value: new Float32Array(Math.max(1, this.wins.length)) };

    const room = new Geo(),
      frame = new Geo(),
      glass = new Geo();
    for (const w of this.wins) this.buildWin(w, room, frame, glass);

    this.roomMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    venueSwitch(this.roomMat, this.act, "vw-room");
    const frameMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    venueSwitch(frameMat, this.act, "vw-frame");
    this.glassMat = new THREE.MeshBasicMaterial({
      color: "#b8d0e4",
      map: glassTexture(),
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    venueSwitch(this.glassMat, this.act, "vw-glass");
    const meshes = [new THREE.Mesh(room.geometry(), this.roomMat), new THREE.Mesh(frame.geometry(), frameMat), new THREE.Mesh(glass.geometry(), this.glassMat)];
    meshes[0].name = "venue-rooms";
    meshes[1].name = "venue-window-frames";
    meshes[2].name = "venue-glass";
    meshes[2].renderOrder = 2;
    for (const m of meshes) this.group.add(m);
    this.group.add(this.batch.group);
    // (perf) people behind the glass are inside the building's walls: their shadows never show, skip the shadow pass
    this.batch.group.traverse((o) => (o.userData.noShadow = true));

    // other venues sharing a building (or lacking a usable front) show their guests behind the nearest storefront
    for (const v of venues) {
      if (this.byVenue.has(v.id)) continue;
      let best: Win | null = null,
        bd = 40;
      for (const w of this.wins) {
        const d = Math.hypot(w.venue.door[0] - v.door[0], w.venue.door[1] - v.door[1]);
        if (d < bd) {
          bd = d;
          best = w;
        }
      }
      if (best) this.byVenue.set(v.id, best);
    }
    this.cutWalls(town.wallMat);
    this.cutWalls(town.logMat);
  }

  /** Let the nearest storefronts through the shared building wall material (fragment discard). */
  private cutWalls(mat: THREE.Material): void {
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      sh.uniforms.uVwCut = this.cut;
      sh.uniforms.uVwCutN = this.cutN;
      // vGWPos (world position) comes from applyGlow (lights.ts)
      sh.fragmentShader = sh.fragmentShader.replace(
        "void main() {",
        `uniform vec4 uVwCut[${MAX_CUT * 3}];
uniform int uVwCutN;
void main() {
  for (int i = 0; i < ${MAX_CUT}; i++) {
    if (i >= uVwCutN) break;
    vec4 a = uVwCut[i * 3];
    vec4 b = uVwCut[i * 3 + 1];
    vec4 c = uVwCut[i * 3 + 2];
    vec2 d = vGWPos.xz - a.xy;
    float s = dot(d, a.zw);
    float off = d.y * a.z - d.x * a.w;
    if (abs(off) < 0.08 && vGWPos.y > c.x && vGWPos.y < c.y && ((s > b.x && s < b.y) || (s > b.z && s < b.w))) discard;
  }`,
      );
    };
    mat.customProgramCacheKey = () => prevKey.call(mat) + "-vwcut";
    mat.needsUpdate = true;
  }

  private makeWin(f: VenueFront, idx: number): Win | null {
    const pts = f.pts;
    const [ax, az] = pts[f.edge];
    const [bx, bz] = pts[(f.edge + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len,
      uz = (bz - az) / len;
    const nx = -uz,
      nz = ux;
    // building depth behind this wall
    let inward = 0;
    for (const [x, z] of pts) inward = Math.max(inward, -((x - ax) * nx + (z - az) * nz));
    if (inward < 2.2) return null;
    const depth = Math.min(3.2, Math.max(1.8, inward * 0.5), inward - 0.4);
    const lo = Math.max(0.6, f.doorS - 8),
      hi = Math.min(len - 0.6, f.doorS + 8);
    const g0 = f.doorS - 1.35,
      g1 = f.doorS + 1.35;
    let a0 = lo,
      a1 = Math.min(g0, hi),
      b0 = Math.max(g1, lo),
      b1 = hi;
    if (a1 - a0 < 1.2) a0 = a1 = 0;
    if (b1 - b0 < 1.2) b0 = b1 = 0;
    if (a0 === a1 && b0 === b1) return null;
    const y0 = f.base + 0.7;
    const y1 = Math.min(f.base + 2.5, f.top - 0.4);
    if (y1 - y0 < 1.0) return null;
    const kind = f.venue.kind;
    const r = new Rng(idx * 7919 + 17);
    const slots: Slot[] = [];
    for (const [s0, s1] of [
      [a0, a1],
      [b0, b1],
    ]) {
      if (s1 - s0 < 1) continue;
      const n = Math.max(1, Math.floor((s1 - s0) / 0.8));
      for (let k = 0; k < n; k++) {
        const sit = kind === "restaurant" || kind === "cafe" ? r.chance(0.7) : kind === "bar" ? r.chance(0.3) : kind === "hotel" ? r.chance(0.4) : false;
        const base = makeLook(r, kind === "club" ? "street" : r.chance(0.5) ? "ski" : "street");
        const look: Look = { ...base, hatType: base.hatType === 1 ? 0 : base.hatType };
        slots.push({
          s: s0 + ((k + 0.5) / n) * (s1 - s0) + r.range(-0.2, 0.2),
          d: Math.min(depth - 0.45, r.range(0.55, 1.6)),
          look,
          seed: r.range(0, 100),
          th: r.next(),
          sit,
          face: sit ? (r.chance(0.5) ? Math.PI / 2 : -Math.PI / 2) : r.pick([Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI * 0.75, -Math.PI * 0.75, 0.3]),
          pose: newPose(),
        });
      }
    }
    const mid = ((a0 === a1 ? b0 : a0) + (b0 === b1 ? a1 : b1)) / 2;
    return {
      idx,
      venue: f.venue,
      kind,
      ax,
      az,
      ux,
      uz,
      nx,
      nz,
      segs: [a0, a1, b0, b1],
      doorS: f.doorS,
      y0,
      y1,
      base: f.base,
      depth,
      cx: ax + ux * mid,
      cz: az + uz * mid,
      radius: (hi - lo) / 2 + 2,
      slots,
    };
  }

  private buildWin(w: Win, room: Geo, frame: Geo, glass: Geo): void {
    room.v = frame.v = glass.v = w.idx;
    const pal = KIND_COLORS[w.kind];
    const wallC = new THREE.Color(pal.wall),
      floorC = new THREE.Color(pal.floor);
    const acc = new THREE.Color(pal.accent),
      acc2 = new THREE.Color(pal.accent2 ?? pal.accent);
    const P = (s: number, y: number, d: number) => [w.ax + w.ux * s - w.nx * d, y, w.az + w.uz * s - w.nz * d];
    const yb = w.base - 0.05,
      yt = Math.max(w.y1 + 0.25, w.base + 2.7);
    const D = w.depth;
    const dark = wallC.clone().multiplyScalar(0.45);
    const lit = wallC.clone().lerp(acc, 0.35).multiplyScalar(1.25);
    const ceil = wallC.clone().multiplyScalar(0.3);
    const side = wallC.clone().multiplyScalar(0.7);
    const frameC = new THREE.Color(["#1e1a17", "#2a1e16", "#e9e4da", "#30343a"][w.idx % 4]);
    const nOut = [w.nx, 0, w.nz];
    for (const [s0, s1] of [
      [w.segs[0], w.segs[1]],
      [w.segs[2], w.segs[3]],
    ]) {
      if (s1 - s0 < 0.5) continue;
      const e0 = s0 - 0.05,
        e1 = s1 + 0.05;
      // floor, ceiling, side walls
      room.quad(P(e0, yb, 0), P(e1, yb, 0), P(e1, yb, D), P(e0, yb, D), floorC, floorC, floorC.clone().multiplyScalar(0.6), floorC.clone().multiplyScalar(0.6));
      room.quad(P(e0, yt, 0), P(e1, yt, 0), P(e1, yt, D), P(e0, yt, D), ceil);
      room.quad(P(e0, yb, 0), P(e0, yb, D), P(e0, yt, D), P(e0, yt, 0), side, dark, dark, side);
      room.quad(P(e1, yb, 0), P(e1, yb, D), P(e1, yt, D), P(e1, yt, 0), side, dark, dark, side);
      // back wall in strips: light pools under each pendant
      const n = Math.max(1, Math.round((e1 - e0) / 1.6));
      for (let k = 0; k < n; k++) {
        const sa = e0 + ((e1 - e0) * k) / n,
          sb = e0 + ((e1 - e0) * (k + 1)) / n,
          sm = (sa + sb) / 2;
        const ym = w.base + 1.9;
        room.quad(P(sa, yb, D), P(sm, yb, D), P(sm, ym, D), P(sa, ym, D), dark, dark, lit, wallC);
        room.quad(P(sm, yb, D), P(sb, yb, D), P(sb, ym, D), P(sm, ym, D), dark, dark, wallC, lit);
        room.quad(P(sa, ym, D), P(sm, ym, D), P(sm, yt, D), P(sa, yt, D), wallC, lit, ceil, ceil);
        room.quad(P(sm, ym, D), P(sb, ym, D), P(sb, yt, D), P(sm, yt, D), lit, wallC, ceil, ceil);
        // pendant lamp
        const lc = (k % 2 ? acc2 : acc).clone().multiplyScalar(2.2);
        const ly = w.y1 - 0.12,
          ld = Math.min(1.1, D * 0.45);
        room.quad(P(sm - 0.16, ly, ld), P(sm + 0.16, ly, ld), P(sm + 0.12, ly + 0.14, ld), P(sm - 0.12, ly + 0.14, ld), lc);
        room.quad(P(sm - 0.01, ly + 0.14, ld), P(sm + 0.01, ly + 0.14, ld), P(sm + 0.01, yt, ld), P(sm - 0.01, yt, ld), ceil);
      }
      // back bar shelf / menu board: a lit band on the back wall
      if (w.kind !== "shop" && w.kind !== "rental") {
        const sh = acc.clone().multiplyScalar(w.kind === "club" ? 1.6 : 1.1);
        const sh2 = acc2.clone().multiplyScalar(w.kind === "club" ? 1.6 : 0.8);
        room.quad(
          P(e0 + 0.2, w.base + 1.3, D - 0.03),
          P(e1 - 0.2, w.base + 1.3, D - 0.03),
          P(e1 - 0.2, w.base + 1.58, D - 0.03),
          P(e0 + 0.2, w.base + 1.58, D - 0.03),
          sh,
          sh2,
          sh2,
          sh,
        );
      } else {
        // shelves with goods
        for (const y of [1.0, 1.5, 2.0]) {
          const c = acc.clone().multiplyScalar(0.9);
          room.quad(
            P(e0 + 0.2, w.base + y, D - 0.05),
            P(e1 - 0.2, w.base + y, D - 0.05),
            P(e1 - 0.2, w.base + y + 0.3, D - 0.05),
            P(e0 + 0.2, w.base + y + 0.3, D - 0.05),
            c,
            c.clone().multiplyScalar(0.6),
          );
        }
      }
      // window counter just inside the glass (hides legs, holds drinks)
      const wood = floorC.clone().multiplyScalar(1.3);
      room.quad(P(e0, w.y0 - 0.02, 0.02), P(e1, w.y0 - 0.02, 0.02), P(e1, w.y0 - 0.02, 0.32), P(e0, w.y0 - 0.02, 0.32), wood);
      room.quad(P(e0, yb, 0.32), P(e1, yb, 0.32), P(e1, w.y0 - 0.02, 0.32), P(e0, w.y0 - 0.02, 0.32), floorC.clone().multiplyScalar(0.5));

      // frame: sill, head, jambs, mullions (boxes straddling the wall plane)
      const bx = (sa: number, sb: number, ya: number, yb2: number, out: number, inn: number) => {
        const f = (s: number, y: number, d: number) => P(s, y, d);
        const sidesN = [-w.ux, 0, -w.uz];
        frame.quad(f(sa, ya, -out), f(sb, ya, -out), f(sb, yb2, -out), f(sa, yb2, -out), frameC, frameC, frameC, frameC, nOut);
        frame.quad(f(sa, yb2, -out), f(sb, yb2, -out), f(sb, yb2, inn), f(sa, yb2, inn), frameC, frameC, frameC, frameC, [0, 1, 0]);
        frame.quad(f(sa, ya, -out), f(sb, ya, -out), f(sb, ya, inn), f(sa, ya, inn), frameC, frameC, frameC, frameC, [0, -1, 0]);
        frame.quad(f(sa, ya, -out), f(sa, yb2, -out), f(sa, yb2, inn), f(sa, ya, inn), frameC, frameC, frameC, frameC, sidesN);
        frame.quad(f(sb, ya, -out), f(sb, yb2, -out), f(sb, yb2, inn), f(sb, ya, inn), frameC, frameC, frameC, frameC, [w.ux, 0, w.uz]);
      };
      bx(s0 - 0.08, s1 + 0.08, w.y0 - 0.1, w.y0 + 0.02, 0.14, 0.05); // sill
      bx(s0 - 0.08, s1 + 0.08, w.y1 - 0.02, w.y1 + 0.1, 0.06, 0.05); // head
      bx(s0 - 0.08, s0 + 0.04, w.y0, w.y1, 0.06, 0.05);
      bx(s1 - 0.04, s1 + 0.08, w.y0, w.y1, 0.06, 0.05);
      const panes = Math.max(1, Math.round((s1 - s0) / 1.5));
      for (let k = 1; k < panes; k++) {
        const s = s0 + ((s1 - s0) * k) / panes;
        bx(s - 0.035, s + 0.035, w.y0, w.y1, 0.04, 0.03);
      }
      // glass (2 cm proud of the wall plane)
      const gc = new THREE.Color(1, 1, 1);
      glass.quad(P(s0, w.y0, -0.02), P(s1, w.y0, -0.02), P(s1, w.y1, -0.02), P(s0, w.y1, -0.02), gc, gc, gc, gc, nOut, [
        [s0 / 2.2, (w.y0 - w.base) / 2.2],
        [s1 / 2.2, (w.y0 - w.base) / 2.2],
        [s1 / 2.2, (w.y1 - w.base) / 2.2],
        [s0 / 2.2, (w.y1 - w.base) / 2.2],
      ]);
    }
  }

  setNight(n: number): void {
    this.night = n;
    // rooms read darker than the snow by day, warm and bright at night
    this.roomMat.color.setScalar(0.5 + 0.85 * n);
    this.glassMat.opacity = 0.32 - 0.2 * n;
    this.batch.glow.value = 0.12 + 0.3 * n;
  }

  /**
   * Per frame (outdoors). `remotes`: remote players (those inside a venue are drawn behind its window);
   * `layoutOf`: interior layout by id (to map interior-local x/z onto the window wall).
   */
  private lastT = 0;
  update(camera: THREE.Camera, hour: number, remotes: Iterable<RemoteLike> | null, layoutOf: (id: string) => InteriorLayout | null): void {
    const cp = camera.position;
    // ---- which storefronts are cut this frame
    const near: { w: Win; d: number }[] = [];
    for (const w of this.wins) {
      const d = Math.hypot(w.cx - cp.x, w.cz - cp.z);
      if (d < CUT_RANGE) near.push({ w, d });
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MAX_CUT) near.length = MAX_CUT;
    const act = this.act.value;
    act.fill(0);
    const cut = this.cut.value;
    for (let i = 0; i < near.length; i++) {
      const w = near[i].w;
      const occ = occupancy(w.kind, hour);
      act[w.idx] = 0.45 + 0.55 * Math.min(1, occ * 1.6); // closed-ish places are dimmer
      const o = i * 12;
      cut[o] = w.ax;
      cut[o + 1] = w.az;
      cut[o + 2] = w.ux;
      cut[o + 3] = w.uz;
      cut[o + 4] = w.segs[0];
      cut[o + 5] = w.segs[1];
      cut[o + 6] = w.segs[2];
      cut[o + 7] = w.segs[3];
      cut[o + 8] = w.y0;
      cut[o + 9] = w.y1;
      cut[o + 10] = 0;
      cut[o + 11] = 0;
    }
    this.cutN.value = near.length;
    this.stats.cut = near.length;

    // ---- people behind the glass
    const b = this.batch;
    b.begin();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const t = performance.now() / 1000;
    const fdt = Math.max(0, Math.min(0.1, t - (this.lastT || t))); // frame time for the remotes' walk cycles
    this.lastT = t;
    const nightlife = hour % 24 >= 22 || hour % 24 < 3.5;
    const shown = new Set<Win>();
    for (const { w, d } of near) {
      if (d > FIG_RANGE) break;
      // from behind the building you can't see in
      if ((cp.x - w.cx) * w.nx + (cp.z - w.cz) * w.nz < 0.3) continue;
      this.sph.center.set(w.cx, w.base + 1.5, w.cz);
      this.sph.radius = w.radius;
      if (!this.frustum.intersectsSphere(this.sph)) continue;
      shown.add(w);
      const occ = w.venue.name.match(/areena|arena/i) && gigOn(hour) ? 1 : occupancy(w.kind, hour);
      const lod = d < 32 ? 0 : 1;
      for (const sl of w.slots) {
        if (sl.th >= occ * 0.85) continue;
        const p = sl.pose;
        let sit = sl.sit;
        const dance = (w.kind === "club" && (nightlife || occ > 0.5)) || (w.kind === "bar" && nightlife && sl.th < 0.45);
        if (dance) sit = false;
        if (sit) sitPose(p, t, sl.seed, w.kind === "bar" ? 0.76 : 0.46, true);
        else if (dance) dancePose(p, t, sl.seed, Math.floor(sl.seed) % 3, 0);
        else idlePose(p, t, sl.th < occ * 0.4 ? 1 : 0, sl.seed);
        const s = sl.s + (sit ? 0 : Math.sin(t * 0.07 + sl.seed) * 0.25);
        const x = w.ax + w.ux * s - w.nx * sl.d,
          z = w.az + w.uz * s - w.nz * sl.d;
        // facing: angle `face` from the outward normal (towards the street) around y
        const c = Math.cos(sl.face),
          sn = Math.sin(sl.face);
        const fx = w.nx * c + w.ux * sn,
          fz = w.nz * c + w.uz * sn;
        b.add(x, w.base, z, Math.atan2(-fx, -fz), p, sl.look, lod);
      }
    }

    // ---- remote players inside venues
    let nr = 0;
    if (remotes) {
      for (const r of remotes) {
        const c = r.cur;
        if (!c || !c.interior) continue;
        const w = this.byVenue.get(c.interior);
        if (!w || !shown.has(w)) continue;
        const lay = layoutOf(c.interior);
        if (!lay) continue;
        const dx = c.x - lay.spawn.x;
        if (Math.abs(dx) > 25) continue; // hotel rooms upstairs etc.
        let rp = this.remotePoses.get(r.id);
        if (!rp) this.remotePoses.set(r.id, (rp = { pose: newPose(), phase: 0 }));
        // interior +x -> along the window runs (room width spread over them), +z (towards the entrance) -> towards the glass
        const [x0, x1] = this.roomSpan(c.interior, lay);
        const [a0, a1, b0, b1] = w.segs;
        const la = Math.max(0, a1 - a0 - 0.6),
          lb = Math.max(0, b1 - b0 - 0.6);
        const k = Math.max(0, Math.min(1, (c.x - x0) / Math.max(1, x1 - x0))) * (la + lb);
        const s = k < la ? a0 + 0.3 + k : b0 + 0.3 + (k - la);
        const front = lay.spawn.z + 2.1;
        const dep = Math.max(0.5, Math.min(w.depth - 0.4, 0.5 + (front - c.z) * 0.12));
        const p = rp.pose;
        const seated = (c.flags & NF.seated) !== 0;
        if (c.flags & NF.dance) dancePose(p, t, r.id * 0.37, Math.floor(t / 3) % 3, 0);
        else if (seated) sitPose(p, t, r.id, 0.46, (c.flags & NF.cup) !== 0);
        else if (c.speed > 0.25) {
          rp.phase = (rp.phase + stridePhase(fdt * c.speed, c.speed)) % (Math.PI * 200); // distance-driven (src/npc/anim.ts)
          walkPose(p, rp.phase, c.speed);
        } else idlePose(p, t, c.flags & NF.cup ? 1 : 0, r.id);
        // interior facing -> world facing (yaw 0 faces -z)
        const ix = -Math.sin(c.yaw),
          iz = -Math.cos(c.yaw);
        const fx = ix * w.ux + iz * w.nx,
          fz = ix * w.uz + iz * w.nz;
        const x = w.ax + w.ux * s - w.nx * dep,
          z = w.az + w.uz * s - w.nz * dep;
        b.add(x, w.base, z, Math.atan2(-fx, -fz), p, r.look, 0);
        nr++;
      }
    }
    b.end();
    this.stats.figures = b.drawn;
    this.stats.remotes = nr;
  }
}
