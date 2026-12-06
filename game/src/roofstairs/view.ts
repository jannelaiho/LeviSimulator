/**
 * The roof stairs and ladders as drawn: galvanised steel and snowy gratings, merged into one mesh per 250 m chunk
 * (one draw call each, one material), hidden beyond a distance. Built once at load; nothing here runs per frame
 * except the chunk visibility check. It draws only; what is solid is src/roofstairs/solids.ts.
 */
import * as THREE from "three";
import { LOW_END } from "../ui/device";
import { Chunked, type MeshBuilder, Proto } from "../world/mesh";
import { LADDER, type LadderPlan, type RoofAccess, STAIR, type StairPlan, toWorld, towerLength } from "./plan";

const CHUNK = 250;
/** chunks further than this from the camera are hidden (m); shorter on the low graphics tier */
export const RANGE = 650;
export const RANGE_LOW = 280;
/** rung spacing on a wall ladder and on a roof ladder (m) */
const RUNG = 0.3;
const ROOF_RUNG = 0.4;
/** step rise the treads are drawn at (m): the walking surface is a ramp through their nosings */
const STEP_RISE = 0.18;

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
      const mesh = new THREE.Mesh(b.geometry(), this.material);
      mesh.name = "roof-stairs";
      this.group.add(mesh);
      this.chunks.push({ mesh, cx, cz, tris: b.idx.length / 3 });
      this.stats.triangles += b.idx.length / 3;
    }
    this.stats.chunks = this.chunks.length;
  }

  /** Hide the chunks far from the camera. Allocates nothing. */
  update(camera: { position: { x: number; z: number } }): void {
    const p = camera.position;
    const r = this.range + CHUNK / 2;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      c.mesh.visible = Math.abs(c.cx - p.x) < r && Math.abs(c.cz - p.z) < r;
    }
  }

  /** triangles in the chunks update() left showing */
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

  // ---------------------------------------------------------------- drawing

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
      // stringers, treads (the risers are open), handrails and posts
      for (const d of [d0 + 0.03, d1 - 0.03]) {
        this.bar(mb, this.steel, a, D, d, yD - 0.12, D + L, d, yE - 0.12, 0.05, 0.22);
        railing(D, d, yD, D + L, d, yE);
        post(D, d, yD);
        post(D + L, d, yE);
      }
      const n = Math.max(2, Math.round(a.rise / STEP_RISE));
      for (let i = 1; i < n; i++) {
        const s = D + (L * i) / n,
          y = yD + ((yE - yD) * i) / n;
        this.bar(mb, this.grating, a, s - L / n / 2 - 0.015, dc, y - 0.02, s + L / n / 2 + 0.015, dc, y - 0.02, W - 0.08, 0.04);
      }
      // the landing it arrives at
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
      // the top: a rail across the other lane, the bridge over the eaves onto the roof
      const edge = up ? D + L : D;
      railing(edge, up ? g : g + W, y, edge, up ? g + W : g + 2 * W, y);
      this.bar(mb, this.grating, a, (sa + sb) / 2, -0.6, y - 0.03, (sa + sb) / 2, g, y - 0.03, D, 0.06);
      for (const s of [sa + 0.02, sb - 0.02]) {
        railing(s, 0, y, s, g, y);
        post(s, 0, y);
      }
    }
    // columns at the corners and at the ends of the flights, ground to the top handrail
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

  private ladder(mb: MeshBuilder, l: LadderPlan): void {
    const h = LADDER.half;
    const yTop = l.step + LADDER.above;
    // wall ladder: rails, rungs, brackets back to the wall
    for (const s of [-h, h]) {
      this.bar(mb, this.steel, l, s, l.off, l.foot - 0.1, s, l.off, yTop, 0.05, 0.05);
      for (const y of [l.foot + 0.8, (l.foot + l.step) / 2, l.step - 0.4]) this.bar(mb, this.dark, l, s, 0, y, s, l.off, y, 0.04, 0.04);
    }
    for (let y = l.foot + RUNG; y < yTop - 0.05; y += RUNG) this.bar(mb, this.steel, l, -h, l.off, y, h, l.off, y, 0.03, 0.03);
    if (l.ridge <= 0) {
      // a plain ladder: a grating over the eave onto the roof
      this.bar(mb, this.grating, l, 0, l.off + 0.1, l.step - 0.03, 0, -0.6, l.step - 0.03, 2 * h + 0.1, 0.04);
      return;
    }
    // roof ladder: from the eave's edge up the slope (on the snow) to just short of the ridge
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

  /**
   * A box from (sA, dA, yA) to (sB, dB, yB) in a placement's frame, w wide (level, across it) and t thick. Its
   * length runs along the line, so slanted stringers and handrails are one box each.
   */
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
    // across: level and square to the bar (a vertical bar takes the wall's direction)
    if (Math.abs(_z.y) > 0.999) _x.set(f.ux, 0, f.uz);
    else _x.crossVectors(UP, _z).normalize();
    _y.crossVectors(_z, _x);
    _m.makeBasis(_x.multiplyScalar(w), _y.multiplyScalar(t), _z.multiplyScalar(len));
    _m.setPosition((ax + bx) / 2, (yA + yB) / 2, (az + bz) / 2);
    mb.add(proto, _m);
  }
}
