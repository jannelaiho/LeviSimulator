import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { iceOf, SWIM_LIMIT, type SimState } from "../sim";
import { TIME_SCALE } from "../sim/timeScale";
import { iceField } from "../sim/iceField";
import type { IceHole, IceWreck } from "../sim/ice";
import { makeVehicleModel, disposeModel, type VehicleModel } from "../drive/models";
import { audio } from "../audio";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";

const SOAKED_STEAM_DURATION_S = 10;

function radialTexture(inner: string, outer: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.55, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function crackTexture(seed: number): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.lineCap = "round";
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    for (let i = 0; i < len; i += 6) {
      const nx = x + Math.cos(a) * 6,
        ny = y + Math.sin(a) * 6;
      g.strokeStyle = "rgba(30,55,80,0.85)";
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(nx, ny);
      g.stroke();
      g.strokeStyle = "rgba(220,240,255,0.6)";
      g.lineWidth = w * 0.4;
      g.beginPath();
      g.moveTo(x + 1, y + 1);
      g.lineTo(nx + 1, ny + 1);
      g.stroke();
      x = nx;
      y = ny;
      a += (r() - 0.5) * 0.7;
      if (depth < 3 && r() < 0.1) branch(x, y, a + (r() < 0.5 ? -1 : 1) * (0.5 + r()), len * 0.45, w * 0.7, depth + 1);
    }
  };
  const n = 5 + Math.floor(r() * 4);
  for (let k = 0; k < n; k++) branch(128, 128, (k / n) * Math.PI * 2 + r() * 0.6, 70 + r() * 50, 1.8, 0);
  g.strokeStyle = "rgba(30,55,80,0.5)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(128, 128, 40 + r() * 30, r() * 6, r() * 6 + 3 + r() * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const DECAL = {
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
} as const;

interface HoleView {
  r: number;
  group: THREE.Group;
  chunks: THREE.Mesh[];
  rim: THREE.BufferGeometry;
}
interface WreckView {
  wreck: IceWreck;
  model: VehicleModel;
}
interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

class Particles {
  readonly points: THREE.Points;
  private list: Particle[] = [];
  private pos: Float32Array;
  constructor(
    private max: number,
    color: number,
    size: number,
    opacity: number,
    private gravity: number,
    tex: THREE.Texture,
  ) {
    this.pos = new Float32Array(max * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        color,
        size,
        map: tex,
        transparent: true,
        opacity,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.points.frustumCulled = false;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({ x, y, z, vx, vy, vz, life });
  }
  update(dt: number): void {
    const l = this.list;
    for (let i = l.length - 1; i >= 0; i--) {
      const q = l[i];
      q.life -= dt;
      if (q.life <= 0) {
        l.splice(i, 1);
        continue;
      }
      q.vy -= this.gravity * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
    }
    for (let i = 0; i < this.max; i++) {
      const q = l[i];
      this.pos[i * 3] = q ? q.x : 0;
      this.pos[i * 3 + 1] = q ? q.y : -1e4;
      this.pos[i * 3 + 2] = q ? q.z : 0;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

export class IceView {
  readonly group = new THREE.Group();
  private tint: THREE.InstancedMesh | null = null;
  private holes = new Map<number, HoleView>();
  private wrecks: WreckView[] = [];
  private cracks: { mesh: THREE.Mesh; age: number; grow: number }[] = [];
  private crackIdx = 0;
  private seen = { crack: -1, plunge: -1, climb: -1 };
  private spray: Particles;
  private steam: Particles;
  private waterMat = new THREE.MeshLambertMaterial({
    color: 0x0a1822,
    emissive: 0x050d14,
  });
  private rimMat = new THREE.MeshLambertMaterial({ color: 0xdfeaf2 });
  private chunkMat = new THREE.MeshLambertMaterial({
    color: 0xcfe2ee,
    transparent: true,
    opacity: 0.92,
  });
  private chunkGeo = new THREE.BoxGeometry(1, 0.14, 1);
  private holeGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  private steamT = 0;
  private steamRemainingS = 0;
  private creakT = 0;

  get field() {
    return iceField(this.world.features);
  }

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    this.group.name = "lakeIce";
    scene.add(this.group);
    const puff = radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    this.spray = new Particles(260, 0xe8f2fa, 0.14, 0.9, 9.8, puff);
    this.steam = new Particles(120, 0xf4f6f8, 0.5, 0.3, -0.6, puff);
    artMaterial("waterDrops", this.spray.points.material as THREE.PointsMaterial);
    this.group.add(this.spray.points, this.steam.points);
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          map: crackTexture(1000 + i * 7919),
          ...DECAL,
          opacity: 0,
        }),
      );
      m.visible = false;
      m.renderOrder = 3;
      this.group.add(m);
      this.cracks.push({ mesh: m, age: 99, grow: 1 });
    }
    this.buildStatic();
  }

  private buildStatic(): void {
    const field = iceField(this.world.features);
    const spots = field.lakes.flatMap((L) => L.spots.map((s) => ({ s, level: L.lake.level, base: L.base })));
    if (spots.length) {
      const mat = new THREE.MeshBasicMaterial({
        map: radialTexture("rgba(255,255,255,0.55)", "rgba(255,255,255,0)"),
        ...DECAL,
        opacity: 0.75,
      });
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, spots.length);
      const m4 = new THREE.Matrix4(),
        c = new THREE.Color();
      spots.forEach(({ s, level, base }, i) => {
        const d = s.r * 1.9;
        m4.makeScale(d, 1, d).setPosition(s.x, level + 0.05, s.z);
        im.setMatrixAt(i, m4);
        const k = Math.min(1, s.t / base);
        c.setRGB(0.32 + 0.35 * k, 0.42 + 0.33 * k, 0.52 + 0.28 * k);
        im.setColorAt(i, c);
      });
      im.renderOrder = 2;
      im.frustumCulled = false;
      this.tint = im;
      this.group.add(im);
    }
    const dark = new THREE.Color(0x0c1a24);
    const slush = new THREE.Color(0xb9c9d4);
    const jacket = new THREE.Color(0x3d5a2a);
    const bucket = new THREE.Color(0xc23a2a);
    const skin = new THREE.Color(0xe0b090);
    const fur = new THREE.Color(0x5a4030);
    const pants = new THREE.Color(0x22262e);
    const flask = new THREE.Color(0x8a9aa8);
    const holeGeo = new THREE.CircleGeometry(0.11, 12).rotateX(-Math.PI / 2);
    const ringGeo = new THREE.RingGeometry(0.11, 0.32, 14).rotateX(-Math.PI / 2);
    let parts: THREE.BufferGeometry[] = [];
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const place = (geo: THREE.BufferGeometry, color: THREE.Color, m: THREE.Matrix4) => {
      const g = geo.clone().applyMatrix4(m);
      const n = g.getAttribute("position").count;
      const rgb = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) color.toArray(rgb, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
      parts.push(g);
    };
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const at = (x: number, y: number, z: number, rx = 0, yaw = 0) => {
      const rot = new THREE.Matrix4().makeRotationY(yaw);
      const local = m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(euler.set(rx, 0, 0)), one);
      return rot.multiply(local);
    };
    for (const L of field.lakes) {
      const c = L.camp;
      if (!c) continue;
      const y = L.lake.level;
      for (const [hx, hz] of c.holes) {
        place(holeGeo, dark, new THREE.Matrix4().makeTranslation(hx, y + 0.04, hz));
        place(ringGeo, slush, new THREE.Matrix4().makeTranslation(hx, y + 0.035, hz));
      }
      const add = (geo: THREE.BufferGeometry, color: THREE.Color, x: number, yy: number, z: number, rx = 0) => {
        const local = at(x, yy, z, rx, c.yaw);
        place(geo, color, new THREE.Matrix4().makeTranslation(c.x, y, c.z).multiply(local));
      };
      add(new THREE.CylinderGeometry(0.17, 0.14, 0.42, 10), bucket, 0, 0.21, 0);
      add(new THREE.BoxGeometry(0.34, 0.5, 0.26), jacket, 0, 0.72, 0.02, -0.15);
      add(new THREE.BoxGeometry(0.3, 0.14, 0.42), pants, 0, 0.47, -0.16);
      add(new THREE.BoxGeometry(0.12, 0.4, 0.12), pants, -0.09, 0.22, -0.36);
      add(new THREE.BoxGeometry(0.12, 0.4, 0.12), pants, 0.09, 0.22, -0.36);
      add(new THREE.SphereGeometry(0.11, 10, 8), skin, 0, 1.08, -0.04);
      add(new THREE.CylinderGeometry(0.13, 0.13, 0.13, 10), fur, 0, 1.18, -0.03);
      add(new THREE.BoxGeometry(0.1, 0.32, 0.1), jacket, 0.12, 0.72, -0.18, -1.2);
      add(new THREE.CylinderGeometry(0.008, 0.012, 0.45, 5), dark, 0.13, 0.62, -0.48, -1.9);
      add(holeGeo, dark, 0.13, 0.04, -0.75);
      add(ringGeo, slush, 0.13, 0.035, -0.75);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 8), flask, -0.35, 0.14, 0.1);
      const merged = mergeGeometries(parts, false);
      for (const g of parts) g.dispose();
      parts = [];
      if (merged) this.group.add(new THREE.Mesh(merged, material));
    }
  }

  private holeView(h: IceHole): HoleView {
    const g = new THREE.Group();
    g.position.set(h.x, h.level, h.z);
    const water = new THREE.Mesh(this.holeGeo, this.waterMat);
    water.position.y = 0.09;
    water.scale.setScalar(h.r);
    water.renderOrder = 4;
    const rimShape = new THREE.Shape();
    const n = 22;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = h.r * (1.12 + 0.12 * Math.sin(i * 2.7 + h.id));
      if (i) rimShape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else rimShape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    const inner = new THREE.Path();
    for (let i = 0; i <= n; i++) {
      const a = -(i / n) * Math.PI * 2;
      if (i) inner.lineTo(Math.cos(a) * h.r, Math.sin(a) * h.r);
      else inner.moveTo(Math.cos(a) * h.r, Math.sin(a) * h.r);
    }
    rimShape.holes.push(inner);
    const rim = new THREE.Mesh(new THREE.ShapeGeometry(rimShape).rotateX(-Math.PI / 2), this.rimMat);
    rim.position.y = 0.1;
    g.add(water, rim);
    const chunks: THREE.Mesh[] = [];
    const count = h.kind === "vehicle" ? 9 : h.kind === "lead" ? 3 : 6;
    for (let i = 0; i < count; i++) {
      const c = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      const a = i * 2.39 + h.id,
        d = h.r * (0.3 + 0.55 * ((i * 0.618) % 1));
      const s = 0.25 + ((i * 0.37 + h.id * 0.11) % 1) * 0.5 * (h.kind === "vehicle" ? 1.6 : 1);
      c.scale.set(s, 1, s * (0.6 + ((i * 0.73) % 1) * 0.6));
      c.position.set(Math.cos(a) * d, 0.06, Math.sin(a) * d);
      c.rotation.y = a * 3;
      c.userData.ph = a;
      g.add(c);
      chunks.push(c);
    }
    this.group.add(g);
    return { r: h.r, group: g, chunks, rim: rim.geometry };
  }

  private crack(x: number, z: number, hard: number, level: number): void {
    const c = this.cracks[this.crackIdx++ % this.cracks.length];
    c.mesh.position.set(x + (Math.random() - 0.5) * 2.4, level + 0.07, z + (Math.random() - 0.5) * 2.4);
    c.mesh.rotation.y = Math.random() * Math.PI * 2;
    c.grow = 1.4 + hard * 3.2;
    c.age = 0;
    c.mesh.visible = true;
  }

  private splash(x: number, y: number, z: number, n: number, power: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        sp = (0.5 + Math.random()) * power;
      this.spray.emit(
        x + Math.cos(a) * 0.4,
        y + 0.1,
        z + Math.sin(a) * 0.4,
        Math.cos(a) * sp,
        power * (0.6 + Math.random() * 0.9),
        Math.sin(a) * sp,
        0.6 + Math.random() * 0.8,
      );
    }
  }

  update(s: SimState, dt: number, time: number, avatar: THREE.Object3D): void {
    const ice = s.ice;
    const p = s.player;
    const drunk = s.stats.intox > 55;
    if (this.tint) this.tint.visible = !drunk; // drunk: you don't notice the darker ice
    this.spray.update(dt);
    this.steam.update(dt);
    this.fadeCracks(dt);
    if (!ice) return;
    const level = this.levelAt(s);

    this.syncEvents(s, ice, level, drunk);
    this.swimEffects(ice, p, level, dt, time, avatar);
    this.creakAndSteam(ice, p, level, drunk, dt);
    this.syncHoles(s, ice, time);
    this.syncWrecks(s, ice, time, dt);
  }

  private fadeCracks(dt: number): void {
    for (const c of this.cracks) {
      if (!c.mesh.visible) continue;
      c.age += dt;
      const k = Math.min(1, c.age / 0.35);
      c.mesh.scale.setScalar(c.grow * (0.4 + 0.6 * k));
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 1.5) * Math.max(0, 1 - (c.age - 50) / 15);
      if (c.age > 65) c.mesh.visible = false;
    }
  }

  private syncEvents(s: SimState, ice: NonNullable<SimState["ice"]>, level: number, drunk: boolean): void {
    const p = s.player;
    if (this.seen.crack < 0) {
      this.seen = {
        crack: ice.crackSeq,
        plunge: ice.plungeSeq,
        climb: ice.climbSeq,
      };
      if (ice.wet > 0) this.steamRemainingS = SOAKED_STEAM_DURATION_S;
    }
    if (ice.crackSeq !== this.seen.crack) {
      this.seen.crack = ice.crackSeq;
      this.crack(ice.crackX, ice.crackZ, ice.crackHard, level);
      const pos = { x: ice.crackX, y: level + 0.2, z: ice.crackZ };
      const g = (0.45 + ice.crackHard * 0.7) * (drunk ? 0.5 : 1);
      audio.play("treeCrack", pos, {
        pitch: 1.5 + Math.random() * 0.9,
        gain: g,
        ref: 10,
      });
      if (Math.random() < 0.35)
        audio.play("creak", pos, {
          pitch: 0.45 + Math.random() * 0.2,
          gain: g * 0.8,
          ref: 10,
          delay: 0.1,
        });
    }
    if (ice.plungeSeq !== this.seen.plunge) {
      this.seen.plunge = ice.plungeSeq;
      const sw = ice.swim;
      const x = sw?.x ?? p.x,
        z = sw?.z ?? p.z;
      this.splash(x, level, z, ice.plungeHeavy ? 140 : 70, ice.plungeHeavy ? 4.5 : 3);
      audio.play("treeCrack", { x, y: level, z }, { pitch: 0.8, gain: 1.1 });
      audio.play("splash", null, {
        gain: 1.3,
        pitch: ice.plungeHeavy ? 0.6 : 0.9,
      });
      audio.play("groan", null, { delay: 0.3, pitch: 1.9, gain: 0.8 });
      if (ice.plungeHeavy) audio.play("thump", null, { delay: 0.1, gain: 0.9, pitch: 0.6 });
    }
    if (ice.climbSeq !== this.seen.climb) {
      this.seen.climb = ice.climbSeq;
      if (ice.wet > 0) this.steamRemainingS = SOAKED_STEAM_DURATION_S;
      this.splash(p.x, level, p.z, ice.climbOk ? 30 : 25, 2);
      audio.play("splash", null, { gain: 0.7, pitch: 1.2 });
      audio.play("groan", null, {
        delay: 0.2,
        pitch: ice.climbOk ? 1.0 : 1.5,
        gain: 0.7,
      });
    }
  }

  private swimEffects(ice: NonNullable<SimState["ice"]>, p: SimState["player"], level: number, dt: number, time: number, avatar: THREE.Object3D): void {
    this.steamRemainingS = Math.max(0, this.steamRemainingS - dt);
    if (ice.swim) {
      if (Math.random() < dt * 14) this.splash(p.x, level, p.z, 2, 1.2);
      avatar.rotation.z = Math.sin(time * 5.3) * 0.12;
      avatar.rotation.x = Math.sin(time * 3.7) * 0.08;
    }
    if (ice.skim && Math.random() < dt * 60) {
      const a = Math.atan2(p.vx, p.vz);
      this.spray.emit(
        p.x,
        level + 0.1,
        p.z,
        -Math.sin(a) * 2 + (Math.random() - 0.5) * 2,
        2 + Math.random() * 2,
        -Math.cos(a) * 2 + (Math.random() - 0.5) * 2,
        0.8,
      );
    }
  }

  private creakAndSteam(ice: NonNullable<SimState["ice"]>, p: SimState["player"], level: number, drunk: boolean, dt: number): void {
    this.creakT -= dt;
    if (ice.stress > 0.3 && this.creakT <= 0 && !ice.swim) {
      this.creakT = 1.2 + Math.random();
      audio.play("creak", { x: p.x, y: level, z: p.z }, { pitch: 0.35, gain: (drunk ? 0.3 : 0.6) * ice.stress, ref: 8 });
    }
    if (ice.wet > 0 && p.mode !== "inside" && !ice.swim) {
      this.steamT -= dt;
      if (this.steamT <= 0) {
        this.steamT = 0.08;
        if (this.steamRemainingS > 0) {
          this.steam.emit(
            p.x + (Math.random() - 0.5) * 0.4,
            p.y + 0.9 + Math.random() * 0.8,
            p.z + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 0.3,
            0.4,
            (Math.random() - 0.5) * 0.3,
            2.2,
          );
        }
        if (Math.random() < 0.5) this.spray.emit(p.x + (Math.random() - 0.5) * 0.3, p.y + 0.6, p.z + (Math.random() - 0.5) * 0.3, 0, -0.5, 0, 0.5);
      }
    }
  }

  private syncHoles(s: SimState, ice: NonNullable<SimState["ice"]>, time: number): void {
    const live = new Set<number>();
    for (const h of ice.holes) {
      live.add(h.id);
      let v = this.holes.get(h.id);
      if (!v || v.r !== h.r) {
        if (v) this.dropHole(v);
        v = this.holeView(h);
        this.holes.set(h.id, v);
      }
      const age = (s.time - h.t0) / TIME_SCALE; // real seconds, as sim/ice.ts
      (v.group.children[0] as THREE.Mesh).visible = age < 300;
      for (const c of v.chunks) {
        const ph = c.userData.ph as number;
        c.position.y = 0.1 + Math.sin(time * 1.6 + ph) * 0.025;
        c.rotation.x = Math.sin(time * 1.1 + ph) * 0.06;
        c.rotation.z = Math.cos(time * 1.3 + ph) * 0.06;
      }
    }
    for (const [id, v] of this.holes)
      if (!live.has(id)) {
        this.dropHole(v);
        this.holes.delete(id);
      }
  }

  private dropHole(v: HoleView): void {
    v.group.removeFromParent();
    v.rim.dispose();
  }

  private syncWrecks(s: SimState, ice: NonNullable<SimState["ice"]>, time: number, dt: number): void {
    for (let i = this.wrecks.length - 1; i >= 0; i--)
      if (!ice.wrecks.includes(this.wrecks[i].wreck)) {
        disposeModel(this.wrecks[i].model);
        this.wrecks.splice(i, 1);
      }
    for (const w of ice.wrecks) {
      let v = this.wrecks.find((q) => q.wreck === w);
      if (!v) {
        const model = makeVehicleModel(w.kind, w.color);
        if (model.beam) model.beam.visible = false;
        this.group.add(model.root);
        v = { wreck: w, model };
        this.wrecks.push(v);
      }
      const t = Math.max(0, s.time - w.t0) / TIME_SCALE; // real seconds
      const k = Math.min(1, t / 7);
      const e = k * k * (3 - 2 * k);
      const small = w.kind === "snowmobile" || w.kind === "kicksled";
      const r = v.model.root;
      r.rotation.set(0, 0, 0);
      r.rotation.order = "YXZ";
      r.rotation.y = w.yaw;
      r.rotation.x = -e * (small ? 0.9 : 0.75) + Math.sin(time * 1.3) * 0.02 * (1 - k * 0.7);
      r.rotation.z = e * 0.12;
      r.position.set(w.x, w.level - e * (small ? 1.1 : 1.6) + Math.sin(time * 1.7) * 0.03 * (1 - k * 0.7), w.z);
      if (t < 7 && Math.random() < dt * 25) {
        this.spray.emit(w.x + (Math.random() - 0.5) * 2, w.level + 0.05, w.z + (Math.random() - 0.5) * 2, 0, 1 + Math.random(), 0, 0.4);
        if (Math.random() < dt * 4) audio.play("splash", { x: w.x, y: w.level, z: w.z }, { gain: 0.4, pitch: 0.5 + Math.random() * 0.3, ref: 10 });
      }
    }
  }

  private levelAt(s: SimState): number {
    const ice = iceOf(s);
    if (ice.swim) return ice.swim.level;
    const L = (this.world.features.lakes ?? []).find((l) => l.id === ice.lakeId);
    return L ? L.level : this.world.heightAt(ice.crackX, ice.crackZ);
  }

  prompt(s: SimState): string | null {
    const ice = s.ice;
    if (!ice) return null;
    if (ice.rescue) return "";
    const sw = ice.swim;
    if (sw) {
      const n = 10,
        f = Math.min(n, Math.round(sw.grip * n));
      const left = Math.max(0, Math.ceil(SWIM_LIMIT * (sw.ease ?? 1) - sw.t));
      return `IN THE LAKE! Alternate <b>A</b> / <b>D</b> <span style="font-family:monospace">[${"▮".repeat(f)}${"▯".repeat(n - f)}]</span> · arms go numb in ${left} s`;
    }
    if (ice.skim) return "Keep your speed up!";
    if (ice.stress > 0.05 && s.stats.intox <= 55 && s.player.mode !== "inside") return "⚠ <b>Thin ice!</b> Back off the way you came.";
    return null;
  }
}
