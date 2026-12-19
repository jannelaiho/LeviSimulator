import * as THREE from "three";

const MARGIN = 0.3;
const REBUILD_TURN = 0.14;
const REBUILD_FOV = 0.03;
const REBUILD_TILT = 0.04;
const STEEP = 0.7;
const PITCH_EXTRA = 0.8;
const NEAR_EXTRA = 80;
const MOVE = 40;

type Indices = Uint16Array | Uint32Array;

export interface TileCullOptions {
  tileQuads: number;
  follow?: boolean;
  nearExtra?: number;
}

export class TileCull {
  private readonly both: Indices;
  private readonly n: number;
  private readonly start: Uint32Array;
  private readonly cx: Float32Array;
  private readonly cz: Float32Array;
  private readonly r: Float32Array;
  private readonly tiles: number;
  private readonly attr: THREE.BufferAttribute;
  private readonly tmp = new THREE.Vector3();
  private readonly follow: boolean;
  private readonly nearExtra: number;
  private heading = NaN;
  private halfH = 0;
  private tilt = 0;
  private x = 0;
  private z = 0;
  private everything = true;
  shown = 0;

  constructor(
    private readonly geo: THREE.BufferGeometry,
    verticesPerRow: number,
    opts: TileCullOptions,
  ) {
    const index = geo.index!;
    const src = index.array as Indices;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const w1 = verticesPerRow;
    const T = opts.tileQuads;
    const per = Math.floor((w1 - 1) / T);
    this.tiles = per * per;
    this.follow = !!opts.follow;
    this.nearExtra = opts.nearExtra ?? NEAR_EXTRA;

    const tileOf = (a: number, b: number, c: number): number => {
      const row = Math.min(Math.floor(a / w1), Math.floor(b / w1), Math.floor(c / w1));
      const col = Math.min(a % w1, b % w1, c % w1);
      return Math.min(per - 1, Math.floor(row / T)) * per + Math.min(per - 1, Math.floor(col / T));
    };
    const counts = new Uint32Array(this.tiles + 1);
    for (let i = 0; i < src.length; i += 3) counts[tileOf(src[i], src[i + 1], src[i + 2]) + 1] += 3;
    for (let t = 0; t < this.tiles; t++) counts[t + 1] += counts[t];
    this.start = counts;
    this.n = src.length;
    this.both = new (src.constructor as new (l: number) => Indices)(this.n * 2);
    const all = this.n;
    const fill = counts.slice(0, this.tiles);
    for (let i = 0; i < src.length; i += 3) {
      const t = tileOf(src[i], src[i + 1], src[i + 2]);
      this.both[all + fill[t]++] = src[i];
      this.both[all + fill[t]++] = src[i + 1];
      this.both[all + fill[t]++] = src[i + 2];
    }

    this.cx = new Float32Array(this.tiles);
    this.cz = new Float32Array(this.tiles);
    this.r = new Float32Array(this.tiles);
    for (let tr = 0; tr < per; tr++)
      for (let tc = 0; tc < per; tc++) {
        const v0 = tr * T * w1 + tc * T;
        const v1 = (tr + 1) * T * w1 + (tc + 1) * T;
        const x0 = pos.getX(v0),
          z0 = pos.getZ(v0),
          x1 = pos.getX(v1),
          z1 = pos.getZ(v1);
        const t = tr * per + tc;
        this.cx[t] = (x0 + x1) / 2;
        this.cz[t] = (z0 + z1) / 2;
        this.r[t] = Math.hypot(x1 - x0, z1 - z0) / 2;
      }
    this.attr = new THREE.BufferAttribute(this.both.subarray(0, this.n), 1);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setIndex(this.attr);
    this.copyAll();
  }

  private copyAll(): void {
    this.both.copyWithin(0, this.n, this.n * 2);
    this.geo.setDrawRange(0, this.n);
    this.upload(this.n);
    this.shown = this.tiles;
  }

  update(camera: THREE.Camera): void {
    const cam = camera as THREE.PerspectiveCamera;
    const dir = camera.getWorldDirection(this.tmp);
    const px = camera.position.x,
      pz = camera.position.z;
    const steep = Math.abs(dir.y) > STEEP;
    const heading = Math.atan2(dir.x, dir.z);
    const halfH = cam.isPerspectiveCamera ? Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) : Math.PI;
    const wide = halfH + MARGIN >= Math.PI * 0.8 || !cam.isPerspectiveCamera;
    const all = steep || wide;
    if (all) {
      if (!this.everything) this.copyAll();
      this.everything = true;
      this.heading = NaN;
      return;
    }
    const dh = Math.abs(Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading)));
    const moved = Math.hypot(px - this.x, pz - this.z);
    if (!this.everything && dh < REBUILD_TURN && Math.abs(halfH - this.halfH) < REBUILD_FOV && Math.abs(dir.y - this.tilt) < REBUILD_TILT && moved < MOVE)
      return;
    this.everything = false;
    this.heading = heading;
    this.halfH = halfH;
    this.tilt = dir.y;
    this.x = px;
    this.z = pz;
    const ox = this.follow ? px : 0,
      oz = this.follow ? pz : 0;
    const reach = halfH + MARGIN + Math.abs(dir.y) * PITCH_EXTRA;
    let at = 0;
    let shown = 0;
    for (let t = 0; t < this.tiles; t++) {
      const dx = ox + this.cx[t] - px,
        dz = oz + this.cz[t] - pz;
      const d = Math.hypot(dx, dz);
      const r = this.r[t];
      let keep = d - r < this.nearExtra;
      if (!keep) {
        const bearing = Math.atan2(dx, dz) - heading;
        const da = Math.abs(Math.atan2(Math.sin(bearing), Math.cos(bearing)));
        keep = da - Math.asin(Math.min(1, r / d)) <= reach;
      }
      if (!keep) continue;
      const a = this.start[t],
        b = this.start[t + 1];
      this.both.copyWithin(at, this.n + a, this.n + b);
      at += b - a;
      shown++;
    }
    this.shown = shown;
    this.geo.setDrawRange(0, at);
    this.upload(at);
  }

  private upload(count: number): void {
    this.attr.clearUpdateRanges();
    this.attr.addUpdateRange(0, count);
    this.attr.needsUpdate = true;
  }
}
