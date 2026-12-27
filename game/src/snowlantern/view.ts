import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import type { LightSource } from "../world/lights";
import { BALL_R, BALLS, BASE_RING_R, BUILT, CANDLE_Y, HEIGHT, type Lantern, MAX_SHOWN, RINGS, ballAt, isBuilt } from "./rules";

const LOW = { reachM: 70, ballDetail: 0 };
const FULL = { reachM: 150, ballDetail: 1 };
const REFRESH_S = 0.5;
const GROW_S = 0.35;
const POOL_M = 3.2;
const SUNK_M = 0.02;
const GLOW_BY_DAY = 0.3;
const CANDLE = { color: "#ff9c4a", power: 2.5, reachM: 4.5 };
const NOWHERE_Y = -9999;
const GOLDEN_ANGLE = 2.399;

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _turn = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _at = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _normal = new THREE.Vector3();
const _ball = { x: 0, y: 0, z: 0 };
const _light = new THREE.Color();

function coloured(geo: THREE.BufferGeometry, paint: (y: number, out: THREE.Color) => void): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const p = g.getAttribute("position");
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    paint(p.getY(i), c);
    c.toArray(colors, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Few triangles but the normals of a ball, so it shades round. */
function roundBall(detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute("uv");
  g.setAttribute("normal", g.getAttribute("position").clone());
  return g;
}

/** The candle's light on the inner sides of the snowballs, seen through the gaps between them, and the flame itself. */
function candleLight(): THREE.BufferGeometry {
  const through = coloured(new THREE.CylinderGeometry(0.035, BASE_RING_R - 0.03, HEIGHT - 0.1, 9, 4, true).translate(0, (HEIGHT - 0.1) / 2, 0), (y, out) => {
    const k = Math.max(0, 1 - Math.abs(y - CANDLE_Y) / 0.62);
    out.set("#ffab52").multiplyScalar(k * (0.4 + 0.6 * k));
  });
  const flame = coloured(new THREE.ConeGeometry(0.022, 0.09, 5).translate(0, CANDLE_Y, 0), (_y, out) => void out.set("#ffd890"));
  return mergeGeometries([through, flame]);
}

function poolTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,160,76,0.6)");
  gr.addColorStop(0.25, "rgba(255,138,56,0.3)");
  gr.addColorStop(0.6, "rgba(255,112,42,0.08)");
  gr.addColorStop(1, "rgba(255,110,40,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface LanternGround {
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
}

export class LanternView {
  readonly group = new THREE.Group();
  /** The one real light, lent to the lit lantern nearest the eye. */
  readonly light: LightSource = {
    x: 0,
    y: NOWHERE_Y,
    z: 0,
    color: new THREE.Color(CANDLE.color),
    intensity: 0,
    distance: CANDLE.reachM,
    flicker: true,
    ownPower: true,
  };
  private readonly balls: THREE.InstancedMesh;
  private readonly candles: THREE.InstancedMesh;
  private readonly pools: THREE.InstancedMesh;
  private readonly phase = new Float32Array(MAX_SHOWN);
  private readonly ballShapes = [roundBall(LOW.ballDetail), roundBall(FULL.ballDetail)] as const;
  private seen = -1;
  private wait = 0;
  private growing = false;

  constructor(private readonly ground: LanternGround) {
    this.group.name = "snow-lanterns";
    const snow = artMaterial("things", new THREE.MeshLambertMaterial({ color: "#f4f8fc", emissive: "#4d5a70" }));
    const lit = artMaterial(
      "sparks",
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    const onSnow = artMaterial(
      "lampPools",
      new THREE.MeshBasicMaterial({
        map: poolTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.balls = this.mesh(this.ballShapes[1], snow, "snow-lantern-balls", MAX_SHOWN * BALLS, 0, false);
    this.candles = this.mesh(candleLight(), lit, "snow-lantern-candles", MAX_SHOWN, 4, true);
    this.pools = this.mesh(new THREE.PlaneGeometry(POOL_M, POOL_M).rotateX(-Math.PI / 2), onSnow, "snow-lantern-pools", MAX_SHOWN, 3, true);
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, name: string, cap: number, order: number, tinted: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tinted) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.renderOrder = order;
    m.name = name;
    this.group.add(m);
    return m;
  }

  get shown(): { balls: number; lit: number } {
    return { balls: this.balls.count, lit: this.candles.count };
  }

  update(list: readonly Lantern[], version: number, dt: number, time: number, night: number, eye: THREE.Vector3): void {
    this.wait -= dt;
    if (version !== this.seen || this.growing || this.wait <= 0) {
      this.seen = version;
      this.wait = REFRESH_S;
      this.lay(list, eye, night);
    }
    const n = this.candles.count;
    if (!n) return;
    const inside = GLOW_BY_DAY + (1 - GLOW_BY_DAY) * night;
    for (let i = 0; i < n; i++) {
      const p = this.phase[i];
      const flicker = 0.9 + 0.07 * Math.sin(time * 6.1 + p) + 0.03 * Math.sin(time * 15.7 + p * 2.3);
      this.candles.setColorAt(i, _light.setScalar(inside * flicker));
      this.pools.setColorAt(i, _light.setScalar(night * flicker));
    }
    (this.candles.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
    (this.pools.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  private lay(list: readonly Lantern[], eye: THREE.Vector3, night: number): void {
    const low = quality.tier === "low";
    const reach2 = (low ? LOW : FULL).reachM ** 2;
    this.balls.geometry = this.ballShapes[low ? 0 : 1];
    let balls = 0;
    let lit = 0;
    let nearest2 = Number.POSITIVE_INFINITY;
    this.growing = false;
    this.light.y = NOWHERE_Y;
    this.light.intensity = 0;
    let laid = 0;
    for (const l of list) {
      const d2 = (l.x - eye.x) ** 2 + (l.z - eye.z) ** 2;
      if (d2 > reach2) continue;
      if (laid++ === MAX_SHOWN) break;
      const turn = (l.sid * GOLDEN_ANGLE) % (Math.PI * 2);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const grow = Math.min(1, l.ringAgeS / GROW_S);
      if (grow < 1) this.growing = true;
      const rows = Math.min(l.stage, BUILT);
      for (let row = 0; row < rows; row++) {
        const fresh = row === rows - 1 ? grow * grow * (3 - 2 * grow) : 1;
        for (let i = 0; i < RINGS[row]; i++) {
          ballAt(row, i, _ball);
          const r = BALL_R * (0.92 + 0.2 * hash01(row, i, l.sid % 89)) * fresh;
          _m.makeScale(r, r * 0.94, r).setPosition(l.x + _ball.x * cos - _ball.z * sin, l.y - SUNK_M + _ball.y, l.z + _ball.x * sin + _ball.z * cos);
          this.balls.setMatrixAt(balls++, _m);
        }
      }
      if (!l.lit || !isBuilt(l)) continue;
      this.phase[lit] = (l.sid % 97) * 0.7;
      this.candles.setMatrixAt(lit, _m.compose(_at.set(l.x, l.y - SUNK_M, l.z), _turn.setFromAxisAngle(UP, turn), _one));
      _tilt.setFromUnitVectors(UP, this.ground.normalAt(l.x, l.z, _normal));
      this.pools.setMatrixAt(lit++, _m.compose(_at.set(l.x, l.y + 0.06, l.z), _tilt, _one));
      if (d2 < nearest2) {
        nearest2 = d2;
        this.light.x = l.x;
        this.light.y = l.y + CANDLE_Y + 0.1;
        this.light.z = l.z;
        this.light.intensity = CANDLE.power * night;
      }
    }
    LanternView.publish(this.balls, balls);
    LanternView.publish(this.candles, lit);
    LanternView.publish(this.pools, lit);
  }

  private static publish(m: THREE.InstancedMesh, count: number): void {
    m.count = count;
    m.visible = count > 0;
    m.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.light.y = NOWHERE_Y;
    this.light.intensity = 0;
    for (const shape of this.ballShapes) shape.dispose();
    for (const m of [this.balls, this.candles, this.pools]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    (this.pools.material as THREE.MeshBasicMaterial).map?.dispose();
  }
}
