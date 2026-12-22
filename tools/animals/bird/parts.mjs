import { clamp, mix, ss } from "../../character/sdf.mjs";
import { BONES, balls, SLOT, sweep } from "../kit.mjs";

const RAD = Math.PI / 180;
const id = (bone) => BONES.indexOf(bone);
const blend = (...pairs) => {
  const w = {};
  for (const [bone, k] of pairs) if (k > 0.001) w[id(bone)] = (w[id(bone)] ?? 0) + k;
  return w;
};

/** A mesh whose corners are placed by hand, each with its own bones and paint. */
function sheet() {
  const mesh = { pos: [], nor: [], idx: [] };
  const tags = new Map();
  const vert = (p, n, weights, paint) => {
    const l = Math.hypot(...n) || 1;
    mesh.pos.push(...p);
    mesh.nor.push(...n.map((v) => v / l));
    tags.set(p.join(), { weights, paint });
    return mesh.pos.length / 3 - 1;
  };
  const at = (list, i) => list.slice(i * 3, i * 3 + 3);
  const tri = (a, b, c) => {
    const [p, q, r] = [a, b, c].map((i) => at(mesh.pos, i));
    const u = q.map((v, k) => v - p[k]),
      w = r.map((v, k) => v - p[k]);
    const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const out = [a, b, c].reduce((s, i) => s + at(mesh.nor, i).reduce((d, v, k) => d + v * face[k], 0), 0);
    if (out >= 0) mesh.idx.push(a, b, c);
    else mesh.idx.push(a, c, b);
  };
  const piece = (more) => ({
    mesh,
    weights: (q) => tags.get(q.join()).weights,
    paint: (q) => tags.get(q.join()).paint,
    part: 0,
    ...more,
  });
  return { vert, tri, piece };
}

const THIN = 0.0009;
/** One feather as a blade with an upper and an under face. `place(along, across, up)` gives a point, `up` the way its upper face looks. */
function feather(s, { place, up, length, width, round, cuts, weights, paint, under = paint }) {
  const down = up.map((v) => -v);
  for (const [n, side, coat] of [
    [up, THIN, paint],
    [down, -THIN, under],
  ]) {
    let last = null;
    cuts.forEach((c, i) => {
      const w = weights(c);
      const half = (width / 2) * (c < 0.12 ? 0.6 : c > 0.99 ? round : c > 0.85 ? mix(0.8, 1, round) : 1);
      const row = half < 1e-4 ? [0] : [-1, 1];
      const now = row.map((q) => s.vert(place(c * length, q * half + (row.length === 1 ? q : 0), side), n, w, coat(c, q)));
      if (i) {
        if (now.length === 2) s.tri(last[1], now[0], now[1]);
        s.tri(last[0], last[1], now[0]);
      }
      last = now;
    });
  }
}

/**
 * A pair of open wings. Everything is given for the right one, from its shoulder: `u` outwards, `v` up, `w` backwards.
 * Bones: fore = arm root, shin = elbow, toe = wrist with the inner hand feathers, ear = the outer hand feathers.
 */
export function wings(o) {
  const near = [1, -1].map((side) => wing(o, side, false));
  const far = [1, -1].map((side) => wing({ ...o, ...o.far }, side, true));
  return [...near, ...far];
}

/** Where the bones of a wing turn, for `joints`. */
export function arm({ shoulder: [x, y, z], tilt, wrist: [u, w] }) {
  const at = (k) => [x + u * k, y - w * k * Math.sin(tilt), z + w * k * Math.cos(tilt)];
  return { fore: at(0), shin: at(0.5), toe: at(1), ear: at(1) };
}

function wing(o, side, far) {
  const s = sheet();
  const [sx, sy, sz] = o.shoulder;
  const c = Math.cos(o.tilt),
    d = Math.sin(o.tilt);
  const S = side > 0 ? "R" : "L";
  const toBody = ([u, v, w]) => [side * (sx + u), sy + v * c - w * d, sz + v * d + w * c];
  const turn = ([u, v, w]) => [side * u, v * c - w * d, v * d + w * c];
  const [wristU, wristW] = o.wrist;
  const camber = (u, w) => -o.camber * (Math.max(0, w + o.nose) / o.chord) ** 2 - (o.droop ?? 0) * Math.max(0, u / o.span) ** 2;
  const armW = (t) => (t < 0.5 ? blend([`fore${S}`, 1 - t * 2], [`shin${S}`, t * 2]) : blend([`shin${S}`, 2 - t * 2], [`toe${S}`, t * 2 - 1]));
  const handW = (g) => blend([`toe${S}`, 1 - g], [`ear${S}`, g]);
  const line = (t) => [wristU * t, wristW * Math.sin((t * Math.PI) / 2) ** 1.5];
  const blade = (u0, w0, angle, layer, more) => {
    const du = Math.cos(angle),
      dw = Math.sin(angle);
    feather(s, {
      place: (a, x, v) => {
        const u = u0 + du * a - dw * x,
          w = w0 + dw * a + du * x;
        return toBody([u, camber(u, w) + v - layer, w]);
      },
      up: turn([0, 1, 0.12]),
      ...more,
    });
  };

  const { count, from, to, lengths, width, round = 0.45, cuts } = o.primaries;
  for (let i = 0; i < count; i++) {
    const g = i / (count - 1);
    const angle = mix(to, from, g) * RAD;
    const root = g * o.hand;
    const at = lengths.length - 1;
    const k = g * at,
      n = Math.min(at - 1, Math.floor(k));
    const length = mix(lengths[n], lengths[n + 1], k - n);
    blade(wristU + Math.cos(from * RAD) * root, wristW + Math.sin(from * RAD) * root, angle, 0.002 + (1 + g) * o.stack, {
      length,
      width: mix(width[0], width[1], g),
      round: mix(0.55, round, g),
      cuts,
      weights: () => handW(g),
      paint: (c, q) => o.paint.primary(c, g, q),
      under: (c, q) => (o.paint.under ?? o.paint.primary)(c, g, q),
    });
  }
  const sec = o.secondaries;
  for (let i = 0; i < sec.count; i++) {
    const t = mix(sec.start ?? 0.1, 0.97, i / Math.max(1, sec.count - 1));
    const [u, w] = line(t);
    blade(u, w, mix(sec.from, sec.to, t) * RAD, 0.002 + t * o.stack, {
      length: mix(sec.lengths[0], sec.lengths[1], t) - w * 0.5,
      width: sec.width,
      round: 0.62,
      cuts: sec.cuts,
      weights: () => armW(t),
      paint: (c, q) => o.paint.secondary(c, t, q),
      under: (c, q) => (o.paint.under ?? o.paint.secondary)(c, t, q),
    });
  }

  // the arm and hand with their small feathers: a closed, thick sleeve over the roots of the long ones
  const rows = [];
  for (const [t, cover, thick] of o.sleeve) {
    const onHand = t > 1;
    const [u, w] = onHand ? [wristU + Math.cos(from * RAD) * (t - 1) * o.hand, wristW + Math.sin(from * RAD) * (t - 1) * o.hand] : line(t);
    const lean = onHand ? mix(to, mix(to, from, 0.7), clamp(t - 1)) * RAD : mix(sec.from, sec.to, t) * RAD;
    const point = (k, v) => {
      const pu = u + Math.cos(lean) * k,
        pw = w + Math.sin(lean) * k;
      return [pu, camber(pu, pw) + v, pw];
    };
    const g = onHand ? clamp(t - 1) : 0;
    const wt = (back) => (onHand ? handW(back ? g * 0.75 : 0.35 + 0.65 * g) : armW(t));
    const ring = [
      [-o.nose, 0, [0, 0.2, -1], false],
      [cover * 0.2, thick, [0, 1, -0.25], false],
      [cover, 0.0015, [0, 1, 0.15], true],
      [cover, -0.0015 - (far ? 0 : o.stack * 2.4), [0, -1, 0.1], true],
      [cover * 0.2, -thick * 0.7 - o.stack, [0, -1, -0.25], false],
    ];
    rows.push(ring.map(([k, v, n, back], j) => s.vert(toBody(point(k, v)), turn(n), wt(back), o.paint.sleeve(t, j, side))));
  }
  for (let i = 1; i < rows.length; i++)
    for (let j = 0; j < 5; j++) {
      const a = rows[i - 1][j],
        b = rows[i - 1][(j + 1) % 5],
        e = rows[i][j],
        f = rows[i][(j + 1) % 5];
      s.tri(a, b, e);
      s.tri(b, f, e);
    }
  const end = rows[rows.length - 1];
  for (let j = 1; j < 4; j++) s.tri(end[0], end[j], end[j + 1]);
  return s.piece(far ? { near: false } : { far: false });
}

/** The tail, spread as wide as it goes. The game closes it by squeezing it from side to side. */
export function tail(o) {
  return [fan(o, false), fan({ ...o, ...o.far }, true)];
}
function fan(o, far) {
  const s = sheet();
  const [, y, z] = o.root;
  const c = Math.cos(o.tilt),
    d = Math.sin(o.tilt);
  for (let i = 0; i < o.count; i++) {
    const g = (i / (o.count - 1)) * 2 - 1;
    const angle = g * o.spread * RAD;
    const length = mix(o.lengths[0], o.lengths[1], Math.abs(g) ** (o.shape ?? 1));
    const da = Math.cos(angle),
      dx = Math.sin(angle);
    feather(s, {
      place: (a, x, v) => {
        const across = dx * a + da * x,
          back = da * a - dx * x,
          up = v - Math.abs(g) * o.stack - (o.arch ?? 0) * across * across - (o.sag ?? 0) * back * back;
        return [across, y + up * c - back * d, z + up * d + back * c];
      },
      up: [g * 0.15, c, d],
      length,
      width: o.width,
      round: o.round ?? 0.55,
      cuts: o.cuts,
      weights: (k) => blend(["hips", ss(0.25, 0, k)], ["tail", 1 - ss(0.3, 0.9, k) * 0.8], ["tailTip", ss(0.3, 0.9, k) * 0.8]),
      paint: (k, q) => o.paint(k, g, q),
      under: (k, q) => (o.under ?? o.paint)(k, g, q),
    });
  }
  return s.piece(far ? { near: false } : { far: false });
}

export const both = (make) => [make("L", -1), make("R", 1)];

/** Three toes forward and one back, from the ankle's end. */
export function feet({ at: [x, y, z], toes, back, r, splay = 0.42, slot = SLOT.leg, claw = SLOT.dark, shank = null, sides = 4 }) {
  return both((S, side) => {
    const out = [farFoot({ S, side, at: [x, y, z], toes, back, r, splay, slot })];
    const toe = (angle, l) => [
      [side * x, y + r, z, r * 1.1],
      [side * x + Math.sin(angle) * l * 0.6, r * 1.1, z - Math.cos(angle) * l * 0.6, r],
      [side * x + Math.sin(angle) * l, r * 0.7, z - Math.cos(angle) * l, r * 0.65],
      [side * x + Math.sin(angle) * (l + r * 2.6), r * 0.15, z - Math.cos(angle) * (l + r * 2.6), r * 0.12],
    ];
    const paint = (p) => (Math.hypot(p[0] - side * x, p[2] - z) > toes * 1.04 ? [claw, claw, 0] : [slot, claw, 0.1]);
    out.push(sweep({ paths: [toe(-splay, toes), toe(0.02, toes * 1.12), toe(splay, toes), toe(Math.PI, back)], sides, bone: `heel${S}`, paint, far: false }));
    if (shank)
      out.push(sweep({ paths: [shank.map(([px, py, pz, pr]) => [side * px, py, pz, pr])], sides: 5, bone: `hock${S}`, paint: () => [slot, claw, 0.15] }));
    return out;
  }).flat();
}

export function farFoot({ S, side, at: [x, y, z], toes, back, r, splay, slot }) {
  const toe = (angle, l) => [
    [side * x, y + r, z, r * 1.6],
    [side * x + Math.sin(angle) * l, r * 0.4, z - Math.cos(angle) * l, r],
  ];
  const paths = [toe(-splay, toes), toe(0.02, toes * 1.15), toe(splay, toes), toe(Math.PI, back)];
  return { ...sweep({ paths, sides: 3, bone: `heel${S}`, paint: () => [slot, slot, 0] }), near: false };
}

export const eyes = (at, r, slot = SLOT.dark) => balls({ at: [at, [-at[0], at[1], at[2]]], radius: [r * 0.7, r, r], bone: "head", slot, nu: 6, nv: 4 });

/** Face discs of an owl: rings round each eye, laid on the front of the head. */
export function discs({ at, rx, ry, dome, turn: yaw, rings, segments, far, near }) {
  return both((_, side) => {
    const s = sheet();
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    let last = null;
    rings.forEach(([k, slot]) => {
      const row = [];
      for (let i = 0; i < (k ? segments : 1); i++) {
        const a = (i / segments) * Math.PI * 2;
        const x = Math.cos(a) * k,
          y = Math.sin(a) * k,
          depth = dome * k * k;
        const p = [x * rx, y * ry, depth];
        const n = [x * 0.35, y * 0.35 + 0.05, -1];
        const place = ([px, py, pz]) => [side * (cy * px - sy * pz), py, sy * px + cy * pz];
        const q = place(p);
        const paint = typeof slot === "function" ? slot(Math.cos(a), Math.sin(a), i) : slot;
        row.push(s.vert([side * at[0] + q[0], at[1] + q[1], at[2] + q[2]], place(n), blend(["head", 1]), paint));
      }
      if (last)
        for (let i = 0; i < segments; i++) {
          const j = (i + 1) % segments;
          if (last.length === 1) s.tri(last[0], row[i], row[j]);
          else {
            s.tri(last[i], row[i], row[j]);
            s.tri(last[i], row[j], last[j]);
          }
        }
      last = row;
    });
    return s.piece({ far, near });
  });
}
