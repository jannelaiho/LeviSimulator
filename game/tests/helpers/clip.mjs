import { solids } from "../../../tools/character/shape.mjs";

const GLOVE = 2;
const SHOW = { ponytail: 4, mitten: 15, glove: 22, jacket: 44 };
const FEAT_PACK = 1 << 13;
const BONE = { pelvis: 0, torso: 1, head: 2, upperArm: [3, 5], foreArm: [4, 6], thigh: [7, 10], shin: [8, 11], hand: [23, 24], spine: 22 };
const TROUSERS = 1;
const LIMB = {
  4: "forearm",
  6: "forearm",
  7: "thigh",
  8: "shin",
  9: "foot",
  10: "thigh",
  11: "shin",
  12: "foot",
  19: "knee",
  20: "knee",
  23: "hand",
  24: "hand",
};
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
    this.w = new M.Vector3();
  }

  /** Draws the pose, then reads back the bones and the gear. */
  place(pose, look, frames = 1) {
    const { batch, M } = this;
    for (let i = 0; i < frames; i++) {
      batch.begin();
      batch.add(0, 0, 0, 0, pose, look);
    }
    this.read(batch.body.array, 0);
    this.scale = look.scale;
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

  /** Takes the bones and clothes of person `row` from what a batch sends to the shader. */
  read(array, row) {
    const from = row * this.M.TEXELS * 4;
    const a = array.subarray(from, from + this.M.TEXELS * 4);
    for (let b = 0; b < 25; b++) {
      const o = b * 12;
      this.bone[b].set(...a.subarray(o, o + 12), 0, 0, 0, 1);
      this.inverse[b].copy(this.bone[b]).invert();
    }
    const at = (t) => a.slice(t * 4, t * 4 + 4);
    this.fists = [at(75 + 3)[3], at(75 + 4)[3]];
    const [bits, hat, outfit] = at(75 + 10);
    const [belly, hem] = at(75 + 11);
    Object.assign(this, { bits, hat, outfit, belly, hem });
  }

  /** The legs, forearms and hands of person `row` where a batch draws them, as `{ part, at }` in the room. */
  limbs(array, row, every = 2) {
    this.read(array, row);
    const { position, aMeta, aBone, aWeight } = this.M.bodyData().levels[0].attributes;
    const out = [];
    for (let v = 0; v < position.count; v += every) {
      const show = aMeta.getY(v);
      if (!this.shownLimb(show)) continue;
      let most = 0;
      for (let k = 1; k < 4; k++) if (aWeight.getComponent(v, k) > aWeight.getComponent(v, most)) most = k;
      const part = LIMB[aBone.getComponent(v, most)];
      if (!part) continue;
      const rest = [position.getX(v), position.getY(v), position.getZ(v)];
      this.v.set(...(aMeta.getX(v) === GLOVE ? this.bent(rest, rest[0] < 0 ? 0 : 1, show) : rest));
      const at = new this.M.Vector3();
      for (let k = 0; k < 4; k++) {
        const w = aWeight.getComponent(v, k);
        if (w > 0) at.addScaledVector(this.w.copy(this.v).applyMatrix4(this.bone[aBone.getComponent(v, k)]), w);
      }
      if (aMeta.getX(v) === TROUSERS) this.sit(at, rest[1]);
      out.push({ part, at });
    }
    return out;
  }

  /** What is sat on presses the trousers flat, as body/shader.ts does it; `y` is the height at rest. */
  sit(at, y) {
    const { hipY } = this.j;
    const up = this.w.setFromMatrixColumn(this.bone[BONE.pelvis], 1);
    const hips = new this.M.Vector3(0, hipY, 0).applyMatrix4(this.bone[BONE.pelvis]);
    const under = -this.M.SEAT_DEPTH - hips.sub(at).negate().dot(up) / up.lengthSq();
    const sat = Math.min(1, Math.max(0, (0.6 - this.hem) / (0.6 - this.M.SAT_ON_HEM)));
    at.addScaledVector(up, Math.max(0, under) * sat * smoothstep(hipY - 0.3, hipY - 0.18, y));
  }

  /** `shown` of body/shader.ts, for what is drawn on arms and legs. */
  shownLimb(show) {
    if (show === SHOW.mitten || show === SHOW.glove) return this.shownHand(show);
    if (show === 43 || show === SHOW.jacket) return this.outfit === 0;
    if (show === 45) return this.outfit > 0;
    if (show === 46) return this.outfit < 2;
    if (show === 47) return this.outfit === 2;
    return show === 0;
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

const WAYS = [
  [1, 0.03, 0.05],
  [-1, 0.04, -0.03],
  [0.02, 1, 0.03],
  [0.03, -1, -0.04],
  [-0.04, 0.02, 1],
  [0.05, -0.03, -1],
];

/** Drawn things made of closed shapes, to measure how deep a point lies in them. */
export class Solid {
  /** `root`: an object with its matrices up to date */
  constructor(M, root) {
    const v = new M.Vector3();
    const corners = [];
    root.traverseVisible((o) => {
      const at = o.geometry?.getAttribute("position");
      if (!at || o.material.transparent) return;
      const { index } = o.geometry;
      for (let i = 0; i < (index?.count ?? at.count); i++) corners.push(...v.fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld));
    });
    this.corners = Float64Array.from(corners);
    this.box = new M.Box3().setFromArray(corners);
  }

  /** Metres to the way out of the overlapping shapes, or 0 outside them. */
  depth(p) {
    if (!this.box.containsPoint(p)) return 0;
    let least = Infinity;
    for (const way of WAYS) {
      const out = this.wayOut(p, way);
      if (!out) return 0;
      least = Math.min(least, out);
    }
    return least;
  }

  /** How many closed shapes a point lies in at once. */
  layers(p) {
    return this.walls(p, WAYS[0]).reduce((n, [, leaves]) => n + leaves, 0);
  }

  wayOut(p, way) {
    const walls = this.walls(p, way);
    let inside = walls.reduce((n, [, leaves]) => n + leaves, 0);
    if (inside <= 0) return 0;
    walls.sort((a, b) => a[0] - b[0]);
    for (const [far, leaves] of walls) if ((inside -= leaves) <= 0) return far;
    return 0;
  }

  /** `[metres, 1 out of a shape or -1 into one]` for every wall that way. */
  walls(p, [dx, dy, dz]) {
    const t = this.corners;
    const walls = [];
    for (let o = 0; o < t.length; o += 9) {
      const e1x = t[o + 3] - t[o],
        e1y = t[o + 4] - t[o + 1],
        e1z = t[o + 5] - t[o + 2],
        e2x = t[o + 6] - t[o],
        e2y = t[o + 7] - t[o + 1],
        e2z = t[o + 8] - t[o + 2];
      const px = dy * e2z - dz * e2y,
        py = dz * e2x - dx * e2z,
        pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const qx = p.x - t[o],
        qy = p.y - t[o + 1],
        qz = p.z - t[o + 2];
      const u = (qx * px + qy * py + qz * pz) / det;
      if (u < 0 || u > 1) continue;
      const rx = qy * e1z - qz * e1y,
        ry = qz * e1x - qx * e1z,
        rz = qx * e1y - qy * e1x;
      const w = (dx * rx + dy * ry + dz * rz) / det;
      if (w < 0 || u + w > 1) continue;
      const far = (e2x * rx + e2y * ry + e2z * rz) / det;
      if (far <= 0) continue;
      walls.push([far, det < 0 ? 1 : -1]);
    }
    return walls;
  }
}
