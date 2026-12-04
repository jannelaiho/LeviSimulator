// The intro's "sets": each scene is a group of props placed at a real Levi location, animated as a pure
// function of scene time t, plus named camera views. Shots (timeline.ts) pick a scene + view per panel.
import * as THREE from "three";
import type { Pt, World } from "../types";
import { BEAT } from "./audio";
import {
  GroundPath,
  chasePos,
  clamp01,
  easeInOut,
  easeOut,
  lerp,
  lookFrom,
  placeOnGround,
  smooth,
  spline,
} from "./camera";
import { GRADE_DEFAULT, type Grade } from "./compositor";
import { Particles, type EmitterSample } from "./particles";
import {
  beam,
  buildCharacter,
  buildGondolaCabin,
  buildKicker,
  buildPlane,
  buildReindeer,
  buildSaunaHut,
  buildSnowbank,
  buildStringLights,
  buildVan,
  dancePose,
  resetPose,
  skiPose,
  textTexture,
  walkPose,
  type Character,
} from "./props";

export type View = (t: number, cam: THREE.PerspectiveCamera) => void;

export interface IntroScene {
  id: string;
  group: THREE.Group;
  tod: number; // world time of day for this set
  grade: Grade;
  particles: Particles[];
  update(t: number): void;
  views: Record<string, View>;
  /** Configure the shared light rig for this panel. */
  light(rig: LightRig, t: number, cam: THREE.PerspectiveCamera): void;
}

/** A fixed set of lights (constant count avoids shader recompiles between panels). */
export class LightRig {
  readonly group = new THREE.Group();
  readonly key = new THREE.PointLight(0xffffff, 0, 30, 1.6);
  readonly fill = new THREE.PointLight(0xffffff, 0, 30, 1.6);
  readonly accent = new THREE.PointLight(0xffffff, 0, 30, 1.6);
  constructor() {
    this.group.add(this.key, this.fill, this.accent);
  }
  reset(): void {
    for (const l of [this.key, this.fill, this.accent]) l.intensity = 0;
  }
  set(l: THREE.PointLight, pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, dist = 30): void {
    l.position.copy(pos);
    l.color.set(color);
    l.intensity = intensity;
    l.distance = dist;
  }
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const grade = (g: Partial<Grade>): Grade => ({ ...GRADE_DEFAULT, ...g });

// ---------------------------------------------------------------- data helpers

function findLift(world: World, name: string, type: string) {
  return (
    world.features.lifts.find((l) => l.name === name) ??
    world.features.lifts.find((l) => l.type === type) ??
    world.features.lifts[0]
  );
}

function roadPts(world: World, id: string, fallback: Pt[]): Pt[] {
  return world.features.roads.find((r) => r.id === id)?.points ?? fallback;
}

/** A downhill piste centreline ordered top → bottom. */
function pistePts(world: World, id: string, near: Pt): Pt[] {
  let p = world.features.pistes.find((q) => q.id === id && !q.area);
  if (!p) {
    let bd = Infinity;
    for (const q of world.features.pistes) {
      if (q.type !== "downhill" || q.area || q.points.length < 4) continue;
      const d = Math.hypot(q.points[0][0] - near[0], q.points[0][1] - near[1]);
      if (d < bd) {
        bd = d;
        p = q;
      }
    }
  }
  const pts = p ? p.points.slice() : [near, [near[0] - 100, near[1] - 300] as Pt];
  const a = pts[0], b = pts[pts.length - 1];
  if (world.heightAt(a[0], a[1]) < world.heightAt(b[0], b[1])) pts.reverse();
  return pts;
}

/** Densify + smooth a polyline (Chaikin) so carving paths don't kink at vertices. */
function smoothPts(pts: Pt[], iters = 2): Pt[] {
  let p = pts;
  for (let k = 0; k < iters; k++) {
    const out: Pt[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, z0] = p[i], [x1, z1] = p[i + 1];
      out.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/** 3D polyline with arc length (for lift cables). */
class Path3 {
  cum: number[] = [0];
  length: number;
  constructor(readonly pts: THREE.Vector3[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.length = this.cum[this.cum.length - 1];
  }
  at(s: number, out: THREE.Vector3): THREE.Vector3 {
    s = Math.min(this.length, Math.max(0, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const u = (s - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1);
    return out.copy(this.pts[i - 1]).lerp(this.pts[i], u);
  }
}

const right = (h: number) => V(-Math.cos(h), 0, Math.sin(h));
const fwd = (h: number) => V(Math.sin(h), 0, Math.cos(h));

function exhaust(): Particles {
  return new Particles({ count: 60, life: 1.4, size: 0.5, color: "#dfe6f0", opacity: 0.35, spread: 0.5, gravity: 0.8, drag: 1.2, grow: 4 });
}

// ---------------------------------------------------------------- 1. plane over the forest

function planeScene(world: World): IntroScene {
  const group = new THREE.Group();
  const plane = buildPlane();
  group.add(plane.group);
  const A = new THREE.Vector2(-300, -3050), B = new THREE.Vector2(-20, -2250);
  const dur = 12 * BEAT;
  const ya = world.heightAt(A.x, A.y) + 140, yb = world.heightAt(B.x, B.y) + 55;
  const heading = Math.atan2(B.x - A.x, B.y - A.y);
  const pos = (t: number, out: THREE.Vector3) => {
    const u = t / dur;
    out.set(lerp(A.x, B.x, u), lerp(ya, yb, u), lerp(A.y, B.y, u));
    out.y = Math.max(out.y, world.heightAt(out.x, out.z) + 35);
    return out;
  };
  const p = V(), tgt = V(), cp = V();
  const passT = 9.2 * BEAT;
  const passPos = pos(passT, V());
  const camGround = passPos.clone().addScaledVector(right(heading), 8);
  return {
    id: "plane",
    group,
    tod: 14.7,
    grade: grade({ tint: [0.88, 0.98, 1.15], sat: 1.25, shadow: [-0.3, 0.2, 1.0], high: [0.6, 0.6, 0.9] }),
    particles: [],
    update(t) {
      pos(t, plane.group.position);
      plane.group.rotation.set(0.07, heading, Math.sin(t * 0.9) * 0.07, "YXZ");
      for (const pr of plane.props) pr.rotation.z = t * 45;
      plane.strobe.visible = t % 1.1 < 0.07;
    },
    views: {
      chase(t, cam) {
        pos(t, p);
        chasePos(cp, p, heading + Math.sin(t * 0.5) * 0.15, 40 - t * 2, 7 + t * 0.8, 15);
        tgt.copy(p).addScaledVector(fwd(heading), 30);
        tgt.y -= 6;
        lookFrom(world, cam, cp, tgt, 44, -0.06);
      },
      flyover(t, cam) {
        pos(t, p);
        cp.copy(camGround);
        cp.y = world.heightAt(cp.x, cp.z) + 1.7;
        tgt.copy(p);
        tgt.y -= 2;
        lookFrom(world, cam, cp, tgt, 64, 0.08);
      },
    },
    light(rig, t) {
      pos(t, p);
      rig.set(rig.key, p.clone().add(V(0, 12, 0)), "#cfe0ff", 900, 60);
    },
  };
}

// ---------------------------------------------------------------- 2. taxi van scenes

interface VanState {
  s: number;
  braking: number; // 0..1
}

function placeVan(world: World, van: ReturnType<typeof buildVan>, path: GroundPath, st: VanState, lateral = 1.9) {
  const p2 = new THREE.Vector2();
  path.at(st.s, p2);
  const h = path.heading(st.s, 5);
  const r = right(h);
  placeOnGround(world, van.group, p2.x + r.x * lateral, p2.y + r.z * lateral, h, 4.5);
  for (const w of van.wheels) w.rotation.x = st.s / 0.38;
  van.body.rotation.x = st.braking * 0.07;
  van.brakeMat.color.set(st.braking > 0.05 ? "#ff1a1a" : "#7a1010");
}

function vanExhaust(van: ReturnType<typeof buildVan>) {
  const ps = exhaust();
  const local = V(0.6, 0.45, -2.6);
  return {
    ps,
    emit(_t: number, out: EmitterSample) {
      out.pos.copy(local);
      van.group.localToWorld(out.pos);
      out.vel.set(0, 0.4, 0);
      out.rate = 0.8;
    },
  };
}

function drivebyScene(world: World): IntroScene {
  const group = new THREE.Group();
  const van = buildVan();
  group.add(van.group);
  const path = new GroundPath(GroundPath.slice(roadPts(world, "r10743837", [[-1414, -2460], [-1492, -2235]]), [-1414.3, -2460.8], [-1492.5, -2235.6]));
  const st: VanState = { s: 0, braking: 0 };
  const ex = vanExhaust(van);
  group.add(ex.ps.points);
  const p2 = new THREE.Vector2();
  const camS = Math.min(path.length - 5, 78);
  const camH = path.heading(camS);
  path.at(camS, p2);
  const camPos = V(p2.x, 0, p2.y).addScaledVector(right(camH), 8);
  camPos.y = world.heightAt(camPos.x, camPos.z) + 0.9;
  const tgt = V();
  return {
    id: "driveby",
    group,
    tod: 15.4,
    grade: grade({}),
    particles: [ex.ps],
    update(t) {
      st.s = 18 + 22 * t;
      placeVan(world, van, path, st);
      ex.ps.update(t, ex.emit);
    },
    views: {
      roadside(t, cam) {
        tgt.copy(van.group.position);
        tgt.y += 1.3;
        tgt.lerp(camPos.clone().addScaledVector(fwd(camH), -30), 0.15);
        lookFrom(world, cam, camPos, tgt, 40 + t * 3, 0.04);
      },
    },
    light(rig) {
      rig.set(rig.key, van.group.position.clone().add(V(0, 5, 0)), "#ffd9a0", 260, 25);
    },
  };
}

function reindeerScene(world: World): IntroScene {
  const group = new THREE.Group();
  const van = buildVan();
  const deer = buildReindeer();
  group.add(van.group, deer.group);
  const path = new GroundPath(
    GroundPath.slice(roadPts(world, "r50918622", [[-1470, -2050], [-1508, -1931]]), [-1470.6, -2049.7], [-1508.4, -1931.2]),
  );
  const v0 = 17, tb = 0.9, dec = 12.5;
  const tStop = tb + v0 / dec;
  const sAt = (t: number) => (t < tb ? v0 * t : t < tStop ? v0 * tb + v0 * (t - tb) - 0.5 * dec * (t - tb) ** 2 : v0 * tb + (v0 * v0) / (2 * dec));
  const sStop = sAt(99);
  const sDeer = sStop + 6.2;
  const st: VanState = { s: 0, braking: 0 };
  const p2 = new THREE.Vector2();
  const hD = path.heading(sDeer);
  path.at(sDeer, p2);
  const deerBase = V(p2.x, 0, p2.y);
  const ex = vanExhaust(van);
  group.add(ex.ps.points);
  const cp = V(), tgt = V();
  return {
    id: "reindeer",
    group,
    tod: 15.6,
    grade: grade({}),
    particles: [ex.ps],
    update(t) {
      st.s = sAt(t);
      st.braking = t > tb && t < tStop + 0.25 ? 1 : 0;
      placeVan(world, van, path, st);
      if (t > tStop && t < tStop + 0.3) van.body.rotation.x = -0.05 * Math.sin(((t - tStop) / 0.3) * Math.PI);
      // reindeer: walks in from the right, stops on the centre line, stares at the van, then at us
      const walkU = clamp01(t / 1.5);
      const lat = lerp(7, 0.6, easeOut(walkU));
      const r = right(hD);
      const x = deerBase.x + r.x * lat, z = deerBase.z + r.z * lat;
      placeOnGround(world, deer.group, x, z, hD - Math.PI / 2, 1.4);
      const walking = walkU < 1;
      deer.legs.forEach((l, i) => (l.rotation.x = walking ? Math.sin(t * 9 + (i % 2) * Math.PI + (i > 1 ? 1 : 0)) * 0.45 : 0));
      // head: forward → toward van → toward camera
      let yaw = 0;
      if (t > 1.0) yaw = lerp(0, -1.4, smooth((t - 1.0) / 0.3));
      if (t > tStop + 0.35) yaw = lerp(-1.4, 0.9, smooth((t - tStop - 0.35) / 0.25));
      deer.head.rotation.set(0, yaw, t > tStop + 0.8 ? Math.sin((t - tStop) * 3) * 0.12 : 0);
      ex.ps.update(t, ex.emit);
    },
    views: {
      front(t, cam) {
        const ph = new THREE.Vector2();
        path.at(sDeer + 8.5, ph);
        const h = path.heading(sDeer + 8.5);
        cp.set(ph.x, 0, ph.y).addScaledVector(right(h), -2.6);
        cp.y = world.heightAt(cp.x, cp.z) + 1.05 - t * 0.05;
        path.at(sDeer - 6, ph);
        tgt.set(ph.x, world.heightAt(ph.x, ph.y) + 1.4, ph.y);
        lookFrom(world, cam, cp, tgt, 42 - t * 1.5);
      },
    },
    light(rig) {
      rig.set(rig.key, deerBase.clone().add(V(0, world.heightAt(deerBase.x, deerBase.z) + 4, 0)), "#fff0d0", 35, 14);
      rig.set(rig.fill, van.group.position.clone().add(V(0, 4, 0)), "#ffd9a0", 50, 16);
    },
  };
}

// The arrival at the hotel + stepping out (freeze-frame happens on this scene).
export const ARRIVE_T = 8 * BEAT; // van stops here (scene time)
export const STEP_T = 4 * BEAT; // stepping out duration until freeze

function arrivalScene(world: World): IntroScene & { freezeT: number } {
  const group = new THREE.Group();
  const van = buildVan();
  group.add(van.group);
  const hero = buildCharacter({ jacket: "#ff3b8d", pants: "#1d2b6b", beanie: "#ffd400", backpack: true, skiBag: true, goggles: true });
  van.group.add(hero.group);
  const path = new GroundPath(roadPts(world, "r31763939", [[-1523, -1902], [-1476, -1823]]));
  const sEnd = path.length - 7;
  const v0 = 15, Td = ARRIVE_T - 0.15;
  const dist = (v0 * Td) / 2;
  const sAt = (t: number) => sEnd - dist + (t < Td ? v0 * t - (v0 / (2 * Td)) * t * t : dist);
  const st: VanState = { s: 0, braking: 0 };
  const ex = vanExhaust(van);
  group.add(ex.ps.points);
  const cp = V(), tgt = V(), tmp = V();
  const freezeT = ARRIVE_T + STEP_T;
  const local = (x: number, y: number, z: number, out: THREE.Vector3) => van.group.localToWorld(out.set(x, y, z));
  const heroAt = (t: number) => {
    const u = t - ARRIVE_T;
    resetPose(hero);
    if (u < 0) {
      hero.group.visible = false;
      return;
    }
    hero.group.visible = true;
    hero.group.rotation.set(0, 0, 0);
    if (u < 0.35) {
      // hop out of the side door
      const k = u / 0.35;
      hero.group.position.set(lerp(-0.9, -2.1, k), 0.45 * (1 - k) + Math.sin(k * Math.PI) * 0.35, lerp(0.2, 0.5, k));
      hero.group.rotation.y = -Math.PI / 2;
      hero.armL.rotation.z = 0.6;
      hero.armR.rotation.z = -0.6;
    } else if (u < 1.25) {
      const k = (u - 0.35) / 0.9;
      hero.group.position.set(lerp(-2.1, -3.2, k), 0, lerp(0.5, 1.9, k));
      hero.group.rotation.y = lerp(-Math.PI / 2, -0.9, k);
      walkPose(hero, u * 11, 1 - k * 0.3);
    } else {
      // the pose: "I have arrived."
      const k = smooth((u - 1.25) / 0.25);
      hero.group.position.set(-3.2, 0, 1.9);
      hero.group.rotation.y = lerp(-0.9, -1.05, k);
      hero.armR.rotation.set(0, 0, lerp(0, -2.75, k));
      hero.armL.rotation.set(lerp(0, -0.4, k), 0, lerp(0, 1.0, k));
      hero.torso.rotation.z = lerp(0, 0.12, k);
      hero.head.rotation.set(lerp(0, -0.15, k), lerp(0, -0.25, k), lerp(0, -0.18, k));
      hero.legL.rotation.z = lerp(0, 0.18, k);
      hero.legR.rotation.z = lerp(0, -0.12, k);
    }
  };
  return {
    id: "arrival",
    group,
    freezeT,
    tod: 15.6,
    grade: grade({ high: [1, 0.6, 0.2] }),
    particles: [ex.ps],
    update(t) {
      st.s = sAt(t);
      st.braking = t > Td - 1.2 && t < Td + 0.4 ? 1 : 0;
      placeVan(world, van, path, st, 1.6);
      van.door.position.z = t > ARRIVE_T - 0.1 ? 0.2 - Math.min(1.1, (t - ARRIVE_T + 0.1) * 6) : 0.2;
      heroAt(t);
      ex.ps.update(t, ex.emit);
    },
    views: {
      drive(t, cam) {
        const u = smooth(t / ARRIVE_T);
        // over the shoulder → crane round to the passenger side
        const h = van.group.rotation.y;
        chasePos(cp, van.group.position, h, 10, 3.2, 1.5);
        local(-7.5, 3.5, 7, tmp);
        cp.lerp(tmp, easeInOut(u));
        tgt.copy(van.group.position).addScaledVector(fwd(h), lerp(8, 0, u));
        tgt.y += lerp(1.4, 1.2, u);
        lookFrom(world, cam, cp, tgt, 48, lerp(-0.04, 0.03, u));
      },
      stepout(t, cam) {
        const u = clamp01((t - ARRIVE_T) / STEP_T);
        local(lerp(-7.6, -6.6, easeOut(u)), lerp(1.35, 1.15, u), lerp(5.6, 4.9, easeOut(u)), cp);
        local(-3.0, 1.15, 1.6, tgt);
        lookFrom(world, cam, cp, tgt, 42, 0.07);
      },
    },
    light(rig, _t, cam) {
      rig.set(rig.key, cam.position.clone().add(V(0, 2.5, 0)), "#ffe2c0", 70, 25);
      local(-1.5, 4, -3, tmp);
      rig.set(rig.fill, tmp, "#7ad8ff", 60, 20);
    },
  };
}

// ---------------------------------------------------------------- 3. montage sets

function gondolaScene(world: World): IntroScene {
  const group = new THREE.Group();
  const lift = findLift(world, "Express gondoli", "gondola");
  const path = new Path3(world.liftPath(lift));
  const cabin = buildGondolaCabin();
  group.add(cabin);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  hero.group.position.set(0.3, -4.5, 0.2);
  cabin.add(hero.group);
  const buddy = buildCharacter({ jacket: "#1fc2ff", beanie: "#ff4a1a" });
  buddy.group.position.set(-0.5, -4.5, -0.4);
  cabin.add(buddy.group);
  const p = V(), q = V(), cp = V(), tgt = V();
  const s0 = path.length * 0.38;
  let heading = 0;
  return {
    id: "gondola",
    group,
    tod: 11.6,
    grade: grade({ tint: [1.03, 1.0, 0.98] }),
    particles: [],
    update(t) {
      const s = s0 + 11 * t;
      path.at(s, p);
      path.at(s + 3, q);
      heading = Math.atan2(q.x - p.x, q.z - p.z);
      cabin.position.copy(p);
      cabin.rotation.set(0, heading, Math.sin(t * 2.2) * 0.04);
      hero.group.rotation.y = -Math.PI / 2 - 0.5; // looking out at the camera side
      hero.armR.rotation.z = -2.6 + Math.sin(t * 12) * 0.4; // waving
      hero.head.rotation.y = 0.2;
      buddy.group.rotation.y = -Math.PI / 2;
      buddy.torso.rotation.z = 0.2; // asleep against the window
      buddy.head.rotation.z = 0.5;
    },
    views: {
      side(t, cam) {
        const r = right(heading);
        cp.copy(cabin.position).addScaledVector(r, 9.5).addScaledVector(fwd(heading), 3 - t * 0.6);
        cp.y -= 4.2;
        tgt.copy(cabin.position);
        tgt.y -= 3.1;
        lookFrom(world, cam, cp, tgt, 42, 0.05);
      },
      under(t, cam) {
        cp.copy(cabin.position).addScaledVector(fwd(heading), 9 - t);
        cp.y -= 7;
        tgt.copy(cabin.position);
        tgt.y -= 3;
        lookFrom(world, cam, cp, tgt, 50, -0.1);
      },
    },
    light(rig, _t, cam) {
      rig.set(rig.key, cam.position.clone().lerp(cabin.position, 0.5).add(V(0, -2, 0)), "#ffffff", 30, 20);
    },
  };
}

function skierRig(o: { jacket?: string; beanie?: string } = {}) {
  return buildCharacter({ jacket: o.jacket ?? "#ff3b8d", pants: "#1d2b6b", beanie: o.beanie ?? "#ffd400", goggles: true, skis: true });
}

function skiScene(world: World): IntroScene {
  const group = new THREE.Group();
  const path = new GroundPath(smoothPts(pistePts(world, "piste1378406771", [-1180, -1217])));
  const hero = skierRig();
  group.add(hero.group);
  const spray = new Particles({ count: 260, life: 0.9, size: 0.35, color: "#ffffff", opacity: 0.9, spread: 2.2, gravity: -6, drag: 1.5, grow: 2.2 });
  group.add(spray.points);
  const p2 = new THREE.Vector2();
  const s0 = path.length * 0.2, v = 19;
  const state = (t: number, out: THREE.Vector3) => {
    const s = s0 + v * t;
    path.at(s, p2);
    const h = path.heading(s, 10);
    const off = Math.sin(t * 2.8) * 4.5;
    const r = right(h);
    out.set(p2.x + r.x * off, 0, p2.y + r.z * off);
    out.y = world.heightAt(out.x, out.z);
    const dOff = Math.cos(t * 2.8) * 2.8 * 4.5; // lateral speed
    return { h: h + Math.atan2(dOff, v), lean: -Math.cos(t * 2.8) * 0.55, carve: Math.abs(Math.cos(t * 2.8)), r: r.multiplyScalar(Math.sign(Math.cos(t * 2.8))) };
  };
  const pos = V(), cp = V(), tgt = V();
  const emit = (time: number, out: EmitterSample) => {
    const s = state(time, out.pos);
    out.pos.y += 0.1;
    out.vel.copy(s.r).multiplyScalar(-5).addScaledVector(fwd(s.h), 4);
    out.vel.y = 3;
    out.rate = s.carve;
  };
  return {
    id: "ski",
    group,
    tod: 11.8,
    grade: grade({ tint: [1.04, 1.0, 0.96], sat: 1.4 }),
    particles: [spray],
    update(t) {
      const s = state(t, pos);
      hero.group.position.copy(pos);
      hero.group.rotation.set(0, s.h, 0);
      resetPose(hero);
      skiPose(hero, s.lean, 0.4);
      spray.update(t, emit);
    },
    views: {
      low(t, cam) {
        // ahead of the skier, at snow level, looking back up the slope
        const s = s0 + v * t + lerp(13, 6, t / 2.3);
        path.at(s, p2);
        const h = path.heading(s, 10);
        cp.set(p2.x, 0, p2.y).addScaledVector(right(h), 2.5);
        cp.y = world.heightAt(cp.x, cp.z) + 0.35;
        tgt.copy(hero.group.position);
        tgt.y += 0.9;
        lookFrom(world, cam, cp, tgt, 52, 0.12, 0.3);
      },
      track(t, cam) {
        const s = s0 + v * t - 2;
        path.at(s, p2);
        const h = path.heading(s, 10);
        cp.set(p2.x, 0, p2.y).addScaledVector(right(h), -10);
        cp.y = world.heightAt(cp.x, cp.z) + 1.6;
        tgt.copy(hero.group.position);
        tgt.y += 0.8;
        lookFrom(world, cam, cp, tgt, 40, -0.05);
      },
    },
    light(rig) {
      rig.set(rig.key, hero.group.position.clone().add(V(0, 6, 0)), "#ffffff", 45, 16);
    },
  };
}

function kickerScene(world: World): IntroScene {
  const group = new THREE.Group();
  const path = new GroundPath(smoothPts(pistePts(world, "piste1378406771", [-1180, -1217])));
  const sK = path.length * 0.62;
  const p2 = new THREE.Vector2();
  path.at(sK, p2);
  const hK = path.heading(sK, 8);
  const kicker = buildKicker(5);
  group.add(kicker);
  placeOnGround(world, kicker, p2.x, p2.y, hK, 6);
  kicker.position.y -= 0.05;
  const lip = V(p2.x, world.heightAt(p2.x, p2.y) + 1.85, p2.y);
  // a couple of flags on the kicker for scale/colour
  for (const s of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5), new THREE.MeshLambertMaterial({ color: "#222" }));
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), new THREE.MeshBasicMaterial({ color: s < 0 ? "#ff2d7a" : "#18c8ff", side: THREE.DoubleSide, toneMapped: false }));
    flag.position.set(0.35, 0.8, 0);
    pole.add(flag);
    const r = right(hK);
    pole.position.set(lip.x + r.x * 3 * s, world.heightAt(lip.x + r.x * 3 * s, lip.z + r.z * 3 * s) + 1.1, lip.z + r.z * 3 * s);
    group.add(pole);
  }
  const hero = skierRig({ jacket: "#ff3b8d" });
  group.add(hero.group);
  const v = 15, ang = 0.42, approach = 9;
  const tLip = approach / v;
  const pos = V(), cp = V(), tgt = V();
  const f = fwd(hK);
  const at = (t: number, out: THREE.Vector3) => {
    if (t < tLip) {
      const d = -approach + v * t; // distance to the lip (negative = before)
      out.set(lip.x + f.x * d, 0, lip.z + f.z * d);
      const g = world.heightAt(out.x, out.z);
      const k = clamp01((d + 6.4) / 6.4);
      out.y = g + 1.85 * Math.pow(k, 2.2);
      return false;
    }
    const tau = t - tLip;
    const d = v * Math.cos(ang) * tau;
    out.set(lip.x + f.x * d, lip.y + v * Math.sin(ang) * tau - 4.9 * tau * tau, lip.z + f.z * d);
    out.y = Math.max(out.y, world.heightAt(out.x, out.z));
    return true;
  };
  const apex = V();
  at(tLip + (v * Math.sin(ang)) / 9.8, apex);
  return {
    id: "kicker",
    group,
    tod: 12,
    grade: grade({ sat: 1.45, contrast: 1.25, tint: [1.05, 1, 0.95] }),
    particles: [],
    update(t) {
      const air = at(t, pos);
      hero.group.position.copy(pos);
      resetPose(hero);
      if (!air) {
        hero.group.rotation.set(0, hK, 0);
        skiPose(hero, 0, 0.6);
      } else {
        const tau = t - tLip;
        const spin = Math.min(1, tau / 1.15) * Math.PI * 2; // a clean 360 (allegedly)
        hero.group.rotation.set(0, hK + spin, 0);
        hero.body.rotation.x = -0.1;
        hero.legL.rotation.x = -0.9;
        hero.legR.rotation.x = -0.9;
        hero.torso.rotation.x = 0.5;
        hero.armR.rotation.set(-1.2, 0, -0.3); // grab
        hero.armL.rotation.set(0, 0, 2.6); // style arm
      }
    },
    views: {
      side(t, cam) {
        const r = right(hK);
        cp.copy(apex).addScaledVector(r, -12).addScaledVector(f, -3 + t * 1.5);
        cp.y = Math.max(apex.y - 1.8, world.heightAt(cp.x, cp.z) + 0.8);
        tgt.copy(pos).lerp(apex, 0.3);
        lookFrom(world, cam, cp, tgt, 55, 0.1, 0.5);
      },
    },
    light(rig) {
      rig.set(rig.key, apex.clone().add(V(0, 5, 0)), "#ffffff", 50, 20);
    },
  };
}

function dancers(n: number, rows: number, spacing: number, opts: { silhouette: boolean }): Character[] {
  const out: Character[] = [];
  const cols = ["#ff3b8d", "#1fc2ff", "#ffd400", "#7dff5a", "#ff7a1a"];
  for (let i = 0; i < n; i++) {
    const c = buildCharacter({
      silhouette: opts.silhouette,
      jacket: cols[i % cols.length],
      beanie: cols[(i + 2) % cols.length],
      beer: i % 3 === 2 ? "both" : "R",
    });
    const row = i % rows, col = Math.floor(i / rows);
    c.group.position.set((col - (n / rows - 1) / 2) * spacing + (row % 2) * 0.5, 0, -row * 1.3);
    c.group.rotation.y = ((i * 53) % 7) / 7 - 0.5;
    out.push(c);
  }
  return out;
}

function apresScene(world: World): IntroScene {
  const group = new THREE.Group();
  const D = V(-1300, 0, -1660);
  D.y = world.heightAt(D.x, D.z);
  const set = new THREE.Group();
  set.position.copy(D);
  group.add(set);
  const wood = new THREE.MeshLambertMaterial({ color: "#7b4a26" });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 7), wood);
  deck.position.y = 0.05;
  set.add(deck);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(7, 1.1, 1), new THREE.MeshLambertMaterial({ color: "#4a2a14" }));
  bar.position.set(0, 0.8, -3.1);
  set.add(bar);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 1.1),
    new THREE.MeshBasicMaterial({ map: textTexture("APRÈS!", { w: 512, h: 128, fg: "#ffe28a", glow: "#ff9a2a" }), transparent: true, toneMapped: false }),
  );
  sign.position.set(0, 3.4, -3.3);
  set.add(sign);
  for (const x of [-5.2, 5.2]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.6, 0.2), wood);
    post.position.set(x, 1.8, -3.3);
    set.add(post);
    const post2 = post.clone();
    post2.position.z = 3.3;
    set.add(post2);
  }
  set.add(buildStringLights(V(-5.2, 3.5, -3.3), V(5.2, 3.5, -3.3), 22, 0.4, ["#ffcf6a", "#ff5a8a", "#6ad7ff"]));
  set.add(buildStringLights(V(-5.2, 3.5, 3.3), V(5.2, 3.5, 3.3), 22, 0.5, ["#ffcf6a", "#ff5a8a", "#6ad7ff"]));
  set.add(buildStringLights(V(-5.2, 3.5, -3.3), V(-5.2, 3.5, 3.3), 14, 0.4, ["#ffcf6a"]));
  set.add(buildStringLights(V(5.2, 3.5, -3.3), V(5.2, 3.5, 3.3), 14, 0.4, ["#ffcf6a"]));
  const crowd = dancers(8, 2, 1.25, { silhouette: true });
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", beer: "R" });
  hero.group.position.set(0.3, 0, 1.4);
  crowd.push(hero);
  for (const c of crowd) {
    c.group.position.y += 0.25;
    set.add(c.group);
  }
  // patio heater
  const heater = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 2.6, 6), new THREE.MeshLambertMaterial({ color: "#555" }));
  heater.position.set(-4.3, 1.5, 1.8);
  set.add(heater);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.35, 10), new THREE.MeshBasicMaterial({ color: "#ff7a2a", toneMapped: false }));
  cap.position.set(-4.3, 2.9, 1.8);
  set.add(cap);
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out: THREE.Vector3) => out.set(D.x + x, D.y + y, D.z + z);
  return {
    id: "apres",
    group,
    tod: 19.5,
    grade: grade({ tint: [1.15, 1.0, 0.84], sat: 1.4, high: [1, 0.5, 0.1] }),
    particles: [],
    update(t) {
      const b = t / BEAT;
      crowd.forEach((c, i) => {
        resetPose(c);
        dancePose(c, b + (i % 2) * 0.5, i);
      });
      // the hero raises the beer extra high on every 4th beat
      if (b % 4 > 3) hero.armR.rotation.z = -3.0;
    },
    views: {
      wide(t, cam) {
        L(-3 + t * 0.8, 2.3, 11.5 - t * 0.6, cp);
        L(0, 1.7, -1, tgt);
        lookFrom(world, cam, cp, tgt, 50, -0.05);
      },
      beers(t, cam) {
        L(1.2, 1.5, 3.3, cp);
        L(0.2 + t * 0.1, 2.55, 0.6, tgt);
        lookFrom(world, cam, cp, tgt, 46, 0.12);
      },
      boots(t, cam) {
        L(-1.2 + t * 0.4, 0.55, 3.6, cp);
        L(0.2, 0.55, 1.0, tgt);
        lookFrom(world, cam, cp, tgt, 50, -0.1);
      },
    },
    light(rig) {
      rig.set(rig.key, L(0, 4.5, 2.5, V()), "#ffb060", 55, 14);
      rig.set(rig.fill, L(-4.3, 2.8, 1.8, V()), "#ff6a20", 25, 8);
      rig.set(rig.accent, L(3, 3, 5, V()), "#ff5aa0", 25, 10);
    },
  };
}

function clubScene(world: World): IntroScene {
  const group = new THREE.Group();
  const v = world.features.venues.find((q) => q.kind === "club") ?? { x: -1193, z: -2095, name: "Nightclub" };
  const C = V(v.x, world.heightAt(v.x, v.z) + 140, v.z); // a sealed room floating far above town
  const set = new THREE.Group();
  set.position.copy(C);
  group.add(set);
  const room = new THREE.Mesh(new THREE.BoxGeometry(18, 7, 18), new THREE.MeshLambertMaterial({ color: "#2a1238", side: THREE.BackSide }));
  room.position.y = 3.5;
  set.add(room);
  // LED wall behind the crowd (backlights everyone into silhouettes)
  const ledMat = new THREE.MeshBasicMaterial({ color: "#ff2da0", toneMapped: false, fog: false });
  const led = new THREE.Mesh(new THREE.PlaneGeometry(16, 5.5), ledMat);
  led.position.set(0, 3.2, -8.9);
  set.add(led);
  const neon = (text: string, color: string, w: number, pos: THREE.Vector3, ry: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w / 4),
      new THREE.MeshBasicMaterial({ map: textTexture(text, { w: 1024, h: 256, fg: "#ffffff", glow: color }), transparent: true, toneMapped: false, fog: false }),
    );
    m.position.copy(pos);
    m.rotation.y = ry;
    set.add(m);
    return m;
  };
  neon(v.name.toUpperCase(), "#ff2d7a", 7, V(-8.9, 4.6, -1), Math.PI / 2);
  neon("NO SKI BOOTS ON THE BAR", "#18c8ff", 7, V(8.9, 4.8, -1.5), -Math.PI / 2);
  neon("OPEN TILL 4", "#ffd400", 4, V(8.9, 3.2, 2.5), -Math.PI / 2);
  // dance floor
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1.45, 0.1, 1.45), new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }), 81);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 81; i++) {
    m4.makeTranslation(((i % 9) - 4) * 1.5, 0.05, (Math.floor(i / 9) - 4) * 1.5);
    tiles.setMatrixAt(i, m4);
    tiles.setColorAt(i, new THREE.Color("#000"));
  }
  set.add(tiles);
  // mirror ball + beams
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshStandardMaterial({ color: "#ddd", metalness: 1, roughness: 0.15, flatShading: true, emissive: "#333" }));
  ball.position.set(0, 6, 0);
  set.add(ball);
  const beams: THREE.Mesh[] = [];
  ["#ff2d7a", "#18c8ff", "#ffd400", "#7dff5a"].forEach((c, i) => {
    const b = beam(12, 1.6, c, 0.16);
    b.position.set((i - 1.5) * 3.5, 6.8, -6);
    set.add(b);
    beams.push(b);
  });
  const crowd = dancers(12, 3, 1.4, { silhouette: true });
  for (const c of crowd) {
    c.group.position.z -= 1.5;
    set.add(c.group);
  }
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  hero.group.position.set(0.4, 0, 2.2);
  set.add(hero.group);
  const pal = ["#ff2d7a", "#18c8ff", "#ffd400", "#7dff5a", "#9a4dff"].map((c) => new THREE.Color(c));
  const col = new THREE.Color();
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out: THREE.Vector3) => out.set(C.x + x, C.y + y, C.z + z);
  return {
    id: "club",
    group,
    tod: 23,
    grade: grade({ sat: 1.55, contrast: 1.25, tint: [1.08, 0.95, 1.12], shadow: [0.4, -0.1, 0.9] }),
    particles: [],
    update(t) {
      const b = Math.floor(t / BEAT);
      for (let i = 0; i < 81; i++) {
        const k = ((i % 9) + Math.floor(i / 9) + b) % 5;
        col.copy(pal[k]).multiplyScalar((i + b) % 3 === 0 ? 1.4 : 0.15);
        tiles.setColorAt(i, col);
      }
      if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
      ledMat.color.copy(pal[b % pal.length]).multiplyScalar(1.6);
      ball.rotation.y = t * 1.5;
      beams.forEach((bm, i) => bm.rotation.set(0.9 + Math.sin(t * 2 + i) * 0.5, Math.sin(t * 1.3 + i * 2) * 0.8, 0));
      crowd.forEach((c, i) => {
        resetPose(c);
        dancePose(c, t / BEAT + (i % 3) * 0.25, i);
        c.armL.rotation.z = 2.6 + Math.sin(t * 6 + i) * 0.3; // hands up
      });
      resetPose(hero);
      dancePose(hero, t / BEAT, 3);
      hero.armL.rotation.z = 2.7;
      hero.group.rotation.y = Math.PI + Math.sin(t * 2) * 0.4;
    },
    views: {
      wide(t, cam) {
        L(3 - t * 0.6, 1.9, 8, cp);
        L(0, 2.2, -3, tgt);
        lookFrom(world, cam, cp, tgt, 60, 0.06 * Math.sin(t * 3));
      },
      sign(t, cam) {
        L(-4.5, 4.3 - t * 0.1, 2.4, cp);
        L(-8.9, 4.6, -1 - t * 0.3, tgt);
        lookFrom(world, cam, cp, tgt, 40, -0.15);
      },
    },
    light(rig, t) {
      const b = Math.floor(t / BEAT);
      rig.set(rig.key, L(0, 5, -6, V()), pal[b % 5], 140, 22);
      rig.set(rig.fill, L(0, 3, 6, V()), "#5a3aff", 80, 18);
      rig.set(rig.accent, L(3, 4, 0, V()), pal[(b + 2) % 5], 60, 14);
    },
  };
}

function saunaScene(world: World): IntroScene {
  const group = new THREE.Group();
  const S = V(-2000, 0, -1100);
  S.y = world.heightAt(S.x, S.z);
  const set = new THREE.Group();
  set.position.copy(S);
  group.add(set);
  const hut = buildSaunaHut();
  set.add(hut.group);
  const bank = buildSnowbank(6);
  bank.position.set(6, 0, 5);
  bank.rotation.y = -0.5;
  set.add(bank);
  const hero = buildCharacter({ towel: true });
  set.add(hero.group);
  const steam = new Particles({ count: 160, life: 1.6, size: 0.45, color: "#e8eef5", opacity: 0.4, spread: 1.4, gravity: 0.9, drag: 1.3, grow: 3.5 });
  const smoke = new Particles({ count: 60, life: 3, size: 0.8, color: "#aab4c0", opacity: 0.35, spread: 0.3, gravity: 0.6, drag: 0.4, grow: 4 });
  const puff = new Particles({ count: 90, life: 0.9, size: 0.25, color: "#ffffff", opacity: 0.95, spread: 5, gravity: -9, drag: 1.4, grow: 2 });
  set.add(steam.points, smoke.points, puff.points);
  const DIVE = 1.25, LAND = 1.6;
  const door = V(0.6, 1.0, 1.9), bankP = V(5.6, 0.6, 4.8);
  const emitSteam = (time: number, out: EmitterSample) => {
    out.pos.copy(door);
    out.vel.set(0, 0.6, 3.2);
    out.rate = time < 0.9 ? 1 : time < 2.2 ? 0.25 : 0.1;
  };
  const emitSmoke = (_time: number, out: EmitterSample) => {
    out.pos.set(-1.2, 4.4, -0.5);
    out.vel.set(0.3, 1.2, 0);
    out.rate = 1;
  };
  const emitPuff = (time: number, out: EmitterSample) => {
    out.pos.copy(bankP);
    out.pos.y += 0.4;
    out.vel.set(0, 2, 0);
    out.rate = time > LAND && time < LAND + 0.35 ? 1 : 0;
  };
  const cp = V(), tgt = V();
  const L = (x: number, y: number, z: number, out: THREE.Vector3) => out.set(S.x + x, S.y + y, S.z + z);
  const start = V(0.6, 0, 2.3), runEnd = V(3.6, 0, 3.9);
  return {
    id: "sauna",
    group,
    tod: 21,
    grade: grade({ tint: [0.95, 1.05, 1.08], shadow: [-0.2, 0.6, 0.7], high: [1, 0.6, 0.3] }),
    particles: [steam, smoke, puff],
    update(t) {
      resetPose(hero);
      hero.group.rotation.set(0, 0, 0);
      const dir = Math.atan2(runEnd.x - start.x, runEnd.z - start.z);
      if (t < 0.25) {
        hero.group.visible = t > 0.1;
        hero.group.position.copy(start);
        hero.group.rotation.y = dir;
      } else if (t < DIVE) {
        hero.group.visible = true;
        const k = (t - 0.25) / (DIVE - 0.25);
        hero.group.position.lerpVectors(start, runEnd, k);
        hero.group.rotation.y = dir;
        walkPose(hero, t * 16, 1.4);
        hero.armL.rotation.z = 1.2; // flailing
        hero.armR.rotation.z = -1.2;
      } else if (t < LAND) {
        // superman dive into the snowbank
        const k = (t - DIVE) / (LAND - DIVE);
        hero.group.position.lerpVectors(runEnd, bankP, k);
        hero.group.position.y = Math.sin(k * Math.PI) * 0.9 + k * 0.6;
        hero.group.rotation.set(0, dir, 0, "YXZ");
        hero.body.rotation.x = lerp(0.2, 1.75, k);
        hero.armL.rotation.x = -2.9;
        hero.armR.rotation.x = -2.9;
      } else {
        // stuck head-first, legs kicking
        hero.group.position.copy(bankP);
        hero.group.position.y = 0.6;
        hero.group.rotation.set(0, dir, 0, "YXZ");
        hero.body.rotation.x = 2.5;
        hero.body.position.set(0, 1.3, 0.3);
        hero.legL.rotation.x = Math.sin(t * 20) * 0.5;
        hero.legR.rotation.x = -Math.sin(t * 20) * 0.5;
      }
      steam.update(t, emitSteam);
      smoke.update(t, emitSmoke);
      puff.update(t, emitPuff);
      steam.points.position.set(0, 0, 0);
    },
    views: {
      door(t, cam) {
        L(2.2 - t * 0.3, 1.5, 8.5 - t * 0.5, cp);
        L(0.4, 1.9, 0, tgt);
        lookFrom(world, cam, cp, tgt, 46, 0.05);
      },
      dive(t, cam) {
        L(-1.0 + t * 0.3, 1.3, 11.5, cp);
        L(4.2, 0.9, 4.2, tgt);
        lookFrom(world, cam, cp, tgt, 42, -0.06);
      },
    },
    light(rig) {
      rig.set(rig.key, L(0.6, 2.2, 4, V()), "#ffa050", 30, 12);
      rig.set(rig.fill, L(8, 4, 8, V()), "#8fd8ff", 30, 16);
    },
  };
}

function yardSaleScene(world: World): IntroScene {
  const group = new THREE.Group();
  const path = new GroundPath(smoothPts(pistePts(world, "piste33513164", [-1049, -1061])));
  const hero = buildCharacter({ jacket: "#ff3b8d", pants: "#1d2b6b", beanie: "#ffd400", goggles: true });
  group.add(hero.group);
  const sm = new THREE.MeshLambertMaterial({ color: "#e8202a" });
  const pm = new THREE.MeshLambertMaterial({ color: "#cccccc" });
  const loose = [
    new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 1.75), sm),
    new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 1.75), sm),
    new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 5), pm),
    new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 5), pm),
    new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.145, 0.13, 10), new THREE.MeshLambertMaterial({ color: "#ffd400" })),
  ];
  for (const m of loose) group.add(m);
  // per item: launch velocity (fwd, up, side), spin rates
  const kin = [
    [7, 9, 2.5, 9, 4],
    [5, 7, -3, -7, 6],
    [6, 6, 4, 12, 3],
    [4, 8, -4.5, -10, 5],
    [3, 11, 0.5, 6, 8],
  ];
  const puff = new Particles({ count: 160, life: 0.8, size: 0.5, color: "#ffffff", opacity: 0.95, spread: 4, gravity: -8, drag: 1.5, grow: 2.2 });
  group.add(puff.points);
  const sC = path.length * 0.42, v = 15, tC = 0.55;
  const p2 = new THREE.Vector2();
  path.at(sC, p2);
  const hC = path.heading(sC, 10);
  const f = fwd(hC), r = right(hC);
  const crash = V(p2.x, world.heightAt(p2.x, p2.y), p2.y);
  const gnd = (d: number, lat: number, out: THREE.Vector3) => {
    out.copy(crash).addScaledVector(f, d).addScaledVector(r, lat);
    out.y = world.heightAt(out.x, out.z);
    return out;
  };
  const tmp = V(), cp = V(), tgt = V();
  const LAND = tC + 0.85;
  const emit = (time: number, out: EmitterSample) => {
    out.vel.set(0, 2, 0);
    if (time > tC && time < tC + 0.2) {
      gnd(0, 0, out.pos);
      out.rate = 1;
    } else if (time > LAND && time < LAND + 0.5) {
      gnd(v * 0.5 * 0.85 + (time - LAND) * 4, 0, out.pos);
      out.rate = 0.8;
    } else out.rate = 0;
  };
  return {
    id: "yardsale",
    group,
    tod: 12.3,
    grade: grade({ sat: 1.4, tint: [1.04, 1, 0.97] }),
    particles: [puff],
    update(t) {
      resetPose(hero);
      if (t < tC) {
        gnd(-v * (tC - t), Math.sin(t * 4) * 0.8, tmp);
        hero.group.position.copy(tmp);
        hero.group.rotation.set(0, hC, 0);
        skiPose(hero, Math.sin(t * 4) * 0.3, 0.35);
        if (t > tC - 0.15) hero.body.rotation.z = 0.5; // catching an edge...
      } else if (t < LAND) {
        const tau = t - tC;
        gnd(v * 0.5 * tau, 0, tmp);
        tmp.y += 8 * tau - 9.8 * tau * tau + 0.5;
        hero.group.position.copy(tmp);
        hero.group.rotation.set(tau * 9, hC, tau * 4, "YXZ");
        hero.armL.rotation.z = 2.8;
        hero.armR.rotation.z = -2.8;
        hero.legL.rotation.z = 0.5;
        hero.legR.rotation.z = -0.5;
      } else {
        const tau = t - LAND;
        const slide = Math.min(tau, 0.6);
        gnd(v * 0.5 * 0.85 + slide * 4 - slide * slide * 3.3, 0, tmp);
        hero.group.position.copy(tmp);
        hero.group.position.y += 0.15;
        hero.group.rotation.set(Math.PI / 2, hC, 0, "YXZ"); // face-plant
        hero.armL.rotation.z = 1.4;
        hero.armR.rotation.z = -1.4;
        hero.legL.rotation.z = 0.3;
        hero.legR.rotation.z = -0.3;
        if (tau > 0.8) hero.armR.rotation.z = -2.6 + Math.sin(tau * 10) * 0.3; // "I'm OK!"
      }
      loose.forEach((m, i) => {
        const [vf, vu, vs, spin, spin2] = kin[i];
        if (t < tC) {
          m.visible = false;
          return;
        }
        m.visible = true;
        const tau = t - tC;
        // ballistic; stops when it hits the snow (skis stick in, tips up)
        const tLand = (vu + Math.sqrt(vu * vu + 2 * 9.8 * 0.8)) / 9.8;
        const tt = Math.min(tau, tLand);
        gnd(v * 0.3 * tt + vf * 0.3 * tt, vs * tt, m.position);
        m.position.y += 0.8 + vu * tt - 4.9 * tt * tt;
        if (tau < tLand) m.rotation.set(spin * tau, spin2 * tau, spin * 0.5 * tau);
        else m.rotation.set(i < 2 ? 0.25 : 1.2, spin2, i < 2 ? 0.1 : 0.4);
        if (tau >= tLand && i < 2) m.position.y += 0.6;
      });
      hero.head.children.forEach((c, k) => (c.visible = !(t > tC && k >= 2 && k <= 3))); // beanie flew off
      puff.update(t, emit);
    },
    views: {
      side(t, cam) {
        gnd(4, -12, cp);
        cp.y += 1.8;
        tgt.copy(hero.group.position);
        tgt.y += 0.6;
        tgt.lerp(crash, 0.3);
        lookFrom(world, cam, cp, tgt, 42 - Math.min(t, 2) * 3, 0.04);
      },
    },
    light(rig) {
      rig.set(rig.key, crash.clone().add(V(0, 7, 0)), "#ffffff", 50, 20);
    },
  };
}

// ---------------------------------------------------------------- 4. finale on the summit

function finaleScene(world: World): IntroScene {
  const group = new THREE.Group();
  const spawn = world.features.spawns.find((s) => s.id === "summit") ?? { x: 554, z: 626 };
  const H = V(spawn.x, 0, spawn.z);
  H.y = world.heightAt(H.x, H.z);
  const hero = buildCharacter({ jacket: "#ff3b8d", beanie: "#ffd400", goggles: true });
  hero.group.position.copy(H);
  hero.group.rotation.y = Math.PI - 0.35; // facing north-north-west, toward the aurora
  group.add(hero.group);
  const sm = new THREE.MeshLambertMaterial({ color: "#e8202a" });
  for (const s of [0, 1]) {
    const ski = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.75, 0.03), sm);
    ski.position.set(H.x + 1.1 + s * 0.18, H.y + 0.75, H.z + 0.4);
    ski.rotation.z = 0.08 - s * 0.16;
    group.add(ski);
  }
  const g = (x: number, z: number, up: number) => V(x, world.heightAt(x, z) + up, z);
  const camEnd = V(H.x + 3.6, H.y + 1.2, H.z + 6);
  const path = spline([
    g(-900, 330, 28),
    g(-450, 420, 55),
    g(0, 500, 70),
    g(330, 600, 45),
    V(H.x + 14, H.y + 9, H.z + 18),
    camEnd,
  ]);
  const summitLook = V(H.x, H.y + 15, H.z);
  const skyLook = V(H.x - 2, H.y + 12, H.z - 40);
  const MOVE = 6.4;
  const cp = V(), tgt = V();
  return {
    id: "finale",
    group,
    tod: 22,
    grade: grade({ tint: [0.92, 1.08, 1.06], sat: 1.45, shadow: [-0.2, 0.5, 0.9], high: [0.3, 1, 0.6] }),
    particles: [],
    update(t) {
      resetPose(hero);
      const k = smooth((t - 4.6) / 0.6);
      hero.armL.rotation.z = lerp(0.1, 2.6, k);
      hero.armR.rotation.z = lerp(-0.1, -2.6, k);
      hero.head.rotation.x = lerp(0, -0.35, k);
    },
    views: {
      sweep(t, cam) {
        const u = easeInOut(t / MOVE);
        path(u, cp);
        if (t > MOVE) cp.copy(camEnd).add(V(0, -(t - MOVE) * 0.05, (t - MOVE) * 0.25));
        tgt.lerpVectors(summitLook, skyLook, smooth((t - 3.2) / 3));
        lookFrom(world, cam, cp, tgt, lerp(55, 62, smooth(t / MOVE)), lerp(-0.08, 0.02, u), 1.2);
      },
    },
    light(rig) {
      rig.set(rig.key, V(H.x - 1, H.y + 2.5, H.z + 3), "#9fd8ff", 10, 8);
    },
  };
}

// ---------------------------------------------------------------- registry

export function buildScenes(world: World): Record<string, IntroScene> {
  const list = [
    planeScene(world),
    drivebyScene(world),
    reindeerScene(world),
    arrivalScene(world),
    gondolaScene(world),
    skiScene(world),
    kickerScene(world),
    apresScene(world),
    clubScene(world),
    saunaScene(world),
    yardSaleScene(world),
    finaleScene(world),
  ];
  const out: Record<string, IntroScene> = {};
  for (const s of list) {
    s.group.name = "intro:" + s.id;
    s.group.visible = false;
    out[s.id] = s;
  }
  return out;
}
