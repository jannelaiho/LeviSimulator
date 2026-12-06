/**
 * (snowball) Snow forts for the Lumisota arena: two low walls of packed-snow blocks facing each other, a flag
 * behind each and a snow pile for ammo. Drawn through the happenings' instanced prop batches (src/events/props.ts
 * InstBatch); the bottom row is solid for walkers (src/world/thinSolids.ts setThinSolids, merged per wall run).
 * Snowballs knock chunks off: a block that's hit hard enough breaks, the blocks above it lose their support and
 * tumble off too. Everything is rebuilt between rounds.
 */
import * as THREE from "three";
import { InstBatch, protoGeo } from "../events/props";
import { box, C, sphere, cyl, deform } from "../world/mesh";
import { setThinSolids } from "../world/thinSolids";
import type { World } from "../types";

/** block size: along the wall, height, thickness (m) */
export const BW = 0.72,
  BH = 0.36,
  BD = 0.55;
/** fort centre distance from the arena centre along its axis (m) */
export const FORT_D = 12;
/** main wall: in front of the fort centre (towards the enemy) */
const WALL_U = 1.6;
const ROWS = 3;
const COLS = 8;

export interface Block {
  fort: number;
  /** fort-local: u along the axis (towards the enemy), w across, row */
  u: number;
  w: number;
  row: number;
  /** rotated 90° (side wings) */
  side: boolean;
  /** world centre */
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  /** falling / fallen chunk: seconds since it broke (-1 = standing) */
  fall: number;
  vx: number;
  vy: number;
  vz: number;
  /** where it came to rest */
  rx: number;
  ry: number;
  rz: number;
  spin: number;
  /** column id (blocks stacked on one another) */
  col: number;
}

export interface FortSite {
  /** arena centre */
  x: number;
  z: number;
  /** axis from team 0's fort towards team 1's (unit) */
  ax: number;
  az: number;
}

const _v = new THREE.Vector3();

/** (lumifix) seconds the forts take to slump into the snow after a match */
const SINK_S = 3;

export class Forts {
  readonly blocks: Block[] = [];
  private site: FortSite | null = null;
  private batch: InstBatch;
  private chunks: InstBatch;
  private extras: THREE.Group = new THREE.Group();
  private flags: THREE.Group[] = [];
  private solidsKey = "";
  /** (lumifix) match over: seconds the forts have been sinking into the snow (-1 = standing) */
  private sinkT = -1;
  /** test counters */
  readonly stats = { hits: 0, broke: 0 };

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    const snow = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color("#2a3550") });
    const blockGeo = protoGeo([
      {
        geo: deform(box(BW, BH, BD), (v) => v.set(v.x * (1 + Math.sin(v.y * 9 + v.z * 5) * 0.03), v.y, v.z * (1 + Math.cos(v.x * 7) * 0.04))),
        color: C("#eef3fa"),
      },
    ]);
    const chunkGeo = protoGeo([{ geo: deform(sphere(0.2, 6, 4), (v) => v.set(v.x * 1.3, v.y * 0.8, v.z)), color: C("#e8eef7") }]);
    this.batch = new InstBatch(blockGeo, snow, 160, "snowfort-blocks");
    this.chunks = new InstBatch(chunkGeo, snow, 200, "snowfort-chunks");
    this.extras.name = "snowfort-extras";
    this.extras.visible = false;
    scene.add(this.batch.mesh, this.chunks.mesh, this.extras);
    // flags + ammo piles (one set, moved to the active arena)
    for (const col of ["#d8262e", "#2459d6"]) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 2.4, 6), new THREE.MeshLambertMaterial({ color: "#6b4a2e" }));
      pole.position.y = 1.2;
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.45, 0.02),
        new THREE.MeshLambertMaterial({ color: col, emissive: new THREE.Color(col).multiplyScalar(0.25) }),
      );
      cloth.position.set(0.37, 2.1, 0);
      cloth.name = "cloth";
      g.add(pole, cloth);
      this.flags.push(g);
      const pile = new THREE.Mesh(
        protoGeo([{ geo: deform(sphere(0.9, 10, 6, 0, 0, 0).scale(1, 0.45, 1), (v) => v.set(v.x, Math.max(0, v.y), v.z)), color: C("#f1f5fb") }]),
        snow,
      );
      pile.name = "pile";
      this.extras.add(g, pile);
    }
    void cyl;
  }

  /** fort-local (u, w) of team t -> world (x, z) */
  local(t: number, u: number, w: number, out: number[] = [0, 0]): number[] {
    const s = this.site!;
    const dir = t === 0 ? 1 : -1; // u points towards the enemy
    const cx = s.x - s.ax * FORT_D * dir,
      cz = s.z - s.az * FORT_D * dir;
    const ux = s.ax * dir,
      uz = s.az * dir; // towards the enemy
    const wx = -uz,
      wz = ux;
    out[0] = cx + ux * u + wx * w;
    out[1] = cz + uz * u + wz * w;
    return out;
  }

  /** where team t's flag stands / ammo pile is */
  flagAt(t: number, out: number[] = [0, 0]): number[] {
    return this.local(t, -1.8, 0, out);
  }
  pileAt(t: number, out: number[] = [0, 0]): number[] {
    return this.local(t, -0.6, 2.4, out);
  }

  get active(): FortSite | null {
    return this.site;
  }

  /** build (or rebuild) both forts at an arena */
  build(site: FortSite): void {
    this.site = site;
    this.sinkT = -1; // (lumifix)
    this.extras.position.y = 0;
    this.blocks.length = 0;
    const p = [0, 0];
    let col = 0;
    for (let t = 0; t < 2; t++) {
      const dir = t === 0 ? 1 : -1;
      const yaw = Math.atan2(-(site.ax * dir), -(site.az * dir)); // block x axis across the wall
      // main wall
      for (let c = 0; c < COLS; c++, col++) {
        const w = (c - (COLS - 1) / 2) * BW;
        for (let r = 0; r < ROWS; r++) {
          // a crenel in the top row every other block
          if (r === ROWS - 1 && c % 2 === 1) continue;
          this.local(t, WALL_U, w + (r % 2 ? 0.08 : 0), p);
          this.blocks.push(this.mk(t, WALL_U, w, r, false, p[0], p[1], yaw, col));
        }
      }
      // side wings (two blocks long, two high)
      for (const sgn of [-1, 1])
        for (let c = 0; c < 2; c++, col++) {
          const u = WALL_U - BD / 2 - BW / 2 - c * BW;
          const w = sgn * ((COLS / 2) * BW + BD / 2 - 0.05);
          for (let r = 0; r < 2; r++) {
            this.local(t, u, w, p);
            this.blocks.push(this.mk(t, u, w, r, true, p[0], p[1], yaw + Math.PI / 2, col));
          }
        }
      const fl = this.flagAt(t, p);
      const g = this.flags[t];
      g.position.set(fl[0], this.world.heightAt(fl[0], fl[1]), fl[1]);
      g.rotation.y = yaw;
      g.visible = true;
      const pile = this.extras.children.filter((c) => c.name === "pile")[t];
      const pp = this.pileAt(t, p);
      pile.position.set(pp[0], this.world.heightAt(pp[0], pp[1]) - 0.05, pp[1]);
    }
    this.extras.visible = true;
    this.solidsKey = "";
  }

  private mk(fort: number, u: number, w: number, row: number, side: boolean, x: number, z: number, yaw: number, col: number): Block {
    const g = this.world.heightAt(x, z);
    return { fort, u, w, row, side, x, y: g + BH / 2 + row * BH - 0.04, z, yaw, hp: 1, fall: -1, vx: 0, vy: 0, vz: 0, rx: x, ry: g, rz: z, spin: 0, col };
  }

  /** (lumifix) match over: the forts, flags and piles slump into the snow over SINK_S, then clear() */
  sinkAway(): void {
    if (!this.site || this.sinkT >= 0) return;
    this.sinkT = 0;
    setThinSolids("snowfort", []);
  }

  /** take the forts down (match over) */
  clear(): void {
    this.site = null;
    this.sinkT = -1; // (lumifix)
    this.extras.position.y = 0;
    this.blocks.length = 0;
    this.extras.visible = false;
    setThinSolids("snowfort", []);
    this.solidsKey = "";
    this.batch.begin();
    this.batch.end();
    this.chunks.begin();
    this.chunks.end();
  }

  /** a flag carried off (hidden at its base) */
  showFlag(t: number, on: boolean): void {
    if (this.flags[t]) this.flags[t].visible = on && !!this.site;
  }

  /** inside either fort's footprint (the arena's World.collide solids are ours there) */
  inFort(x: number, z: number): boolean {
    const s = this.site;
    if (!s) return false;
    const dx = x - s.x,
      dz = z - s.z;
    const u = dx * s.ax + dz * s.az,
      w = -dx * s.az + dz * s.ax;
    const fu = Math.abs(Math.abs(u) - (FORT_D - WALL_U));
    return fu < 2 && Math.abs(w) < (COLS / 2) * BW + 1;
  }

  /** a ball at (x, y, z) radius r against standing blocks: block index or -1, n = outward normal */
  hit(x: number, y: number, z: number, r: number, n: THREE.Vector3): number {
    const s = this.site;
    if (this.sinkT >= 0) return -1; // (lumifix) sinking: no longer a wall
    if (!s || Math.abs(x - s.x) > FORT_D + 6 || Math.abs(z - s.z) > FORT_D + 6) return -1;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      if (b.fall >= 0 || Math.abs(b.x - x) > 1 || Math.abs(b.z - z) > 1 || Math.abs(b.y - y) > BH / 2 + r) continue;
      const c = Math.cos(b.yaw),
        sn = Math.sin(b.yaw);
      const dx = x - b.x,
        dz = z - b.z;
      const lx = dx * c - dz * sn,
        lz = dx * sn + dz * c; // block frame (x along the wall)
      const hx = BW / 2 + r,
        hz = BD / 2 + r,
        hy = BH / 2 + r;
      const ly = y - b.y;
      if (Math.abs(lx) > hx || Math.abs(lz) > hz || Math.abs(ly) > hy) continue;
      // the face it came through: least penetration
      const px = hx - Math.abs(lx),
        pz = hz - Math.abs(lz),
        py = hy - Math.abs(ly);
      if (py < px && py < pz) n.set(0, Math.sign(ly) || 1, 0);
      else if (pz < px) {
        const sz = Math.sign(lz) || 1;
        n.set(sn * sz, 0, c * sz);
      } else {
        const sx = Math.sign(lx) || 1;
        n.set(c * sx, 0, -sn * sx);
      }
      return i;
    }
    return -1;
  }

  /** a snowball hit block i (dmg 1, a big one 2): it may break, the blocks on top tumble off */
  damage(i: number, dmg: number, fx: number, fz: number): boolean {
    const b = this.blocks[i];
    if (!b || b.fall >= 0) return false;
    this.stats.hits++;
    b.hp -= dmg;
    if (b.hp > 0) return false;
    this.breakBlock(b, fx, fz, 1);
    // unsupported blocks above fall too
    for (const o of this.blocks) if (o !== b && o.col === b.col && o.fall < 0 && o.row > b.row) this.breakBlock(o, fx, fz, 0.6);
    return true;
  }

  private breakBlock(b: Block, fx: number, fz: number, k: number): void {
    this.stats.broke++;
    b.fall = 0;
    b.hp = 0;
    b.vx = fx * 1.2 * k + (Math.random() - 0.5) * 0.6;
    b.vz = fz * 1.2 * k + (Math.random() - 0.5) * 0.6;
    b.vy = 0.8 + Math.random() * 0.6;
    b.rx = b.x;
    b.ry = b.y;
    b.rz = b.z;
    b.spin = (Math.random() - 0.5) * 6;
    this.solidsKey = "";
  }

  /** rebuild every block (between rounds) */
  rebuild(): void {
    if (this.site) this.build(this.site);
  }

  /** per frame: falling chunks, the instanced draw (only near), solids */
  update(dt: number, camX: number, camZ: number): void {
    // (lumifix) sinking away after the match: everything drops ~1.6 m into the snow, then the forts are gone
    let drop = 0;
    if (this.sinkT >= 0) {
      this.sinkT += dt;
      if (this.sinkT >= SINK_S) this.clear();
      else {
        const k = this.sinkT / SINK_S;
        drop = k * k * 1.7;
        this.extras.position.y = -drop;
      }
    }
    const s = this.site;
    const near = !!s && Math.hypot(camX - s.x, camZ - s.z) < 260;
    this.batch.begin();
    this.chunks.begin();
    if (s && near) {
      for (const b of this.blocks) {
        if (b.fall < 0) {
          this.batch.add(b.x, b.y - drop, b.z, b.yaw); // (lumifix) drop
          continue;
        }
        b.fall += dt;
        const g = this.world.heightAt(b.rx, b.rz);
        if (b.ry > g + 0.12) {
          b.vy -= 9.81 * dt;
          b.rx += b.vx * dt;
          b.rz += b.vz * dt;
          b.ry += b.vy * dt;
          if (b.ry < g + 0.12) b.ry = g + 0.12;
        }
        // a broken block = a few chunks of snow
        const sc = Math.max(0.55, 1 - b.fall * 0.02);
        for (let k = 0; k < 3; k++) {
          const a = b.spin + k * 2.1;
          this.chunks.add(
            b.rx + Math.cos(a) * 0.22,
            b.ry - 0.1 + (k === 2 ? 0.08 : 0) - drop,
            b.rz + Math.sin(a) * 0.22,
            a + b.fall * b.spin * (b.ry > g + 0.13 ? 1 : 0),
            sc * (0.8 + k * 0.15),
          );
        }
      }
    }
    this.batch.end();
    this.chunks.end();
    if (this.extras.visible !== (!!s && near)) this.extras.visible = !!s && near;
    // walkers: the bottom row, merged into runs along each wall
    if (this.sinkT >= 0) return; // (lumifix) no walls while sinking (cleared in sinkAway)
    const key = s && near ? this.blocks.map((b) => (b.fall < 0 && b.row === 0 ? 1 : 0)).join("") : "";
    if (key !== this.solidsKey) {
      this.solidsKey = key;
      const out: number[] = [];
      if (s && near) {
        let run: Block[] = [];
        const flush = () => {
          if (!run.length) return;
          const a = run[0],
            z = run[run.length - 1];
          const cx = (a.x + z.x) / 2,
            cz = (a.z + z.z) / 2;
          out.push(cx, cz, (run.length * BW) / 2, BD / 2, a.yaw);
          run = [];
        };
        let prev: Block | null = null;
        for (const b of this.blocks) {
          if (b.row !== 0) continue;
          const ok = b.fall < 0;
          const same =
            prev && prev.fort === b.fort && prev.side === b.side && prev.yaw === b.yaw && Math.abs(Math.hypot(prev.x - b.x, prev.z - b.z) - BW) < 0.05;
          if (!ok || !same) flush();
          if (ok) run.push(b);
          prev = b;
        }
        flush();
      }
      setThinSolids("snowfort", out);
    }
    void _v;
  }

  /** standing blocks (tests) */
  get standing(): number {
    let n = 0;
    for (const b of this.blocks) if (b.fall < 0) n++;
    return n;
  }
}
