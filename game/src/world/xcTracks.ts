// (xc) Cross-country tracks (latu) as ground ribbons + trailside furniture, from the shared network in
// src/sim/xcTrack.ts (the same layout steers the skier, so the grooves you see are the ones that hold you).
//
//  - groomed corridor: packed, slightly bluer snow; corduroy on the skate lane; two crisp classic grooves.
//    Heights come from the height texture in the vertex shader (as roads.ts), so the ribbon never sinks.
//    Night light from the baked glow map (lamp pools are added to it here, before world/index.ts builds it).
//  - blue / orange marker stakes (instanced), distance plates every 500 m (one atlas, one merged mesh)
//  - lit sections (valaistu latu): lamp posts with warm heads, halos and a few real lights
//  - trail map boards, start / finish banner, turnaround sign, a kota (Lappish hut) with a fire
import { addThinPole, thinPoles } from "./thinSolids"; // (solid) (solid2) addThinPole
import { addSeat } from "./seats"; // (sit)
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import { HEIGHT_GLSL, type Heightfield, type TerrainUniforms } from "./terrain";
import { type GlowMap, type LightSource, haloPoints } from "./lights";
import { MeshBuilder, Proto } from "./mesh";
import { GAUGE, GROOVE_HW, xcNet, xcObstacles, type XcNet } from "../sim/xcTrack";
import { BUDGET } from "../render/budget";

const CHUNK = 500;
export const LIFT = 0.1; // (roadfeet) exported: World.heightAt adds it on the trail (roadDeck.ts)
const MARK_STEP = 50;
const PLATE_STEP = 500;
const LAMP_STEP = 38;

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  a: number[] = []; // u (m), v (m), hw, uc
  b: number[] = []; // lit, lamp light
  idx: number[] = [];
}

const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();

export class XcTracks {
  readonly group = new THREE.Group();
  readonly counts = { trails: 0, km: 0, triangles: 0, stakes: 0, plates: 0, lamps: 0, lights: 0, boards: 0, drawCalls: 0 };
  private chunks: { mesh: THREE.Mesh; cx: number; cz: number }[] = [];
  private range = BUDGET.on ? 320 : 700;
  private headMat = new THREE.MeshBasicMaterial({ color: "#3a3a36", toneMapped: false });
  private halo: THREE.Points | null = null;
  private fire: THREE.Mesh | null = null;
  private fireMat = new THREE.MeshBasicMaterial({
    color: "#ffb04a",
    toneMapped: false,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private props: THREE.Object3D[] = [];
  private night = 0;
  private t = 0;
  readonly net: XcNet;
  /** (solid2) World.collide solids for world/index.ts to register: flat [x, z, hw, hd, yaw, …], hd = 0 = circle of radius hw (kota, fire pit, log benches, map boards) */
  readonly solids: number[] = [];

  constructor(
    private hf: Heightfield,
    f: WorldFeatures,
    glow: GlowMap,
    lights: LightSource[],
    tu: TerrainUniforms,
    heightTex: THREE.Texture,
    detailTex: THREE.Texture,
  ) {
    this.group.name = "xc-tracks";
    const net = (this.net = xcNet(f));
    const obs = xcObstacles(f); // (xc) keep stakes / lamps / plates off the roads at crossings
    const offRoad = (x: number, z: number) => obs.roadSurfaceD(x, z) > 0.8;
    const half = hf.half;

    // ---- lamps first (their light is baked into the ribbon vertices too)
    const lamps: { x: number; y: number; z: number; yaw: number }[] = [];
    const P = { x: 0, z: 0, tx: 0, tz: 0 };
    net.trails.forEach((t, ti) => {
      if (!t.lit || t.len < 25) return;
      for (let s = 8; s < t.len - 4; s += LAMP_STEP) {
        net.pointAt(ti, s, P);
        const o = -(t.hw + 1.3); // left side
        const x = P.x - P.tz * o,
          z = P.z + P.tx * o;
        if (!offRoad(x, z)) continue;
        lamps.push({ x, y: hf.heightAt(x, z), z, yaw: Math.atan2(P.x - x, P.z - z) });
      }
    });

    // ---- ribbons
    const bufs = new Map<number, Buf>();
    const dim = Math.ceil((half * 2) / CHUNK);
    const lampGrid = new Map<number, { x: number; z: number }[]>();
    for (const l of lamps) {
      const k = Math.floor((l.x + half) / 40) * 1000 + Math.floor((l.z + half) / 40);
      let a = lampGrid.get(k);
      if (!a) lampGrid.set(k, (a = []));
      a.push(l);
    }
    const lampLight = (x: number, z: number): number => {
      const gx = Math.floor((x + half) / 40),
        gz = Math.floor((z + half) / 40);
      let best = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const a = lampGrid.get((gx + i) * 1000 + gz + j);
          if (a) for (const l of a) best = Math.max(best, 1 - Math.min(1, Math.hypot(l.x - x, l.z - z) / 22));
        }
      return best * best;
    };
    for (const t of net.trails) {
      const n = t.xs.length;
      if (n < 2) continue;
      this.counts.trails++;
      this.counts.km += t.len / 1000;
      const mid = n >> 1;
      const key =
        Math.min(dim - 1, Math.max(0, Math.floor((t.zs[mid] + half) / CHUNK))) * dim + Math.min(dim - 1, Math.max(0, Math.floor((t.xs[mid] + half) / CHUNK)));
      let b = bufs.get(key);
      if (!b) bufs.set(key, (b = new Buf()));
      const across = t.wide ? [-1, -0.62, -0.3, 0, 0.3, 0.62, 1] : [-1, -0.45, 0, 0.45, 1];
      const cols = across.length;
      // (xc) where the trail crosses a road the groomed ribbon stops at the road edge (ploughed asphalt between)
      const gap = new Uint8Array(n);
      for (let i = 0; i < n; i++) gap[i] = obs.roadSurfaceD(t.xs[i], t.zs[i]) < t.hw * 0.6 ? 1 : 0;
      const gapD = new Float32Array(n).fill(1e9);
      for (let i = 0, last = -1e9; i < n; i++) {
        if (gap[i]) last = t.cum[i];
        gapD[i] = t.cum[i] - last;
      }
      for (let i = n - 1, last = 1e9; i >= 0; i--) {
        if (gap[i]) last = t.cum[i];
        gapD[i] = Math.min(gapD[i], last - t.cum[i]);
      }
      let prev = -1;
      for (let i = 0; i < n; i++) {
        if (gap[i]) {
          prev = -1;
          continue;
        }
        const j0 = Math.max(0, i - 1),
          j1 = Math.min(n - 1, i + 1);
        let tx = t.xs[j1] - t.xs[j0],
          tz = t.zs[j1] - t.zs[j0];
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const rx = -tz,
          rz = tx; // right of the drawing direction (xcTrack u)
        // soft end fade: shrink the corridor over the last metres so ends don't look cut off
        const endD = Math.min(t.cum[i], t.len - t.cum[i], gapD[i] - 2);
        const row = b.pos.length / 3;
        for (const c of across) {
          const u = c * t.hw;
          const x = t.xs[i] + rx * u,
            z = t.zs[i] + rz * u;
          hf.normalAt(x, z, _n);
          b.pos.push(x, hf.heightAt(x, z) + LIFT, z);
          b.nor.push(_n.x, _n.y, _n.z);
          b.a.push(u, t.cum[i], t.hw, t.uc);
          b.b.push(t.lit ? 1 : 0, t.lit ? lampLight(x, z) : 0, Math.min(1, endD / 6), 0);
        }
        if (prev >= 0)
          for (let c = 0; c < cols - 1; c++) {
            const a0 = prev + c,
              a1 = prev + c + 1,
              d0 = row + c,
              d1 = row + c + 1;
            b.idx.push(a0, a1, d0, a1, d1, d0); // counter-clockwise seen from above
          }
        prev = row;
      }
    }
    const mat = this.ribbonMaterial(hf, tu, heightTex, detailTex);
    for (const [k, b] of bufs) {
      if (!b.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute("aX", new THREE.Float32BufferAttribute(b.a, 4));
      g.setAttribute("aL", new THREE.Float32BufferAttribute(b.b, 4));
      const nv = b.pos.length / 3;
      g.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      g.computeBoundingSphere();
      g.boundingSphere!.radius += 1;
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = "xc-latu";
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 2; // after the footpath ribbons (roads.ts, order 1): the kuntorata is also an OSM path
      mesh.userData.noShadow = true;
      this.group.add(mesh);
      this.counts.triangles += b.idx.length / 3;
      this.chunks.push({ mesh, cx: -half + ((k % dim) + 0.5) * CHUNK, cz: -half + (Math.floor(k / dim) + 0.5) * CHUNK });
    }
    this.counts.km = Math.round(this.counts.km * 10) / 10;

    // ---- marker stakes (instanced) + distance plates
    const stakes: { x: number; y: number; z: number; c: number }[] = [];
    const plates: { x: number; y: number; z: number; yaw: number; label: number }[] = [];
    net.trails.forEach((t, ti) => {
      if (t.len < 60) return;
      let k = 0;
      for (let s = 20; s < t.len - 10; s += MARK_STEP, k++) {
        net.pointAt(ti, s, P);
        const side = k % 2 ? 1 : -1;
        const o = side * (t.hw + 0.5);
        const x = P.x - P.tz * o,
          z = P.z + P.tx * o;
        if (!offRoad(x, z)) continue;
        stakes.push({ x, y: hf.heightAt(x, z), z, c: (k >> 1) % 2 });
      }
      for (let s = PLATE_STEP; s < t.len - 30; s += PLATE_STEP) {
        net.pointAt(ti, s, P);
        const o = t.hw + 0.75;
        const x = P.x - P.tz * o,
          z = P.z + P.tx * o;
        if (!offRoad(x, z)) continue;
        // plate faces along the trail (readable coming either way: two-sided)
        plates.push({ x, y: hf.heightAt(x, z), z, yaw: Math.atan2(P.tx, P.tz), label: Math.min(7, Math.round(s / 500) - 1) });
      }
    });
    if (stakes.length) {
      const sg = new THREE.CylinderGeometry(0.03, 0.035, 1.25, 5).translate(0, 0.62, 0);
      const sm = new THREE.InstancedMesh(sg, new THREE.MeshLambertMaterial({ emissive: "#202020" }), stakes.length);
      const blue = new THREE.Color("#1f5fd6"),
        orange = new THREE.Color("#ff7a1a");
      stakes.forEach((st, i) => {
        _m.makeTranslation(st.x, st.y - 0.05, st.z);
        sm.setMatrixAt(i, _m);
        sm.setColorAt(i, st.c ? orange : blue);
      });
      sm.computeBoundingSphere();
      sm.name = "xc-stakes";
      this.group.add(sm);
      this.props.push(sm);
      this.counts.stakes = stakes.length;
    }

    // ---- text atlas: plates (8), kota sign, start banner, turn sign
    const atlas = document.createElement("canvas");
    atlas.width = 1024;
    atlas.height = 512;
    const ac = atlas.getContext("2d")!;
    ac.fillStyle = "#fff";
    ac.fillRect(0, 0, 1024, 512);
    // plates: 4 x 2 cells of 128 x 64 at the top-left (u 0..0.5, v 0..0.25)
    for (let i = 0; i < 8; i++) {
      const cx = (i % 4) * 128,
        cy = Math.floor(i / 4) * 64;
      ac.fillStyle = "#f4f6f8";
      ac.fillRect(cx + 2, cy + 2, 124, 60);
      ac.strokeStyle = "#1f5fd6";
      ac.lineWidth = 5;
      ac.strokeRect(cx + 5, cy + 5, 118, 54);
      ac.fillStyle = "#13233f";
      ac.font = "bold 30px sans-serif";
      ac.textAlign = "center";
      ac.textBaseline = "middle";
      ac.fillText(`${((i + 1) * 0.5).toFixed(1)} km`, cx + 64, cy + 33);
    }
    // kota sign: (512, 0) 512 x 128
    ac.fillStyle = "#5a3a22";
    ac.fillRect(512, 0, 512, 128);
    ac.fillStyle = "#f3e3c4";
    ac.font = "bold 54px serif";
    ac.textAlign = "center";
    ac.fillText("KOTA", 768, 46);
    ac.font = "28px sans-serif";
    ac.fillText("kuuma mehu · hot juice €4", 768, 100);
    // start banner: (0, 128) 1024 x 128
    ac.fillStyle = "#1a4fb8";
    ac.fillRect(0, 128, 1024, 128);
    ac.fillStyle = "#ffffff";
    ac.font = "bold 70px sans-serif";
    ac.fillText("LÄHTÖ · MAALI", 512, 186);
    ac.font = "26px sans-serif";
    ac.fillText("START · FINISH   ·   KUNTORATA", 512, 236);
    // turn sign: (0, 256) 512 x 256
    ac.fillStyle = "#ffd21a";
    ac.fillRect(0, 256, 512, 256);
    ac.fillStyle = "#111";
    ac.font = "bold 84px sans-serif";
    ac.fillText("KÄÄNTÖ", 256, 345);
    ac.font = "bold 60px sans-serif";
    ac.fillText("TURN ↺", 256, 440);
    const atlasTex = new THREE.CanvasTexture(atlas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    atlasTex.anisotropy = 4;
    // a canvas row 0 is the top: three.js flips Y by default, so v = 1 - y / h
    const uvRect = (x0: number, y0: number, w: number, h: number, W = 1024, H = 512) => [x0 / W, 1 - (y0 + h) / H, (x0 + w) / W, 1 - y0 / H];

    const tex = new MeshBuilder(true);
    const wood = new MeshBuilder(false);
    const quad = (w: number, h: number, r: number[]) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, r[0] + (r[2] - r[0]) * uv.getX(i), r[1] + (r[3] - r[1]) * uv.getY(i));
      return g;
    };
    const white = new THREE.Color(1, 1, 1);
    const place = (x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1) => {
      _q.setFromAxisAngle(_UP, yaw);
      return _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    };
    const box = (w: number, h: number, d: number, col: string) => new Proto([{ geo: new THREE.BoxGeometry(w, h, d), color: _c.set(col).clone() }]);
    const cyl = (r0: number, r1: number, h: number, seg: number, col: string) =>
      new Proto([{ geo: new THREE.CylinderGeometry(r0, r1, h, seg), color: _c.set(col).clone() }]);
    const POST = cyl(0.035, 0.04, 1.6, 6, "#5b4a3a");
    for (const pl of plates) {
      const pr = new Proto([{ geo: quad(0.5, 0.25, uvRect((pl.label % 4) * 128, Math.floor(pl.label / 4) * 64, 128, 64)), color: white }], true);
      const pr2 = new Proto(
        [{ geo: quad(0.5, 0.25, uvRect((pl.label % 4) * 128, Math.floor(pl.label / 4) * 64, 128, 64)).rotateY(Math.PI), color: white }],
        true,
      );
      tex.add(pr, place(pl.x, pl.y + 1.38, pl.z, pl.yaw));
      tex.add(pr2, place(pl.x, pl.y + 1.38, pl.z, pl.yaw));
      wood.add(POST, place(pl.x, pl.y + 0.75, pl.z, 0));
      addThinPole(pl.x, pl.z, 0.04, undefined, true); // (solid2) km plate post
    }
    this.counts.plates = plates.length;

    // ---- start / finish banner + turnaround sign
    const co = net.course;
    if (co) {
      const tr = net.trails[co.trail];
      const yaw = co.start.yaw;
      const fx = -Math.sin(yaw),
        fz = -Math.cos(yaw);
      const rx = -fz,
        rz = fx;
      const w = tr.hw + 0.6;
      const POLE = cyl(0.06, 0.07, 3.4, 8, "#d8dde3");
      let ymin = Infinity;
      for (const sgn of [-1, 1]) {
        const x = co.start.x + rx * w * sgn,
          z = co.start.z + rz * w * sgn;
        const y = hf.heightAt(x, z);
        ymin = Math.min(ymin, y);
        wood.add(POLE, place(x, y + 1.6, z, 0));
        addThinPole(x, z, 0.07, undefined, true); // (solid2) banner pole
      }
      const by = Math.max(hf.heightAt(co.start.x, co.start.z) + 2.7, ymin + 2.7);
      const bw = 2 * w;
      tex.add(new Proto([{ geo: quad(bw, 0.62, uvRect(0, 128, 1024, 128)), color: white }], true), place(co.start.x, by, co.start.z, yaw + Math.PI));
      tex.add(new Proto([{ geo: quad(bw, 0.62, uvRect(0, 128, 1024, 128)), color: white }], true), place(co.start.x, by, co.start.z, yaw));
      // turn sign at the far end, right side, facing the skiers coming out
      const ts = (() => {
        const P2 = { x: 0, z: 0, tx: 0, tz: 0 };
        net.pointAt(co.trail, co.s0 + co.dir * co.out, P2);
        const dx = P2.tx * co.dir,
          dz = P2.tz * co.dir;
        const o = tr.hw + 1.0;
        return { x: P2.x - dz * o, z: P2.z + dx * o, yaw: Math.atan2(dx, dz) };
      })();
      const ty = hf.heightAt(ts.x, ts.z);
      wood.add(cyl(0.05, 0.05, 2.2, 6, "#6b6f75"), place(ts.x, ty + 1.1, ts.z, 0));
      addThinPole(ts.x, ts.z, 0.05, undefined, true); // (solid2) turn sign post
      tex.add(new Proto([{ geo: quad(0.9, 0.45, uvRect(0, 256, 512, 256)), color: white }], true), place(ts.x, ty + 1.95, ts.z, ts.yaw));
      tex.add(new Proto([{ geo: quad(0.9, 0.45, uvRect(0, 256, 512, 256)).rotateY(Math.PI), color: white }], true), place(ts.x, ty + 1.95, ts.z, ts.yaw));
    }

    // ---- kota with a fire
    const kota = net.kota;
    if (kota && co) {
      const ky = hf.heightAt(kota.x, kota.z);
      const door = Math.atan2(kota.x - co.start.x, kota.z - co.start.z); // yaw whose forward points at the start
      const cone = new THREE.ConeGeometry(2.5, 4.0, 10, 1, true).translate(0, 2.0, 0);
      // planks: darken alternate faces
      const conePr = new Proto([{ geo: cone, color: _c.set("#4a3424").clone() }]);
      wood.add(conePr, place(kota.x, ky, kota.z, door));
      this.solids.push(kota.x, kota.z, 2.2, 0, 0); // (solid2) the cone (r 2.5 at the snow line); the drink action reaches 7 m
      wood.add(cyl(0.3, 0.45, 0.7, 10, "#2a1e15"), place(kota.x, ky + 4.05, kota.z, 0)); // smoke hole collar
      wood.add(
        new Proto([{ geo: new THREE.ConeGeometry(2.62, 1.1, 10, 1, true).translate(0, 0.45, 0), color: _c.set("#e9eef5").clone() }]),
        place(kota.x, ky - 0.05, kota.z, door),
      ); // snow drifted around the base
      // dark door opening facing the start
      const fx = -Math.sin(door),
        fz = -Math.cos(door);
      wood.add(box(1.0, 1.7, 0.08, "#140d08"), place(kota.x + fx * 2.0, ky + 0.85, kota.z + fz * 2.0, door));
      // fire pit between kota and trail
      const firX = kota.x + fx * 4.2,
        firZ = kota.z + fz * 4.2,
        fy = hf.heightAt(firX, firZ);
      const stone = new Proto([{ geo: new THREE.DodecahedronGeometry(0.16, 0), color: _c.set("#5d5f63").clone() }]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        wood.add(stone, place(firX + Math.cos(a) * 0.62, fy + 0.07, firZ + Math.sin(a) * 0.62, a));
      }
      wood.add(box(0.9, 0.09, 0.09, "#2b1c12"), place(firX, fy + 0.08, firZ, 0.6));
      this.solids.push(firX, firZ, 0.7, 0, 0); // (solid2) the stone ring + fire
      wood.add(box(0.9, 0.09, 0.09, "#2b1c12"), place(firX, fy + 0.1, firZ, -0.7));
      // benches (log on two stumps) either side of the fire
      for (const sgn of [-1, 1]) {
        const bx = firX - fz * sgn * 1.7,
          bz = firZ + fx * sgn * 1.7;
        const by = hf.heightAt(bx, bz);
        wood.add(
          new Proto([{ geo: new THREE.CylinderGeometry(0.16, 0.16, 1.8, 8).rotateZ(Math.PI / 2), color: _c.set("#6b4a2e").clone() }]),
          place(bx, by + 0.42, bz, door + Math.PI / 2),
        );
        for (const e of [-0.6, 0.6]) wood.add(cyl(0.14, 0.14, 0.3, 7, "#5a3d25"), place(bx + fx * e, by + 0.15, bz + fz * e, 0));
        this.solids.push(bx, bz, 0.9, 0.17, door + Math.PI / 2); // (solid2) the log
        // (sit) sitters face the fire: yaw whose forward (-sin, -cos) points from the log to the fire
        addSeat(`xc:kota:${sgn}`, bx, bz, by, Math.atan2(bx - firX, bz - firZ), 0.58, 1.8);
      }
      // flames: two crossed quads (flicker in update)
      const fg = new THREE.PlaneGeometry(0.7, 0.95).translate(0, 0.47, 0);
      const fg2 = fg.clone().rotateY(Math.PI / 2);
      const flame = new THREE.Mesh(mergeTwo(fg, fg2), this.fireMat);
      flame.position.set(firX, fy + 0.08, firZ);
      flame.name = "xc-kota-fire";
      this.fire = flame;
      this.group.add(flame);
      lights.push({ x: firX, y: fy + 1.0, z: firZ, color: new THREE.Color("#ff9a40"), intensity: 160, distance: 18, flicker: true });
      glow.add(firX, firZ, 12, 0.7);
      // sign on a post at the trail side
      const sx = kota.x + fx * 6.5 + fz * 2.2,
        sz = kota.z + fz * 6.5 - fx * 2.2,
        sy = hf.heightAt(sx, sz);
      wood.add(cyl(0.05, 0.05, 1.8, 6, "#4b3726"), place(sx, sy + 0.9, sz, 0));
      addThinPole(sx, sz, 0.05, undefined, true); // (solid2) kota sign post
      tex.add(new Proto([{ geo: quad(1.0, 0.25, uvRect(512, 0, 512, 128)), color: white }], true), place(sx, sy + 1.6, sz, door + Math.PI));
      tex.add(new Proto([{ geo: quad(1.0, 0.25, uvRect(512, 0, 512, 128)), color: white }], true), place(sx, sy + 1.6, sz, door));
    }

    // ---- trail map boards
    const boardCv = document.createElement("canvas");
    const BW = 512,
      BH = 352;
    boardCv.width = BW;
    boardCv.height = BH * Math.max(1, net.boards.length);
    const bc = boardCv.getContext("2d")!;
    net.boards.forEach((b, i) => this.drawBoard(bc, 0, i * BH, BW, BH, b.x, b.z, f));
    const boardTex = new THREE.CanvasTexture(boardCv);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = 4;
    const btex = new MeshBuilder(true);
    const LEG = cyl(0.06, 0.06, 2.2, 6, "#5a4330");
    net.boards.forEach((b, i) => {
      const y = hf.heightAt(b.x, b.z);
      const fx = -Math.sin(b.yaw),
        fz = -Math.cos(b.yaw);
      const rx = -fz,
        rz = fx;
      for (const sgn of [-1, 1]) wood.add(LEG, place(b.x + rx * 0.8 * sgn, y + 1.1, b.z + rz * 0.8 * sgn, 0));
      wood.add(box(1.84, 1.3, 0.08, "#6b4f35"), place(b.x, y + 1.6, b.z, b.yaw)); // frame / back
      this.solids.push(b.x, b.z, 0.92, 0.08, b.yaw); // (solid2) board + legs
      wood.add(box(2.0, 0.08, 0.36, "#3f2e20"), place(b.x - fx * 0.1, y + 2.3, b.z - fz * 0.1, b.yaw)); // little roof
      const g = quad(1.66, 1.14, [0, 1 - ((i + 1) * BH) / boardCv.height, 1, 1 - (i * BH) / boardCv.height]);
      // the plane faces +z: rotate so its front looks along the board's forward (-z local after yaw)
      btex.add(new Proto([{ geo: g.rotateY(Math.PI), color: white }], true), place(b.x + fx * 0.045, y + 1.6, b.z + fz * 0.045, b.yaw));
    });
    this.counts.boards = net.boards.length;

    // ---- lamps: posts (merged into the wood mesh), heads, halos, glow pools, a few real lights
    const LPOLE = cyl(0.06, 0.09, 6, 6, "#5f646b");
    const ARM = box(0.06, 0.06, 1.1, "#5f646b");
    const halo: number[] = [];
    const hg = new THREE.BoxGeometry(0.42, 0.14, 0.24).translate(0, 5.95, -0.95);
    const heads = new THREE.InstancedMesh(hg, this.headMat, Math.max(1, lamps.length));
    const warm = new THREE.Color("#ffd9a0");
    lamps.forEach((l, i) => {
      wood.add(LPOLE, place(l.x, l.y + 3, l.z, 0));
      thinPoles.push(l.x, l.z, 0.09); // (solid) trail lamp post
      // arm reaches over the track (towards the trail centre); local -z is forward of yaw
      const yawIn = Math.atan2(-Math.sin(l.yaw), -Math.cos(l.yaw)); // forward = (sin(yaw), cos(yaw)) points to the trail
      wood.add(ARM, place(l.x + Math.sin(l.yaw) * 0.55, l.y + 6.02, l.z + Math.cos(l.yaw) * 0.55, yawIn));
      heads.setMatrixAt(i, place(l.x, l.y, l.z, yawIn));
      const hx = l.x + Math.sin(l.yaw) * 0.95,
        hz = l.z + Math.cos(l.yaw) * 0.95;
      halo.push(hx, l.y + 5.85, hz);
      glow.add(hx, hz, 17, 0.55);
      if (i % 3 === 0) lights.push({ x: hx, y: l.y + 5, z: hz, color: warm, intensity: 140, distance: 26 });
    });
    heads.count = lamps.length;
    heads.computeBoundingSphere();
    heads.name = "xc-lamp-heads";
    this.counts.lamps = lamps.length;
    this.counts.lights = Math.ceil(lamps.length / 3) + (kota ? 1 : 0);
    if (lamps.length) {
      this.group.add(heads);
      this.halo = haloPoints(halo, "#ffe4b0", 5);
      this.halo.name = "xc-lamp-halos";
      this.group.add(this.halo);
    }

    // ---- build merged meshes
    if (!wood.empty) {
      const m = new THREE.Mesh(wood.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.name = "xc-props";
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.props.push(m);
    }
    if (!tex.empty) {
      const m = new THREE.Mesh(
        tex.geometry(),
        new THREE.MeshLambertMaterial({ map: atlasTex, emissive: "#ffffff", emissiveIntensity: 0.12, emissiveMap: atlasTex }),
      );
      m.name = "xc-signs";
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.props.push(m);
    }
    if (!btex.empty) {
      const m = new THREE.Mesh(
        btex.geometry(),
        new THREE.MeshLambertMaterial({ map: boardTex, emissive: "#ffffff", emissiveIntensity: 0.15, emissiveMap: boardTex }),
      );
      m.name = "xc-boards";
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.props.push(m);
    }
    this.counts.drawCalls = this.group.children.length;
    this.setNight(0);
  }

  /** A trail map: nearby trails dashed blue, the course loop in orange, the lit ones glowing, "you are here". */
  private drawBoard(c: CanvasRenderingContext2D, ox: number, oy: number, W: number, H: number, cx: number, cz: number, f: WorldFeatures): void {
    c.save();
    c.translate(ox, oy);
    c.fillStyle = "#f2efe6";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#1a4fb8";
    c.fillRect(0, 0, W, 50);
    c.fillStyle = "#fff";
    c.font = "bold 30px sans-serif";
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText("LATU", 16, 26);
    c.font = "18px sans-serif";
    c.fillText("SKIING TRACKS · HIIHTOLADUT", 110, 27);
    const span = 1500; // metres across the map area
    const mx = 12,
      my = 60,
      mw = W - 24,
      mh = H - 104;
    const k = Math.min(mw, mh) / span;
    const X = (x: number) => mx + mw / 2 + (x - cx) * k;
    const Y = (z: number) => my + mh / 2 + (z - cz) * k;
    c.beginPath();
    c.rect(mx, my, mw, mh);
    c.clip();
    c.fillStyle = "#e6ecf2";
    c.fillRect(mx, my, mw, mh);
    c.strokeStyle = "rgba(120,120,130,0.55)";
    c.lineWidth = 2;
    for (const r of f.roads) {
      if (r.kind !== "main" && r.kind !== "street") continue;
      c.beginPath();
      r.points.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z))));
      c.stroke();
    }
    const net = this.net;
    c.lineCap = "round";
    for (const t of net.trails) {
      if (t.lit) {
        c.setLineDash([]);
        c.strokeStyle = "rgba(255,200,60,0.55)";
        c.lineWidth = 9;
        c.beginPath();
        for (let i = 0; i < t.xs.length; i++) i ? c.lineTo(X(t.xs[i]), Y(t.zs[i])) : c.moveTo(X(t.xs[i]), Y(t.zs[i]));
        c.stroke();
      }
      c.setLineDash([10, 6]);
      c.strokeStyle = "#1f5fd6";
      c.lineWidth = 3.5;
      c.beginPath();
      for (let i = 0; i < t.xs.length; i++) i ? c.lineTo(X(t.xs[i]), Y(t.zs[i])) : c.moveTo(X(t.xs[i]), Y(t.zs[i]));
      c.stroke();
    }
    c.setLineDash([]);
    const co = net.course;
    if (co) {
      const P = { x: 0, z: 0, tx: 0, tz: 0 };
      c.strokeStyle = "#ff7a1a";
      c.lineWidth = 5;
      c.beginPath();
      for (let d = 0; d <= co.out; d += 20) {
        net.coursePoint(d, P);
        if (d) c.lineTo(X(P.x), Y(P.z));
        else c.moveTo(X(P.x), Y(P.z));
      }
      c.stroke();
      c.fillStyle = "#ff7a1a";
      c.beginPath();
      c.arc(X(co.turn.x), Y(co.turn.z), 6, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#111";
      c.font = "bold 14px sans-serif";
      c.fillText("↺", X(co.turn.x) + 8, Y(co.turn.z));
      c.fillRect(X(co.start.x) - 5, Y(co.start.z) - 5, 10, 10);
    }
    if (net.kota) {
      c.fillStyle = "#7a4a22";
      c.beginPath();
      c.moveTo(X(net.kota.x), Y(net.kota.z) - 9);
      c.lineTo(X(net.kota.x) - 7, Y(net.kota.z) + 5);
      c.lineTo(X(net.kota.x) + 7, Y(net.kota.z) + 5);
      c.fill();
    }
    // you are here
    c.fillStyle = "#e0242b";
    c.beginPath();
    c.arc(X(cx), Y(cz), 8, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.stroke();
    c.restore();
    // legend
    c.save();
    c.translate(ox, oy);
    c.fillStyle = "#13233f";
    c.font = "15px sans-serif";
    c.textAlign = "left";
    c.textBaseline = "middle";
    const ly = H - 26;
    c.fillStyle = "#e0242b";
    c.beginPath();
    c.arc(22, ly, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#13233f";
    c.fillText("Olet tässä / You are here", 34, ly);
    c.strokeStyle = "#ff7a1a";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(250, ly);
    c.lineTo(280, ly);
    c.stroke();
    c.fillText(co ? `Kuntorata ${((2 * co.out) / 1000).toFixed(1)} km` : "Kuntorata", 288, ly);
    c.strokeStyle = "rgba(255,200,60,0.8)";
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(420, ly);
    c.lineTo(440, ly);
    c.stroke();
    c.fillText("valaistu", 446, ly);
    c.restore();
  }

  private ribbonMaterial(hf: Heightfield, tu: TerrainUniforms, heightTex: THREE.Texture, detailTex: THREE.Texture): THREE.Material {
    const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false });
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -8;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, {
        uHeight: { value: heightTex },
        uDetail: { value: detailTex },
        uN: { value: hf.n },
        uCell: { value: hf.cell },
        uHalf: { value: hf.half },
        uOff: tu.uOff,
        uDetailR: tu.uDetailR,
        uGlowMap: tu.uGlowMap,
        uGlowStrength: tu.uGlowStrength,
        uXcNight: this.uNight,
      });
      sh.vertexShader = sh.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
attribute vec4 aX;
attribute vec4 aL;
uniform sampler2D uHeight;
uniform float uN, uCell, uHalf, uDetailR;
uniform vec2 uOff;
varying vec4 vX;
varying vec4 vL;
varying vec3 vXW;
${HEIGHT_GLSL}`,
        )
        .replace(
          "#include <begin_vertex>",
          `vec3 transformed = vec3(position);
float eD = max(abs(position.x - uOff.x), abs(position.z - uOff.y));
float hb = hBil(position.xz);
transformed.y = ((uDetailR > 0.0 && eD < uDetailR - 24.0) ? hb : max(hb, hCoarse(position.xz))) + ${LIFT.toFixed(3)};
vX = aX; vL = aL; vXW = transformed;`,
        )
        .replace(
          "#include <project_vertex>",
          `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
float dc = length(mvPosition.xyz);
mvPosition.xyz *= max(0.0, 1.0 - (0.02 + dc * 0.0004) / max(dc, 0.1));
gl_Position = projectionMatrix * mvPosition;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform sampler2D uDetail, uGlowMap;
uniform float uGlowStrength, uHalf, uXcNight;
varying vec4 vX;
varying vec4 vL;
varying vec3 vXW;
float nz(vec2 p) { return texture2D(uDetail, p).r; }
float aa(float d, float w) { float f = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w - f, w + f, d); }`,
        )
        .replace("#include <map_fragment>", XC_F)
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
{
  float gl = texture2D(uGlowMap, (vXW.xz + uHalf) / (2.0 * uHalf)).r;
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * (gl * gl * uGlowStrength + vL.y * vL.x * uXcNight * 0.35);
}`,
        );
    };
    m.customProgramCacheKey = () => "xc-latu";
    return m;
  }

  private uNight = { value: 0 };

  setNight(n: number): void {
    this.night = n;
    this.uNight.value = n;
    const k = 0.25 + 2.4 * n;
    this.headMat.color.setRGB(0.32 * k + 0.1, 0.27 * k + 0.1, 0.18 * k + 0.08);
    if (this.halo) {
      const hm = this.halo.material as THREE.PointsMaterial;
      hm.opacity = Math.min(1, n * 1.2);
      this.halo.visible = n > 0.05;
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) {
      const bs = c.mesh.geometry.boundingSphere!;
      c.mesh.visible = Math.hypot(bs.center.x - p.x, bs.center.z - p.z) - bs.radius < this.range;
    }
    this.t += dt;
    if (this.fire) {
      const fl = 0.85 + 0.15 * Math.sin(this.t * 13.1) + 0.08 * Math.sin(this.t * 31.7);
      this.fire.scale.set(1, fl, 1);
      this.fire.rotation.y = Math.sin(this.t * 2.3) * 0.15;
      this.fire.visible = Math.hypot(this.fire.position.x - p.x, this.fire.position.z - p.z) < 400;
      this.fireMat.color.setRGB(1, 0.55 + 0.12 * fl, 0.2);
    }
    void this.night;
  }
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.getAttribute("position").array as Float32Array,
    pb = b.getAttribute("position").array as Float32Array;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(pa.length + pb.length);
  pos.set(pa);
  pos.set(pb, pa.length);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const ia = a.index!.array,
    ib = b.index!.array;
  const n = pa.length / 3;
  const idx: number[] = [];
  for (let i = 0; i < ia.length; i++) idx.push(ia[i]);
  for (let i = 0; i < ib.length; i++) idx.push(ib[i] + n);
  g.setIndex(idx);
  // a vertical gradient (hot base, tips fade) via vertex colours on a basic material is overkill: one flat colour
  return g;
}

/** Corridor shading (replaces map_fragment). vX = (u m, v m, hw, uc), vL = (lit, lamp light, end fade, -). */
const XC_F = `
float u = vX.x, v = vX.y, hw = vX.z, uc = vX.w;
vec2 wp = vXW.xz;
float n1 = nz(wp / 7.0), n2 = nz(wp / 1.9), nf = nz(wp / 0.5);
// packed groomed snow: smoother and a touch bluer / greyer than the loose snow around it
vec3 col = vec3(0.80, 0.84, 0.92) * (0.95 + 0.07 * n1 + 0.04 * n2);
bool wide = hw > 2.0;
// corduroy from the groomer's tiller: fine ridges along the travel direction, fading with distance
if (wide) {
  float lane = 1.0 - smoothstep(uc - 0.9, uc - 0.6, u);
  float cp = u * 6.2832 / 0.11;
  float cord = sin(cp) * (1.0 - smoothstep(0.2, 0.5, fwidth(cp) / 6.2832));
  // the odd ski-skate mark across the corduroy
  float sk = smoothstep(0.75, 0.95, nz(vec2(u * 0.9 + v * 0.35, v * 0.12))) * 0.5;
  col *= 1.0 - lane * (0.035 * cord + 0.04 * sk);
}
// the classic track bed: slightly smoother band, then the two grooves with shadowed walls and a bright lip
float gw = ${GROOVE_HW.toFixed(3)};
float bed = 1.0 - smoothstep(0.3, 0.42, abs(u - uc));
col *= 1.0 + 0.025 * bed;
for (int k = 0; k < 2; k++) {
  float g = uc + (float(k) * 2.0 - 1.0) * ${GAUGE.toFixed(3)};
  float d = abs(u - g);
  float inG = aa(d, gw);
  float side = clamp((u - g) / gw, -1.0, 1.0);
  vec3 gc = vec3(0.56, 0.63, 0.78) * (0.82 + 0.22 * side) * (0.95 + 0.08 * nf);
  col = mix(col, gc, inG);
  float lip = aa(abs(d - gw - 0.014), 0.012);
  col = mix(col, col * 1.07 + 0.02, lip * 0.8);
}
// soft feathered edges into the loose snow (and soft ends)
float ed = abs(u) / hw + (nf - 0.5) * 0.06 + (n2 - 0.5) * 0.08;
float alpha = (1.0 - smoothstep(0.86, 1.0, ed)) * smoothstep(0.0, 1.0, vL.z);
col = mix(col, vec3(0.86, 0.88, 0.93), smoothstep(0.7, 0.95, ed) * 0.6);
diffuseColor = vec4(col, alpha);
`;
