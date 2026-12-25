import * as THREE from "three";
import { stepsIn } from "../npc/body/steps";
import { LOW_END } from "../ui/device";
import { drawInCells } from "../render/cells";
import { Chunked, type MeshBuilder, Proto } from "../world/mesh";
import type { RoofInfo } from "../world/roofs";
import { LADDER, type LadderPlan, type RoofAccess, STAIR, type StairPlan, toWorld, towerLength } from "./plan";

const CHUNK = 250;
export const RANGE = 650;
export const RANGE_LOW = 280;
/** The snow is thicker at the eave than at the ridge. */
const OVER_EAVE_SNOW_M = 0.12;
const LANDING_ON_SNOW_M = 0.2;
const RUNG = 0.3;
const ROOF_RUNG = 0.4;

const STEEL = new THREE.Color("#9aa1a8");
const DARK = new THREE.Color("#6b7178");
const GRATING = new THREE.Color("#dde3e8");

const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export interface RoofViewStats {
  chunks: number;
  triangles: number;
}

export class RoofStairsView {
  readonly group = new THREE.Group();
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  readonly stats: RoofViewStats = { chunks: 0, triangles: 0 };
  private readonly chunks: { mesh: THREE.Mesh; cx: number; cz: number; tris: number }[] = [];
  private readonly steel: Proto;
  private readonly dark: Proto;
  private readonly grating: Proto;

  constructor(
    list: readonly RoofAccess[],
    half: number,
    private readonly range = LOW_END ? RANGE_LOW : RANGE,
    private readonly roofs?: ReadonlyMap<string, Pick<RoofInfo, "bend">>,
  ) {
    this.group.name = "roof-stairs";
    const cube = new THREE.BoxGeometry(1, 1, 1);
    this.steel = new Proto([{ geo: cube, color: STEEL }]);
    this.dark = new Proto([{ geo: cube, color: DARK }]);
    this.grating = new Proto([{ geo: cube, color: GRATING }]);
    cube.dispose();
    const chunks = new Chunked(CHUNK, half);
    for (const a of list) {
      const [x, z] = toWorld(a, 0, 0);
      const mb = chunks.at(x, z);
      if (a.kind === "stairs") this.stairs(mb, a);
      else this.ladder(mb, a);
    }
    for (const [k, b] of chunks.map) {
      const [cx, cz] = chunks.centre(k);
      // geometry() empties the builder, so count first
      const tris = b.idx.length / 3;
      const mesh = drawInCells(new THREE.Mesh(b.geometry(), this.material));
      mesh.name = "roof-stairs";
      this.group.add(mesh);
      this.chunks.push({ mesh, cx, cz, tris });
      this.stats.triangles += tris;
    }
    this.stats.chunks = this.chunks.length;
  }

  update(camera: { position: { x: number; z: number } }): void {
    const p = camera.position;
    const r = this.range + CHUNK / 2;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      c.mesh.visible = Math.abs(c.cx - p.x) < r && Math.abs(c.cz - p.z) < r;
    }
  }

  get visibleTriangles(): number {
    let n = 0;
    for (const c of this.chunks) if (c.mesh.visible) n += c.tris;
    return n;
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }

  private stairs(mb: MeshBuilder, a: StairPlan): void {
    const W = a.lane,
      D = a.land,
      L = a.run,
      g = a.gap,
      TL = towerLength(a);
    const H = (k: number) => a.foot + k * a.rise;
    const R = STAIR.rail;
    const railing = (sA: number, dA: number, yA: number, sB: number, dB: number, yB: number) => {
      this.bar(mb, this.dark, a, sA, dA, yA + R, sB, dB, yB + R, 0.045, 0.045);
      this.bar(mb, this.steel, a, sA, dA, yA + R / 2, sB, dB, yB + R / 2, 0.03, 0.03);
    };
    const post = (s: number, d: number, y: number) => this.bar(mb, this.steel, a, s, d, y - 0.1, s, d, y + R, 0.045, 0.045);
    for (let k = 0; k < a.flights; k++) {
      const up = k % 2 === 0;
      const d0 = up ? g + W : g,
        d1 = d0 + W,
        dc = (d0 + d1) / 2;
      const yD = up ? H(k) : H(k + 1),
        yE = up ? H(k + 1) : H(k);
      for (const d of [d0 + 0.03, d1 - 0.03]) {
        this.bar(mb, this.steel, a, D, d, yD - 0.12, D + L, d, yE - 0.12, 0.05, 0.22);
        railing(D, d, yD, D + L, d, yE);
        post(D, d, yD);
        post(D + L, d, yE);
      }
      const n = stepsIn(a.rise);
      for (let i = 1; i < n; i++) {
        const s = D + (L * i) / n,
          y = yD + ((yE - yD) * i) / n;
        this.bar(mb, this.grating, a, s - L / n / 2 - 0.015, dc, y - 0.02, s + L / n / 2 + 0.015, dc, y - 0.02, W - 0.08, 0.04);
      }
      const y = H(k + 1);
      const top = k === a.flights - 1;
      const sa = up ? D + L : 0,
        sb = sa + D,
        end = up ? TL : 0;
      this.bar(mb, this.grating, a, sa, g + W, y - 0.03, sb, g + W, y - 0.03, 2 * W, 0.06);
      this.bar(mb, this.steel, a, sa, g + 2 * W, y - 0.12, sb, g + 2 * W, y - 0.12, 0.06, 0.16);
      this.bar(mb, this.steel, a, end, g, y - 0.12, end, g + 2 * W, y - 0.12, 0.06, 0.16);
      railing(end, g + 0.02, y, end, g + 2 * W - 0.02, y);
      railing(sa, g + 2 * W - 0.02, y, sb, g + 2 * W - 0.02, y);
      post(end, g + W, y);
      if (!top) {
        railing(sa, g + 0.02, y, sb, g + 0.02, y);
        continue;
      }
      const edge = up ? D + L : D;
      railing(edge, up ? g : g + W, y, edge, up ? g + W : g + 2 * W, y);
      this.bar(mb, this.grating, a, (sa + sb) / 2, -0.6, y - 0.03, (sa + sb) / 2, g, y - 0.03, D, 0.06);
      for (const s of [sa + 0.02, sb - 0.02]) {
        railing(s, 0, y, s, g, y);
        post(s, 0, y);
      }
    }
    const yTop = a.top + R;
    for (const [s, d] of [
      [0, g],
      [0, g + 2 * W],
      [TL, g],
      [TL, g + 2 * W],
      [D, g + 2 * W],
      [D + L, g + 2 * W],
    ])
      this.bar(mb, this.steel, a, s, d, a.foot - 0.3, s, d, yTop, 0.1, 0.1);
  }

  private onDrawnRoof(l: LadderPlan, d: number, y: number): number {
    const [x, z] = toWorld(l, 0, d);
    const p = [x, y, z];
    this.roofs?.get(l.building)?.bend?.(p, 0);
    return p[1];
  }

  private ladder(mb: MeshBuilder, plan: LadderPlan): void {
    const l = { ...plan, step: this.onDrawnRoof(plan, plan.eave, plan.step), ridgeY: this.onDrawnRoof(plan, -plan.ridge, plan.ridgeY) };
    const h = LADDER.half;
    const yTop = l.step + LADDER.above;
    for (const s of [-h, h]) {
      this.bar(mb, this.steel, l, s, l.off, l.foot - 0.1, s, l.off, yTop, 0.05, 0.05);
      for (const y of [l.foot + 0.8, (l.foot + l.step) / 2, l.step - 0.75]) this.bar(mb, this.dark, l, s, 0, y, s, l.off, y, 0.04, 0.04);
    }
    for (let y = l.foot + RUNG; y < yTop - 0.05; y += RUNG) this.bar(mb, this.steel, l, -h, l.off, y, h, l.off, y, 0.03, 0.03);
    if (l.ridge <= 0) {
      const inner = l.eave > 0 ? Math.max(-0.6, l.eave - LANDING_ON_SNOW_M) : -0.6;
      this.bar(mb, this.grating, l, 0, l.off + 0.1, l.step - 0.03, 0, inner, l.step - 0.03, 2 * h + 0.1, 0.04);
      return;
    }
    l.step += OVER_EAVE_SNOW_M;
    const slope = (l.ridgeY - l.step) / (l.ridge + l.eave);
    const dEnd = -l.ridge + 0.3,
      yEnd = l.ridgeY - 0.3 * slope;
    for (const s of [-h, h]) {
      this.bar(mb, this.steel, l, s, l.off, l.step + 0.04, s, l.eave, l.step + 0.04, 0.05, 0.04);
      this.bar(mb, this.steel, l, s, l.eave, l.step + 0.04, s, dEnd, yEnd + 0.04, 0.05, 0.04);
    }
    const len = l.eave - dEnd;
    for (let t = ROOF_RUNG; t < len - 0.05; t += ROOF_RUNG) {
      const d = l.eave - t;
      const y = l.step + t * slope + 0.06;
      this.bar(mb, this.dark, l, -h, d, y, h, d, y, 0.03, 0.03);
    }
  }

  private bar(
    mb: MeshBuilder,
    proto: Proto,
    f: StairPlan | LadderPlan,
    sA: number,
    dA: number,
    yA: number,
    sB: number,
    dB: number,
    yB: number,
    w: number,
    t: number,
  ): void {
    const [ax, az] = toWorld(f, sA, dA),
      [bx, bz] = toWorld(f, sB, dB);
    _z.set(bx - ax, yB - yA, bz - az);
    const len = _z.length();
    if (len < 1e-4) return;
    _z.divideScalar(len);
    if (Math.abs(_z.y) > 0.999) _x.set(f.ux, 0, f.uz);
    else _x.crossVectors(UP, _z).normalize();
    _y.crossVectors(_z, _x);
    _m.makeBasis(_x.multiplyScalar(w), _y.multiplyScalar(t), _z.multiplyScalar(len));
    _m.setPosition((ax + bx) / 2, (yA + yB) / 2, (az + bz) / 2);
    mb.add(proto, _m);
  }
}
