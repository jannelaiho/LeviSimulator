/**
 * (sled) What the sled hill looks like: fences, the start hut and its rack, the magic carpet, straw bales and the snow
 * bank, the kicker, the warming fire, the parody sign, the speed trap with its display, run-out distance boards,
 * floodlights; and the instanced pools every sled in the world is drawn from (toboggans + snow tubes).
 */
import * as THREE from "three";
import type { World } from "../types";
import { haloPoints } from "../world/lights";
import {
  bales,
  bumpAt,
  CARPET,
  D,
  FENCE_E,
  FENCE_MID,
  FENCE_S0,
  FENCE_S1,
  FENCE_W,
  FIRE,
  floods,
  GATE_S,
  HUT,
  KICKER,
  LANES,
  PATH_U,
  R,
  RACK,
  RUNOUT_U0,
  RUNOUT_U1,
  SIGN,
  toWorld,
  TRAP_S,
  YAW_DOWN,
  BANK_S,
} from "./site";

const lam = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

/** A canvas texture with centred text lines. */
export function textTexture(
  lines: string[],
  w: number,
  h: number,
  bg: string,
  fg: string,
  font = "bold 44px sans-serif",
  border?: string,
): { tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D; draw: (l: string[]) => void } {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d")!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const draw = (ls: string[]) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = Math.max(4, w / 60);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lh = h / (ls.length + 0.4);
    ls.forEach((l, i) => {
      const f = l.startsWith("#")
        ? font.replace(/(\d+)px/, (_, n) => `${Math.round(+n * 1.35)}px`)
        : l.startsWith("~")
          ? font.replace("bold ", "").replace(/(\d+)px/, (_, n) => `${Math.round(+n * 0.62)}px`)
          : font;
      ctx.font = f;
      ctx.fillText(l.replace(/^[#~]/, ""), w / 2, lh * (i + 0.7), w * 0.94);
    });
    tex.needsUpdate = true;
  };
  draw(lines);
  return { tex, ctx, draw };
}

// ---------------------------------------------------------------- sled geometry (shared by the pools and the rack)
export function tobogganGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tub = new THREE.BoxGeometry(0.52, 0.06, 1.05).translate(0, 0.05, 0.05);
  const sideL = new THREE.BoxGeometry(0.05, 0.14, 1.0).translate(-0.26, 0.11, 0.06);
  const sideR = sideL.clone().translate(0.52, 0, 0);
  const back = new THREE.BoxGeometry(0.52, 0.16, 0.05).translate(0, 0.12, 0.57);
  const nose = new THREE.CylinderGeometry(0.2, 0.2, 0.52, 10, 1, false, 0, Math.PI / 2)
    .rotateZ(Math.PI / 2)
    .scale(1, 0.85, 0.9)
    .translate(0, 0.21, -0.45);
  const handL = new THREE.BoxGeometry(0.06, 0.03, 0.16).translate(-0.29, 0.17, 0.2);
  const handR = handL.clone().translate(0.58, 0, 0);
  parts.push(tub, sideL, sideR, back, nose, handL, handR);
  return mergeGeos(parts);
}
export function tubeGeo(): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.42, 0.2, 10, 22).rotateX(Math.PI / 2).translate(0, 0.2, 0);
  const seat = new THREE.CylinderGeometry(0.3, 0.32, 0.05, 16).translate(0, 0.05, 0);
  const handle = new THREE.TorusGeometry(0.07, 0.018, 4, 8).translate(0, 0.38, -0.55);
  const handle2 = handle.clone().translate(0, 0, 1.1);
  return mergeGeos([ring, seat, handle, handle2]);
}
function mergeGeos(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // tiny merge (position + normal only, non-indexed)
  let n = 0;
  const flat = gs.map((g) => {
    const q = g.index ? g.toNonIndexed() : g;
    n += q.getAttribute("position").count;
    return q;
  });
  const pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of flat) {
    const p = g.getAttribute("position"),
      nn = g.getAttribute("normal");
    pos.set(p.array as Float32Array, o * 3);
    nor.set(nn.array as Float32Array, o * 3);
    o += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

export const TOBOGGAN_COLORS = ["#d8262b", "#1d5fd6", "#16a34a", "#f97316", "#e11d74", "#facc15", "#7c3aed"].map((c) => new THREE.Color(c));
export const TUBE_COLORS = ["#1f2937", "#2563eb", "#dc2626", "#0d9488", "#f59e0b"].map((c) => new THREE.Color(c));

/** Every sled drawn this frame (NPCs', loose ones, the player's, other players'): two instanced meshes. */
export class SledPool {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[];
  private n = [0, 0];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YXZ");
  private p = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  constructor(cap = [56, 40]) {
    this.group.name = "sleds";
    const mat = lam("#ffffff");
    this.meshes = [new THREE.InstancedMesh(tobogganGeo(), mat, cap[0]), new THREE.InstancedMesh(tubeGeo(), mat, cap[1])];
    for (const m of this.meshes) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.setColorAt(0, new THREE.Color());
      this.group.add(m);
    }
  }
  /** start of a frame: empty (draws come from the NPC extras and the remote players during the frame) */
  begin(): void {
    this.n[0] = this.n[1] = 0;
    this.meshes[0].count = this.meshes[1].count = 0;
  }
  add(kind: 0 | 1, x: number, y: number, z: number, yaw: number, pitch: number, roll: number, color: THREE.Color): void {
    const mesh = this.meshes[kind];
    const i = this.n[kind];
    if (i >= mesh.instanceMatrix.count) return;
    this.e.set(pitch, yaw, roll, "YXZ");
    this.q.setFromEuler(this.e);
    this.m.compose(this.p.set(x, y, z), this.q, this.s);
    mesh.setMatrixAt(i, this.m);
    mesh.setColorAt(i, color);
    this.n[kind] = i + 1;
    mesh.count = i + 1;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  end(): void {
    for (let k = 0; k < 2; k++) {
      const m = this.meshes[k];
      m.count = this.n[k];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  get drawn(): number {
    return this.n[0] + this.n[1];
  }
}

/** Slope pitch / roll of something with heading `yaw` sitting on the ground at (x, z). */
export function groundTilt(heightAt: (x: number, z: number) => number, x: number, z: number, yaw: number, len = 0.6): { pitch: number; roll: number } {
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw),
    rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  const hf = heightAt(x + fx * len, z + fz * len) + bumpAt(x + fx * len, z + fz * len),
    hb = heightAt(x - fx * len, z - fz * len) + bumpAt(x - fx * len, z - fz * len);
  const hr = heightAt(x + rx * 0.3, z + rz * 0.3),
    hl = heightAt(x - rx * 0.3, z - rz * 0.3);
  return { pitch: Math.atan2(hf - hb, 2 * len), roll: Math.atan2(hl - hr, 0.6) };
}

// ---------------------------------------------------------------- the hill
export class HillView {
  readonly group = new THREE.Group();
  private trap: ReturnType<typeof textTexture>;
  private flame: THREE.Mesh;
  private flameLight: THREE.Mesh;
  private carpetTex: THREE.CanvasTexture;
  private nightMats: THREE.MeshBasicMaterial[] = [];
  private floodHead: THREE.MeshBasicMaterial;
  private time = 0;

  constructor(private world: World) {
    this.group.name = "sledhill";
    const h = (x: number, z: number) => world.heightAt(x, z);
    const at = (s: number, u: number) => {
      const p = toWorld(s, u);
      return new THREE.Vector3(p.x, h(p.x, p.z), p.z);
    };

    // ---- fences: posts + orange safety net panels between them
    const posts: THREE.Vector3[] = [];
    const panels: { a: THREE.Vector3; b: THREE.Vector3 }[] = [];
    for (const u of [FENCE_W, FENCE_MID, FENCE_E]) {
      const s0 = u === FENCE_MID ? FENCE_S0 + 1 : FENCE_S0,
        s1 = u === FENCE_MID ? FENCE_S1 - 6 : FENCE_S1;
      let prev: THREE.Vector3 | null = null;
      for (let s = s0; s <= s1 + 0.01; s += 3) {
        const p = at(s, u);
        posts.push(p);
        if (prev) panels.push({ a: prev, b: p });
        prev = p;
      }
    }
    const postGeo = new THREE.CylinderGeometry(0.035, 0.04, 1.15, 5).translate(0, 0.57, 0);
    const postMesh = new THREE.InstancedMesh(postGeo, lam("#6b6f76"), posts.length);
    const m4 = new THREE.Matrix4();
    posts.forEach((p, i) => postMesh.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    postMesh.computeBoundingSphere();
    const netMat = lam("#ff6a13", { transparent: true, opacity: 0.82, side: THREE.DoubleSide, emissive: new THREE.Color("#3a1200") });
    const netGeo = new THREE.PlaneGeometry(1, 0.75);
    const netMesh = new THREE.InstancedMesh(netGeo, netMat, panels.length);
    const q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      sc = new THREE.Vector3(),
      pp = new THREE.Vector3();
    panels.forEach(({ a, b }, i) => {
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      e.set(0, Math.atan2(-(b.z - a.z), b.x - a.x), Math.atan2(b.y - a.y, len), "YZX");
      q.setFromEuler(e);
      pp.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.62, (a.z + b.z) / 2);
      netMesh.setMatrixAt(i, m4.compose(pp, q, sc.set(Math.hypot(len, b.y - a.y), 1, 1)));
    });
    netMesh.computeBoundingSphere();
    this.group.add(postMesh, netMesh);

    // ---- start area: gates over each lane, a little platform of packed snow
    for (const l of LANES) {
      const g = new THREE.Group();
      const c = at(GATE_S, l.u);
      g.position.copy(c);
      g.rotation.y = YAW_DOWN;
      const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6).translate(0, 1.1, 0);
      const pm = lam(l.wild ? "#b91c1c" : "#1d4ed8");
      const p1 = new THREE.Mesh(pole, pm);
      p1.position.x = -1.9;
      const p2 = new THREE.Mesh(pole, pm);
      p2.position.x = 1.9;
      const sign = textTexture(
        [l.wild ? "KAMIKAZE" : "FAMILY", l.wild ? "~kicker ahead · no refunds" : "~gentle-ish"],
        512,
        128,
        l.wild ? "#b91c1c" : "#1d4ed8",
        "#ffffff",
        "bold 54px sans-serif",
      );
      const board = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.55), new THREE.MeshLambertMaterial({ map: sign.tex, side: THREE.DoubleSide }));
      board.position.y = 2.05;
      g.add(p1, p2, board);
      this.group.add(g);
    }

    // ---- the start hut (kelkkamaja) and the rack of sleds and tubes
    {
      const c = at(HUT.s, HUT.u);
      const g = new THREE.Group();
      g.position.copy(c).add(new THREE.Vector3(0, -0.15, 0));
      g.rotation.y = HUT.yaw + Math.PI / 2;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(HUT.w, 2.3, HUT.d).translate(0, 1.15, 0), lam("#7a4a26"));
      const roofL = new THREE.Mesh(new THREE.BoxGeometry(HUT.w + 0.5, 0.12, HUT.d * 0.62).rotateX(0.55).translate(0, 2.75, -HUT.d * 0.24), lam("#3b2f2a"));
      const roofR = new THREE.Mesh(new THREE.BoxGeometry(HUT.w + 0.5, 0.12, HUT.d * 0.62).rotateX(-0.55).translate(0, 2.75, HUT.d * 0.24), lam("#3b2f2a"));
      const snowL = new THREE.Mesh(new THREE.BoxGeometry(HUT.w + 0.5, 0.1, HUT.d * 0.62).rotateX(0.55).translate(0, 2.84, -HUT.d * 0.24), lam("#f4f7fb"));
      const snowR = new THREE.Mesh(new THREE.BoxGeometry(HUT.w + 0.5, 0.1, HUT.d * 0.62).rotateX(-0.55).translate(0, 2.84, HUT.d * 0.24), lam("#f4f7fb"));
      const winMat = new THREE.MeshBasicMaterial({ color: "#3a3020" });
      this.nightMats.push(winMat);
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), winMat);
      win.position.set(-0.6, 1.45, HUT.d / 2 + 0.01);
      const name = textTexture(["KELKKAMAJA", "~sleds · tubes · plasters"], 512, 160, "#f3e6c8", "#3b2414", "bold 56px serif", "#3b2414");
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), new THREE.MeshLambertMaterial({ map: name.tex }));
      plate.position.set(0.85, 1.7, HUT.d / 2 + 0.02);
      const door = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.8), lam("#4a2c16"));
      door.position.set(0.85, 0.9, HUT.d / 2 + 0.015);
      g.add(wall, roofL, roofR, snowL, snowR, win, plate, door);
      this.group.add(g);
      // rack: two rails, sleds standing on end, tubes stacked
      const r = at(RACK.s, RACK.u);
      const rack = new THREE.Group();
      rack.position.copy(r);
      rack.rotation.y = YAW_DOWN + Math.PI / 2;
      const wood = lam("#8a5a30");
      for (const y of [0.35, 1.0]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.08).translate(0, y, -0.25), wood);
        rack.add(rail);
      }
      for (const x of [-1.6, 1.6]) rack.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.1).translate(x, 0.6, -0.25), wood));
      const tg = tobogganGeo();
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Mesh(tg, lam(TOBOGGAN_COLORS[i % TOBOGGAN_COLORS.length]));
        s.rotation.set(-1.35, 0, 0);
        s.position.set(-1.35 + i * 0.36, 0.55, -0.02);
        rack.add(s);
      }
      const ug = tubeGeo();
      for (let i = 0; i < 4; i++) {
        const t = new THREE.Mesh(ug, lam(TUBE_COLORS[i % TUBE_COLORS.length]));
        t.position.set(2.4, i * 0.38, 0.1);
        t.rotation.y = i;
        rack.add(t);
      }
      this.group.add(rack);
    }

    // ---- magic carpet: a belt that follows the slope, low side walls; stripes scroll while it runs
    {
      const cv = document.createElement("canvas");
      cv.width = 16;
      cv.height = 64;
      const cx = cv.getContext("2d")!;
      cx.fillStyle = "#1f2328";
      cx.fillRect(0, 0, 16, 64);
      cx.fillStyle = "#3b4048";
      for (let y = 0; y < 64; y += 16) cx.fillRect(0, y, 16, 5);
      this.carpetTex = new THREE.CanvasTexture(cv);
      this.carpetTex.wrapS = this.carpetTex.wrapT = THREE.RepeatWrapping;
      this.carpetTex.repeat.set(1, (CARPET.s0 - CARPET.s1) / 1.2);
      const n = Math.ceil((CARPET.s0 - CARPET.s1) / 2) + 1;
      const pos: number[] = [],
        uv: number[] = [],
        idx: number[] = [];
      const wpos: number[] = [],
        widx: number[] = [];
      for (let i = 0; i < n; i++) {
        const s = CARPET.s0 + ((CARPET.s1 - CARPET.s0) * i) / (n - 1);
        for (const k of [-1, 1]) {
          const p = at(s, CARPET.u + k * CARPET.hw);
          pos.push(p.x, p.y + 0.12, p.z);
          uv.push(k < 0 ? 0 : 1, i / (n - 1));
          const w = at(s, CARPET.u + k * (CARPET.hw + 0.12));
          wpos.push(w.x, w.y, w.z, w.x, w.y + 0.42, w.z);
        }
        if (i > 0) {
          const a = (i - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          const wa = (i - 1) * 4;
          for (const side of [0, 2]) widx.push(wa + side, wa + 4 + side, wa + side + 1, wa + side + 1, wa + 4 + side, wa + 5 + side);
        }
      }
      const belt = new THREE.BufferGeometry();
      belt.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      belt.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      belt.setIndex(idx);
      belt.computeVertexNormals();
      const beltMesh = new THREE.Mesh(belt, new THREE.MeshLambertMaterial({ map: this.carpetTex, side: THREE.DoubleSide }));
      const walls = new THREE.BufferGeometry();
      walls.setAttribute("position", new THREE.Float32BufferAttribute(wpos, 3));
      walls.setIndex(widx);
      walls.computeVertexNormals();
      const wallMesh = new THREE.Mesh(walls, lam("#dfe6ee", { side: THREE.DoubleSide, transparent: true, opacity: 0.75 }));
      this.group.add(beltMesh, wallMesh);
      // little cabin at the top end, path marker poles
      const top = at(CARPET.s1 - 1, CARPET.u);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 1.2).translate(0, 0.55, 0), lam("#2f6fb5"));
      cab.position.copy(top);
      this.group.add(cab);
      const markGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.4, 4).translate(0, 0.7, 0);
      const mk: THREE.Vector3[] = [];
      for (let s = 96; s > 0; s -= 12) mk.push(at(s, PATH_U - 1.4));
      const mm = new THREE.InstancedMesh(markGeo, lam("#e85d04"), mk.length);
      mk.forEach((p, i) => mm.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
      mm.computeBoundingSphere();
      this.group.add(mm);
    }

    // ---- straw bales + the soft snow bank behind them
    {
      const bl = bales();
      const geo = new THREE.BoxGeometry(1.9, 0.75, 0.9).translate(0, 0.37, 0);
      const mesh = new THREE.InstancedMesh(geo, lam("#d9b44a"), bl.length);
      const topGeo = new THREE.BoxGeometry(1.92, 0.08, 0.92).translate(0, 0.78, 0);
      const tops = new THREE.InstancedMesh(topGeo, lam("#f6f8fb"), bl.length);
      bl.forEach((b, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw);
        m4.compose(pp.set(b.x, h(b.x, b.z) - 0.05, b.z), q, sc.set(1, 1, 1));
        mesh.setMatrixAt(i, m4);
        tops.setMatrixAt(i, m4);
      });
      mesh.computeBoundingSphere();
      tops.computeBoundingSphere();
      this.group.add(mesh, tops);
      const bank = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam("#f4f7fb"));
      const c = at(BANK_S + 2.2, (RUNOUT_U0 + RUNOUT_U1) / 2);
      bank.position.copy(c).add(new THREE.Vector3(0, -0.6, 0));
      bank.rotation.y = YAW_DOWN + Math.PI / 2;
      bank.scale.set(3.4, 2.1, (RUNOUT_U1 - RUNOUT_U0) / 2 + 2.5);
      this.group.add(bank);
    }

    // ---- the kicker: a snow mesh on the terrain that follows bumpAt
    {
      const ns = 14,
        nu = 8;
      const pos: number[] = [],
        idx: number[] = [];
      for (let i = 0; i <= ns; i++)
        for (let j = 0; j <= nu; j++) {
          const s = KICKER.s0 - 0.5 + ((KICKER.s1 - KICKER.s0 + 1) * i) / ns,
            u = KICKER.u - KICKER.hw - 0.2 + ((2 * KICKER.hw + 0.4) * j) / nu;
          const p = toWorld(s, u);
          pos.push(p.x, h(p.x, p.z) + bumpAt(p.x, p.z) + 0.03, p.z);
          if (i > 0 && j > 0) {
            const a = (i - 1) * (nu + 1) + j - 1,
              b = a + nu + 1;
            idx.push(a, b, a + 1, a + 1, b, b + 1);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.group.add(new THREE.Mesh(g, lam("#f7fafd", { side: THREE.DoubleSide })));
    }

    // ---- warming fire with log benches
    {
      const c = at(FIRE.s, FIRE.u);
      const g = new THREE.Group();
      g.position.copy(c);
      const stone = lam("#5b5f66");
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.17), stone);
        st.position.set(Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62);
        g.add(st);
      }
      const log = lam("#6b4423");
      for (let i = 0; i < 3; i++) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 6).rotateZ(Math.PI / 2), log);
        l.rotation.y = (i * Math.PI) / 3;
        l.position.y = 0.1;
        g.add(l);
      }
      const flameMat = new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.9, toneMapped: false });
      this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 7).translate(0, 0.55, 0), flameMat);
      const innerMat = new THREE.MeshBasicMaterial({ color: "#fff3b0", transparent: true, opacity: 0.9, toneMapped: false });
      this.flameLight = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.55, 6).translate(0, 0.4, 0), innerMat);
      g.add(this.flame, this.flameLight);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.8, 8).rotateZ(Math.PI / 2), log);
        b.position.set(Math.cos(a) * 1.9, 0.16, Math.sin(a) * 1.9);
        b.rotation.y = -a + Math.PI / 2;
        g.add(b);
      }
      g.add(haloPoints([0, 0.8, 0], "#ffb070", 3));
      this.group.add(g);
    }

    // ---- the parody sign at the bottom
    {
      const c = at(SIGN.s, SIGN.u);
      const g = new THREE.Group();
      g.position.copy(c);
      g.rotation.y = YAW_DOWN + Math.PI - 0.5;
      const t = textTexture(
        [
          "#KELKKAMÄKI",
          "LEVI SLEDGE HILL",
          "~1. Sit down. Gravity does the rest.",
          "~2. The run-out is not a picnic spot.",
          "~3. Adults on tubes: at own risk (and ours).",
          "~4. Steering is a rumour.",
          "~Management is not responsible for spines.",
        ],
        768,
        560,
        "#0f3b2e",
        "#f8f3e3",
        "bold 48px sans-serif",
        "#f8f3e3",
      );
      const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.9), new THREE.MeshLambertMaterial({ map: t.tex, side: THREE.DoubleSide }));
      board.position.y = 2.0;
      const wood = lam("#5a3a20");
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.9, 0.1).translate(-1.15, 1.45, -0.04), wood);
      const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.9, 0.1).translate(1.15, 1.45, -0.04), wood);
      g.add(board, p1, p2);
      this.group.add(g);
    }

    // ---- speed trap: two posts, a banner over the lanes, a display board on the west post
    {
      const a = at(TRAP_S, FENCE_W - 1.8),
        b = at(TRAP_S, FENCE_E + 1.8);
      const pole = new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6).translate(0, 1.7, 0);
      const pm = lam("#334155");
      const p1 = new THREE.Mesh(pole, pm);
      p1.position.copy(a);
      const p2 = new THREE.Mesh(pole, pm);
      p2.position.copy(b);
      const ban = textTexture(["NOPEUSVALVONTA · SPEED CHECK"], 1024, 96, "#facc15", "#111111", "bold 60px sans-serif");
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.5), new THREE.MeshLambertMaterial({ map: ban.tex, side: THREE.DoubleSide }));
      banner.position.set((a.x + b.x) / 2, Math.max(a.y, b.y) + 3.1, (a.z + b.z) / 2);
      banner.rotation.y = YAW_DOWN;
      this.trap = textTexture(["--", "~km/h"], 256, 160, "#0b0f14", "#ff4d2e", "bold 92px monospace");
      const dispMat = new THREE.MeshBasicMaterial({ map: this.trap.tex, toneMapped: false });
      const disp = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), dispMat);
      const dp = at(TRAP_S + 2.5, FENCE_W - 2.4);
      disp.position.set(dp.x, dp.y + 2.3, dp.z);
      disp.rotation.y = YAW_DOWN + Math.PI - 0.35;
      const dpost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 6).translate(0, 1.0, 0), pm);
      dpost.position.copy(dp);
      const camBox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.4), lam("#e5e7eb"));
      camBox.position.copy(a).add(new THREE.Vector3(0, 2.7, 0));
      this.group.add(p1, p2, banner, disp, dpost, camBox);
      // run-out distance boards on the east side, every 10 m past the trap line
      for (let d = 10; d <= 50; d += 10) {
        const c = at(TRAP_S + d, RUNOUT_U1 + 1.2);
        const t = textTexture([`${d} m`], 192, 96, "#ffffff", "#1d4ed8", "bold 64px sans-serif", "#1d4ed8");
        const bd = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), new THREE.MeshLambertMaterial({ map: t.tex, side: THREE.DoubleSide }));
        bd.position.set(c.x, c.y + 1.1, c.z);
        bd.rotation.y = YAW_DOWN - Math.PI / 2 + 0.6;
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 4).translate(0, 0.55, 0), pm);
        st.position.copy(c);
        this.group.add(bd, st);
      }
    }

    // ---- floodlights
    {
      const fl = floods();
      const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 9, 6, 1, true).translate(0, 4.5, 0);
      const headGeo = new THREE.BoxGeometry(0.9, 0.35, 0.25).rotateX(-0.6).translate(0, 9, 0.2);
      const poles = new THREE.InstancedMesh(poleGeo, lam("#5d636b"), fl.length);
      this.floodHead = new THREE.MeshBasicMaterial({ color: "#5a5448", toneMapped: false });
      const heads = new THREE.InstancedMesh(headGeo, this.floodHead, fl.length);
      const halo: number[] = [];
      fl.forEach((f, i) => {
        const y = h(f.x, f.z);
        const yaw = Math.atan2(f.tx - f.x, f.tz - f.z);
        m4.makeRotationY(yaw).setPosition(f.x, y, f.z);
        poles.setMatrixAt(i, m4);
        heads.setMatrixAt(i, m4);
        halo.push(f.x + Math.sin(yaw) * 0.4, y + 9, f.z + Math.cos(yaw) * 0.4);
      });
      poles.computeBoundingSphere();
      heads.computeBoundingSphere();
      const hp = haloPoints(halo, "#fff0d0", 6);
      hp.name = "sled-flood-halo";
      this.group.add(poles, heads, hp);
    }
    void D;
    void R;
  }

  /** Night (0..1) from the world, and whether the floodlights are on (evening sledging). */
  setNight(night: number, lit: boolean): void {
    const on = lit && night > 0.3;
    this.floodHead.color.set(on ? "#fff4dc" : "#5a5448");
    const halo = this.group.getObjectByName("sled-flood-halo");
    if (halo) halo.visible = on;
    for (const m of this.nightMats) m.color.set(night > 0.3 ? "#ffcf7a" : "#3a3020");
  }

  /** speed-trap display */
  showSpeed(kmh: number | null, who = ""): void {
    this.trap.draw(kmh === null ? ["--", "~km/h"] : [kmh.toFixed(1), who ? `~km/h · ${who}` : "~km/h"]);
  }

  update(dt: number, carpetOn: boolean): void {
    this.time += dt;
    if (carpetOn) this.carpetTex.offset.y = (this.carpetTex.offset.y - (dt * CARPET.speed) / 1.2) % 1;
    const f = 1 + Math.sin(this.time * 11) * 0.12 + Math.sin(this.time * 17.3) * 0.08;
    this.flame.scale.set(1, f, 1);
    this.flameLight.scale.set(1, 2 - f, 1);
    this.flame.rotation.y += dt * 2;
  }
}

/** Solids the hill registers with the world (walkers, skiers, vehicles): fences, bales, the hut, the rack, the carpet cabin, the sign, the trap posts. */
export function hillSolids(): { x: number; z: number; hw: number; hd: number; yaw: number }[] {
  const out: { x: number; z: number; hw: number; hd: number; yaw: number }[] = [];
  const yawAlong = Math.atan2(-D.z, D.x); // box local x along the hill
  for (const u of [FENCE_W, FENCE_MID, FENCE_E]) {
    const s0 = u === FENCE_MID ? FENCE_S0 + 1 : FENCE_S0,
      s1 = u === FENCE_MID ? FENCE_S1 - 6 : FENCE_S1;
    // in 12 m pieces (the obstacle grid likes small boxes)
    for (let s = s0; s < s1 - 0.01; s += 12) {
      const e = Math.min(s1, s + 12);
      const c = toWorld((s + e) / 2, u);
      out.push({ x: c.x, z: c.z, hw: (e - s) / 2, hd: 0.06, yaw: yawAlong });
    }
  }
  for (const b of bales()) out.push({ x: b.x, z: b.z, hw: 0.95, hd: 0.45, yaw: b.yaw });
  const hut = toWorld(HUT.s, HUT.u);
  out.push({ x: hut.x, z: hut.z, hw: HUT.w / 2, hd: HUT.d / 2, yaw: HUT.yaw + Math.PI / 2 });
  const rack = toWorld(RACK.s, RACK.u);
  out.push({ x: rack.x, z: rack.z, hw: 1.7, hd: 0.25, yaw: YAW_DOWN + Math.PI / 2 });
  const cab = toWorld(CARPET.s1 - 1, CARPET.u);
  out.push({ x: cab.x, z: cab.z, hw: 0.6, hd: 0.6, yaw: YAW_DOWN });
  const sign = toWorld(SIGN.s, SIGN.u);
  out.push({ x: sign.x, z: sign.z, hw: 1.25, hd: 0.12, yaw: YAW_DOWN + Math.PI - 0.5 });
  for (const u of [FENCE_W - 1.8, FENCE_E + 1.8]) {
    const p = toWorld(TRAP_S, u);
    out.push({ x: p.x, z: p.z, hw: 0.12, hd: 0.12, yaw: 0 });
  }
  return out;
}
