import { solids } from "../../../tools/character/shape.mjs";

const GLOVE = 2;
const SHOW = { ponytail: 4, mitten: 15, glove: 22, jacket: 44 };
const FEAT_PACK = 1 << 13;
const BONE = { pelvis: 0, torso: 1, head: 2, upperArm: [3, 5], foreArm: [4, 6], thigh: [7, 10], shin: [8, 11], hand: [23, 24], spine: 22 };
const smoothstep = (a, b, v) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** Measures how deep somebody's hands, forearms and gear lie in their own body, as `CharacterBatch` would draw it. */
export class ClipMeter {
  constructor(M, { every = 3 } = {}) {
    this.M = M;
    this.batch = new M.CharacterBatch(4, "clip");
    const { joints, levels } = M.bodyData();
    this.j = joints;
    const { position, aMeta, aBone, aWeight } = levels[0].attributes;
    this.probes = { hand: [[], []], foreArm: [[], []] };
    this.ponytail = [];
    for (let v = 0; v < position.count; v += 1) {
      const mat = aMeta.getX(v);
      const show = aMeta.getY(v);
      const side = position.getX(v) < 0 ? 0 : 1;
      const probe = { v, show, p: [position.getX(v), position.getY(v), position.getZ(v)] };
      if (show === SHOW.ponytail) {
        const bones = [0, 1, 2, 3].map((k) => [aBone.getComponent(v, k), aWeight.getComponent(v, k)]).filter(([, w]) => w > 0);
        this.ponytail.push({ p: probe.p, bones });
      } else if (mat === GLOVE) this.probes.hand[side].push(probe);
      else if (show === SHOW.jacket) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (aBone.getComponent(v, k) === BONE.foreArm[side]) w = aWeight.getComponent(v, k);
        if (w > 0.95) this.probes.foreArm[side].push(probe);
      }
    }
    for (const group of Object.values(this.probes)) for (const side of [0, 1]) group[side] = group[side].filter((_, i) => i % every === 0);
    this.inverse = Array.from({ length: 25 }, () => new M.Matrix4());
    this.bone = Array.from({ length: 25 }, () => new M.Matrix4());
    this.v = new M.Vector3();
  }

  /** Draws the pose, then reads back the bones and the gear. */
  place(pose, look, frames = 1) {
    const { batch, M } = this;
    for (let i = 0; i < frames; i++) {
      batch.begin();
      batch.add(0, 0, 0, 0, pose, look);
    }
    const a = batch.body.array;
    for (let b = 0; b < 25; b++) {
      const o = b * 12;
      this.bone[b].set(a[o], a[o + 1], a[o + 2], a[o + 3], a[o + 4], a[o + 5], a[o + 6], a[o + 7], a[o + 8], a[o + 9], a[o + 10], a[o + 11], 0, 0, 0, 1);
      this.inverse[b].copy(this.bone[b]).invert();
    }
    const at = (t) => a.slice(t * 4, t * 4 + 4);
    this.fists = [at(75 + 3)[3], at(75 + 4)[3]];
    const [bits, hat, outfit] = at(75 + 10);
    const [belly, hem] = at(75 + 11);
    Object.assign(this, { bits, hat, outfit, belly, hem, scale: look.scale });
    this.gear = [];
    batch.meshes.forEach((im, slot) => {
      const n = batch.counts[slot];
      const tone = im.geometry.getAttribute("npcTone");
      const pos = im.geometry.getAttribute("position");
      const m = new M.Matrix4();
      for (let i = 0; i < n; i++) {
        const sub = batch.col2[slot].array[i * 4 + 3];
        m.fromArray(im.instanceMatrix.array, i * 16);
        const points = [];
        for (let v = 0; v < pos.count; v++)
          if (Math.floor(tone.getX(v) / 4 + 0.01) === sub) points.push(new M.Vector3().fromBufferAttribute(pos, v).applyMatrix4(m));
        const index = im.geometry.index;
        for (let t = 0; t < index.count; t += 3) {
          const tri = [0, 1, 2].map((k) => index.getX(t + k));
          if (Math.floor(tone.getX(tri[0]) / 4 + 0.01) !== sub) continue;
          const [p, q, r] = tri.map((k) => new M.Vector3().fromBufferAttribute(pos, k).applyMatrix4(m));
          this.fill(points, p, q);
          this.fill(points, q, r);
          this.fill(points, r, p);
        }
        this.gear.push({ name: `gear${slot}.${sub}#${i}`, points });
      }
    });
    return this;
  }

  /** Counts a mesh drawn elsewhere, such as a weapon, as gear. */
  addGear(name, geometry, matrix) {
    const { M } = this;
    const position = geometry.getAttribute("position");
    const points = Array.from({ length: position.count }, (_, i) => new M.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix));
    const corners = geometry.index ? Array.from(geometry.index.array) : points.map((_, i) => i);
    for (let t = 0; t + 2 < corners.length; t += 3) for (let k = 0; k < 3; k++) this.fill(points, points[corners[t + k]], points[corners[t + ((k + 1) % 3)]]);
    this.gear.push({ name, points });
  }

  fill(points, p, q) {
    const n = Math.floor(p.distanceTo(q) / 0.03);
    for (let i = 1; i < n; i++) points.push(p.clone().lerp(q, i / n));
  }

  shownHand(show) {
    return show === (this.bits & (1 << SHOW.mitten) ? SHOW.mitten : SHOW.glove);
  }

  /** The hand vertex in bind space with the fingers bent, as closeHand in body/shader.ts does it. */
  bent(p, side, show) {
    const fist = this.fists[side];
    if (!(fist > 0)) return p;
    const { wrist, arm, fingers } = this.j;
    const s = side ? 1 : -1;
    const [ax, ay] = [Math.sin(arm), -Math.cos(arm)];
    const dx = Math.abs(p[0]) - wrist[0];
    const dy = p[1] - wrist[1];
    let u = dx * ax + dy * ay;
    let w = -dx * ay + dy * ax;
    let z = p[2];
    const bend = (jx, jy, angle) => {
      const a = angle * smoothstep(-0.006, 0.01, u - jx);
      const [c, n] = [Math.cos(a), Math.sin(a)];
      const [x, y] = [u - jx, w - jy];
      u = jx + c * x + n * y;
      w = jy - n * x + c * y;
    };
    if (z > fingers.thumb) {
      const shorter = 9 * (z + 0.01) ** 2;
      bend(fingers.middle - shorter, -0.008, fist * (show === SHOW.mitten ? 0.9 : 1.35));
      bend(fingers.knuckle - shorter, 0.003, fist * 1.15);
    } else {
      const tip = smoothstep(0.035, 0.12, u) * fist;
      u -= 0.012 * tip;
      w -= 0.03 * tip;
      z += 0.03 * tip;
    }
    return [s * (wrist[0] + u * ax - w * ay), wrist[1] + u * ay + w * ax, z];
  }

  depth(solid, bone, w) {
    const q = this.v.copy(w).applyMatrix4(this.inverse[bone]);
    return -solid(q.x, q.y, q.z) * this.scale;
  }

  inTrunk(w) {
    const T = this.j.torsoY;
    let deep = -1;
    const slim = this.outfit > 0;
    for (const [bone, lo, hi] of [
      [BONE.torso, T + 0.06, T + 0.52],
      [BONE.spine, T - 0.06, T + 0.1],
      [BONE.pelvis, T - 0.18, T],
    ]) {
      const q = this.v.copy(w).applyMatrix4(this.inverse[bone]);
      if (q.y < lo || q.y > hi) continue;
      const y = q.y - T;
      const up = (y - 0.05) / (y > 0.05 ? 0.2 : 0.15);
      const round = Math.exp(-(up ** 4));
      const x = q.x / (1 + this.belly * 0.13 * round);
      const z = q.z + this.belly * 0.09 * round * smoothstep(0.06, -0.1, q.z);
      deep = Math.max(deep, -(slim ? solids.slimChest : solids.chest)(x, q.y, z) * this.scale);
    }
    return deep;
  }

  inHead(w) {
    const hat = this.hat === 1 ? solids.helmet : this.hat === 2 ? solids.furHat : this.hat === 0 || this.hat === 4 ? solids.beanie : null;
    return Math.max(this.depth(solids.skull, BONE.head, w), hat ? this.depth(hat, BONE.head, w) : -1);
  }

  inArm(w, side, upperToo = true) {
    const mirror = (f) => (x, y, z) => f(side ? x : -x, y, z);
    return Math.max(this.depth(mirror(solids.foreArm), BONE.foreArm[side], w), upperToo ? this.depth(mirror(solids.upperArm), BONE.upperArm[side], w) : -1);
  }

  /** Things are held at the wrist, where they touch the cuff on purpose. */
  aboveWrist(w, side) {
    const { wrist, arm } = this.j;
    const q = this.v.copy(w).applyMatrix4(this.inverse[BONE.foreArm[side]]);
    return (Math.abs(q.x) - wrist[0]) * Math.sin(arm) - (q.y - wrist[1]) * Math.cos(arm) < -0.09;
  }

  inLegs(w) {
    let deep = -1;
    for (const side of [0, 1]) {
      const mirror = (f) => (x, y, z) => f(side ? x : -x, y, z);
      deep = Math.max(deep, this.depth(mirror(solids.thigh), BONE.thigh[side], w), this.depth(mirror(solids.shin), BONE.shin[side], w));
    }
    return deep;
  }

  /** Every pair that overlaps by more than `least` metres, deepest first. */
  faults(least = 0.02) {
    const { M, probes } = this;
    const found = new Map();
    const note = (what, d) => {
      if (d > least && d > (found.get(what) ?? 0)) found.set(what, d);
    };
    const w = new M.Vector3();
    for (const side of [0, 1]) {
      const own = side ? "right" : "left";
      const other = side ? "left" : "right";
      for (const { p, show } of probes.hand[side]) {
        if (!this.shownHand(show)) continue;
        w.set(...this.bent(p, side, show)).applyMatrix4(this.bone[BONE.hand[side]]);
        note(`${own} hand in trunk`, this.inTrunk(w));
        note(`${own} hand in head`, this.inHead(w));
        note(`${own} hand in legs`, this.inLegs(w));
        note(`${own} hand in ${other} arm`, this.inArm(w, 1 - side));
      }
      for (const { p } of probes.foreArm[side]) {
        w.set(...p).applyMatrix4(this.bone[BONE.foreArm[side]]);
        note(`${own} forearm in trunk`, this.inTrunk(w));
        note(`${own} forearm in head`, this.inHead(w));
        note(`${own} forearm in legs`, this.inLegs(w));
        note(`${own} forearm in ${other} arm`, this.inArm(w, 1 - side));
      }
    }
    if (this.bits & (1 << SHOW.ponytail))
      for (const { p, bones } of this.ponytail) {
        w.set(0, 0, 0);
        for (const [bone, k] of bones) w.addScaledVector(this.v.set(...p).applyMatrix4(this.bone[bone]), k);
        note("ponytail in trunk", this.inTrunk(w));
      }
    for (const { name, points } of this.gear)
      for (const p of points) {
        note(`${name} in trunk`, this.inTrunk(p));
        note(`${name} in head`, this.inHead(p));
        note(`${name} in legs`, this.inLegs(p));
        for (const side of [0, 1]) if (this.aboveWrist(p, side)) note(`${name} in ${side ? "right" : "left"} arm`, this.inArm(p, side));
        if (this.bits & FEAT_PACK) note(`${name} in pack`, this.depth(solids.pack, BONE.torso, p));
        note(`${name} under ground`, -p.y);
      }
    return [...found].sort((a, b) => b[1] - a[1]);
  }
}
