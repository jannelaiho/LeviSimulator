/**
 * (bum2) NPCs who smoke, visibly. Render-side only (NPC crowds are per-client, so who is smoking right now can
 * differ between players; the smoker trait itself is fixed per person seed).
 *
 *   isSmoker(body)            fixed per person: ~22 % of adults, more of the party crowd and the forest folk; never kids,
 *                             poliisi, patrol, bouncers, staff (bartenders, lift staff, instructors), animals
 *   smokingPose(body, t)      0 = not smoking now, else 1 / ~2 (mid-drag): sessions of 2.5–5 min with pauses, from the
 *                             person's seed and the render clock (no flicker). (npcsit) can read it for seated people.
 *   smokeOverlay(...)         pedestrians.ts: the left arm (hold / drag to the mouth / ash flick / lower), pose.cig
 *   SmokeFx                   main.ts: glowing tips (additive sprites, bright at night) + pooled exhale / wisp puffs that
 *                             drift with the wind (render/wind.ts sampleWind); capped per quality tier
 */
import * as THREE from "three";
import type { Body, Ctx } from "./common";
import type { Pose, SmokePose } from "./rig";
import { cigTips } from "./smokeTips";
import { sampleWind } from "../render/wind";

const NEVER = new Set(["police", "patrol", "bouncer", "instructor", "liftop", "kid", "bartender", "driver", "reindeer", "bear", "moose", "dog", "game"]);
const MORE = new Set(["partier", "drunk"]);
const FOREST = new Set(["hunter", "herder", "camper"]);

const ids = new WeakMap<Body, number>();
let nextId = 1;
function seedOf(b: Body): number {
  const s = (b as Body & { seed?: number }).seed;
  if (typeof s === "number" && Number.isFinite(s)) return s;
  let id = ids.get(b);
  if (!id) ids.set(b, (id = nextId++ * 7919));
  return id;
}
function hash(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Smokes at all? Fixed per person (seed), whatever the place. */
export function isSmoker(b: Body): boolean {
  if (!b.role || NEVER.has(b.role) || (b.kind !== undefined && b.kind !== "person")) return false;
  const base = MORE.has(b.role) ? 0.45 : FOREST.has(b.role) ? 0.4 : 0.22;
  return hash(seedOf(b) * 3.17 + 0.5) < base;
}

interface Sess {
  /** seconds into the current session, session length, seconds between drags */
  u: number;
  D: number;
  I: number;
  seed: number;
}
const _s: Sess = { u: 0, D: 0, I: 0, seed: 0 };
/**
 * Debug / screenshots (window.__leviSmoke.force): this body smokes now, at session time u (lighting up: u < 1.5) or,
 * with w >= 0, at w seconds into a drag cycle (0.6–1.8 hand at the mouth, ~3 exhale, > 4 holding); flick = ash flick.
 */
export const smokeForce: { b: Body | null; u: number; w: number; flick: boolean } = { b: null, u: 0, w: -1, flick: false };
/** punched / knocked down mid-cigarette: dropped it, no more smoking until the next session */
const dropped = new WeakMap<Body, number>();
function session(b: Body, t: number): Sess | null {
  if (smokeForce.b === b) {
    _s.u = smokeForce.w >= 0 ? 1.5 + smokeForce.w : smokeForce.u;
    _s.D = 200;
    _s.I = 10;
    _s.seed = seedOf(b);
    return _s;
  }
  if (!isSmoker(b)) return null;
  const sd = seedOf(b);
  const P = 300 + 300 * hash(sd + 1.1); // one cigarette every 5–10 min
  const D = 150 + 150 * hash(sd + 2.2); // that lasts 2.5–5 min
  const tt = t + P * hash(sd + 3.3);
  const u = ((tt % P) + P) % P;
  if (u >= D) return null;
  const n = Math.floor(tt / P);
  if (b.fight) dropped.set(b, n); // (fight) a punch / a tumble: the cigarette is gone for this session
  if (dropped.get(b) === n) return null;
  _s.u = u;
  _s.D = D;
  _s.I = 8 + 12 * hash(sd + 4.4); // a drag every 8–20 s
  _s.seed = sd;
  return _s;
}

/** 0 = not smoking right now, 1 = cigarette in hand, ~2 = drawing on it (for (npcsit) seated people, the bum prompt). */
export function smokingPose(b: Body, t: number): number {
  const s = session(b, t);
  if (!s) return 0;
  if (s.u > s.D - 0.6) return 0; // dropped
  const w = (s.u - 1.5) % s.I;
  return s.u < 1.5 ? 1.6 : w > 0.6 && w < 1.8 ? 2.2 : 1;
}

/** render clock of the last overlay (the bum prompt asks "smoking right now?" with it) */
export const smokeClock = { t: 0 };
/** visible cigarettes this frame / the cap (per quality tier: SmokeFx sets it) */
export const smokeBudget = { cap: 8, used: 0 };
const ss = (k: number) => k * k * (3 - 2 * k);

/**
 * pedestrians.ts, after the body pose: a smoker in a session holds a cigarette in the left hand and smokes it.
 * Only near the camera (full detail) and within the tier's cap. Returns true when it changed the pose.
 */
export function smokeOverlay(b: Body, pose: Pose, c: Ctx, lod: number): boolean {
  smokeClock.t = c.time;
  if (lod > 0) return false;
  const s = session(b, c.time); // (also notes a punch: the cigarette is dropped for the rest of the session)
  if (!s || b.fight || s.u > s.D - 0.6) return false;
  if ((b.x - c.cam.x) ** 2 + (b.z - c.cam.z) ** 2 > 32 * 32 || smokeBudget.used >= smokeBudget.cap) return false;
  smokeBudget.used++;
  let k = 0,
    level = 1,
    puff = 0,
    flick = 0;
  if (s.u < 1.5) {
    // lighting up: hand to the mouth, the tip flares
    k = ss(Math.min(1, s.u / 0.5));
    level = 1.8;
  } else if (s.u > s.D - 1.6) {
    // last drag done: the arm drops and the butt goes (into the snow / the bin)
    k = 0;
    flick = Math.min(1, (s.u - (s.D - 1.6)) / 0.5);
  } else {
    const w = (s.u - 1.5) % s.I;
    if (w < 0.6) k = ss(w / 0.6);
    else if (w < 1.8) {
      k = 1;
      level = 2.2; // the draw
    } else if (w < 2.4) k = 1 - ss((w - 1.8) / 0.6);
    if (w > 2.2 && w < 3.8) puff = 1 - Math.abs(w - 3) / 0.8;
    // ash flick halfway to the next drag, now and then
    const n = Math.floor((s.u - 1.5) / s.I);
    if (smokeForce.b === b ? smokeForce.flick : hash(s.seed + n * 0.37) < 0.35) {
      const f = smokeForce.b === b && smokeForce.flick ? (c.time * 0.8) % 0.35 : w - s.I * 0.5;
      if (f > 0 && f < 0.35) flick = Math.sin((f / 0.35) * Math.PI);
    }
  }
  // left arm: held at the chest (forearm up) ↔ at the mouth
  const busyR = pose.cup || pose.phone;
  pose.shL = 0.18 + (0.86 - 0.18) * k; // (bum2) staged shots: 0.62 stopped at the chin
  pose.elbowL = 1.3 + (2.45 - 1.3) * k - flick * 0.25;
  pose.armOutL = 0.14 + (-0.4 - 0.14) * k;
  pose.twistL = 0.15 + 0.45 * k;
  pose.headPitch -= 0.06 * k;
  if (!busyR) pose.headYaw *= 1 - 0.5 * k;
  (pose as SmokePose).cig = level;
  (pose as SmokePose).cigPuff = Math.max(0, puff);
  return true;
}

// ---------------------------------------------------------------------------------------------------- renderer

function puffTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(232,232,238,0.85)");
  gr.addColorStop(1, "rgba(232,232,238,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,230,180,1)");
  gr.addColorStop(0.25, "rgba(255,120,30,0.9)");
  gr.addColorStop(1, "rgba(255,60,0,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Puff {
  s: THREE.Sprite;
  m: THREE.SpriteMaterial;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  op: number;
}

const CAP = { low: 4, medium: 8, high: 12 } as const;
const PUFFS = 64;

export class SmokeFx {
  readonly group = new THREE.Group();
  private glows: THREE.Sprite[] = [];
  private puffs: Puff[] = [];
  private free: Puff[] = [];
  private wispT = new Float32Array(32);

  constructor(scene: THREE.Scene) {
    this.group.name = "npc-smoke";
    scene.add(this.group);
    const gt = glowTexture();
    const gm = new THREE.SpriteMaterial({
      map: gt,
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    for (let i = 0; i < 32; i++) {
      const s = new THREE.Sprite(gm);
      s.visible = false;
      s.renderOrder = 3;
      this.glows.push(s);
      this.group.add(s);
    }
    const pt = puffTexture();
    for (let i = 0; i < PUFFS; i++) {
      const m = new THREE.SpriteMaterial({ map: pt, transparent: true, depthWrite: false, opacity: 0 });
      const s = new THREE.Sprite(m);
      s.visible = false;
      this.group.add(s);
      this.free.push({ s, m, v: new THREE.Vector3(), age: 0, life: 1, size: 0.1, op: 0.3 });
    }
  }

  private spawn(x: number, y: number, z: number, size: number, op: number, life: number, vx: number, vy: number, vz: number): void {
    const q = this.free.pop();
    if (!q) return;
    q.s.position.set(x, y, z);
    q.v.set(vx, vy, vz);
    q.age = 0;
    q.life = life;
    q.size = size;
    q.op = op;
    q.s.visible = true;
    this.puffs.push(q);
  }

  /** once per frame after the crowds were drawn: tips, puffs; resets the per-frame budget. night 0..1 */
  update(dt: number, night: number, tier: "low" | "medium" | "high", paused: boolean): void {
    smokeBudget.cap = CAP[tier] ?? 8;
    smokeBudget.used = 0;
    const d = cigTips.d;
    const n = cigTips.n;
    cigTips.n = 0;
    let w = { dx: 1, dz: 0, speed: 0 };
    try {
      w = sampleWind();
    } catch {
      /* no weather yet */
    }
    const drift = Math.min(1.6, w.speed * 0.25);
    for (let i = 0; i < this.glows.length; i++) {
      const g = this.glows[i];
      if (i >= n) {
        g.visible = false;
        continue;
      }
      const o = i * 8;
      const lv = d[o + 3];
      g.visible = true;
      g.position.set(d[o], d[o + 1], d[o + 2]);
      const sz = (0.022 + 0.014 * (lv - 1)) * (1 + 1.2 * night) * (0.9 + 0.1 * Math.sin(performance.now() * 0.011 + i));
      g.scale.set(sz, sz, 1);
      if (paused || dt <= 0) continue;
      // a thin wisp off the tip now and then, the exhale from the mouth
      this.wispT[i] -= dt;
      if (this.wispT[i] <= 0) {
        this.wispT[i] = 0.5 + Math.random() * 0.5;
        this.spawn(d[o], d[o + 1] + 0.02, d[o + 2], 0.05, 0.22, 1.6, w.dx * drift * 0.5, 0.22, w.dz * drift * 0.5);
      }
      const pf = d[o + 7];
      if (pf > 0.15 && Math.random() < dt * 14 * pf) {
        // breathed out forward-ish (mouth minus tip is roughly "in front"), then the wind takes it
        const fx = d[o + 4] - d[o],
          fz = d[o + 6] - d[o + 2];
        const fl = Math.hypot(fx, fz) || 1;
        this.spawn(
          d[o + 4],
          d[o + 5],
          d[o + 6],
          0.08,
          0.3,
          1.8 + Math.random(),
          (-fx / fl) * 0.25 + w.dx * drift + (Math.random() - 0.5) * 0.2,
          0.08 + Math.random() * 0.1,
          (-fz / fl) * 0.25 + w.dz * drift + (Math.random() - 0.5) * 0.2,
        );
      }
    }
    if (paused) return;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const q = this.puffs[i];
      q.age += dt;
      const k = q.age / q.life;
      if (k >= 1) {
        q.s.visible = false;
        this.puffs.splice(i, 1);
        this.free.push(q);
        continue;
      }
      q.s.position.addScaledVector(q.v, dt);
      q.v.multiplyScalar(1 - dt * 0.8);
      const sz = q.size * (1 + k * 3);
      q.s.scale.set(sz, sz, 1);
      q.m.opacity = q.op * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
    }
  }
}
