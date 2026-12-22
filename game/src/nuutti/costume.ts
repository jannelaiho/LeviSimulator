import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import type { Look, Pose } from "../npc/rig";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";

export const MASK = { bark: 0, sack: 1, straw: 2, soot: 3, spare: 4 } as const;
export type MaskKind = (typeof MASK)[keyof typeof MASK];

const MOST = 16;
const FLEECE = ["#cfc4ab", "#b7a98c", "#9c8e74"];

type V3 = [number, number, number];

function dye(geo: THREE.BufferGeometry, color: (x: number, y: number, z: number, i: number, out: THREE.Color) => void): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const p = g.getAttribute("position");
  const a = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    color(p.getX(i), p.getY(i), p.getZ(i), i, c);
    c.toArray(a, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  g.setAttribute("lock", new THREE.BufferAttribute(new Float32Array(p.count).fill(-1), 1));
  return g;
}
const plain = (geo: THREE.BufferGeometry, hex: string) => dye(geo, (_x, _y, _z, _i, c) => c.set(hex));
const box = (w: number, h: number, d: number, at: V3, hex: string, rot: V3 = [0, 0, 0]) =>
  plain(
    new THREE.BoxGeometry(w, h, d)
      .rotateX(rot[0])
      .rotateY(rot[1])
      .rotateZ(rot[2])
      .translate(...at),
    hex,
  );

/** One hanging row of matted wool: tufts of uneven length, dark under the row above. Lit as a round body, not as spikes. */
function locks(top: number, bottom: number, rTop: number, rBottom: number, flat: number, tufts: number, seed: number): THREE.BufferGeometry {
  const n = tufts * 2;
  const pos: number[] = [];
  const norm: number[] = [];
  const shade: number[] = [];
  const along: number[] = [];
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  const salt = seed * 100;
  const put = (k: number, row: 0 | 1 | 2) => {
    const i = k % n;
    const lock = i % 2 === 0;
    const twist = row === 2 ? 0.16 * (hash01(salt, i, 5) - 0.5) : 0;
    const a = ((k + (row ? 0.35 * (hash01(salt, i, 6) - 0.5) : 0)) / n) * Math.PI * 2 + seed + twist;
    const long = lock ? 0.035 * hash01(salt, i, 2) : -0.045 - 0.03 * hash01(salt, i, 3);
    const y = row === 0 ? top : row === 1 ? top + (bottom - top) * 0.55 : bottom - long;
    const r = row === 0 ? rTop : row === 1 ? rTop + (rBottom - rTop) * 0.72 + (lock ? 0.016 : -0.004) : rBottom * (lock ? 1.0 : 0.95);
    pos.push(Math.cos(a) * r, y, Math.sin(a) * r * flat);
    v.set(Math.cos(a), 0.35 - 0.25 * row, Math.sin(a)).normalize();
    norm.push(v.x, v.y, v.z);
    const wool = 0.84 + 0.28 * hash01(salt, i, 4);
    c.set(row === 0 ? FLEECE[2] : row === 1 ? FLEECE[1] : FLEECE[0]).multiplyScalar(row === 0 ? 0.62 : wool * (lock ? 1 : 0.8));
    shade.push(c.r, c.g, c.b);
    along.push(row / 2);
  };
  for (let k = 0; k < n; k++)
    for (const row of [0, 1] as const) {
      const low = (row + 1) as 1 | 2;
      put(k, row);
      put(k + 1, row);
      put(k, low);
      put(k + 1, row);
      put(k + 1, low);
      put(k, low);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(shade, 3));
  g.setAttribute("lock", new THREE.Float32BufferAttribute(along, 1));
  return g;
}

const coat = () =>
  mergeGeometries([
    locks(0.6, 0.44, 0.09, 0.235, 0.86, 13, 0.2),
    locks(0.5, 0.29, 0.17, 0.285, 0.86, 16, 1.1),
    locks(0.36, 0.14, 0.23, 0.29, 0.88, 17, 2.3),
    locks(0.2, -0.02, 0.235, 0.29, 0.92, 17, 3.7),
    locks(0.03, -0.19, 0.24, 0.31, 0.94, 18, 4.9),
    locks(-0.13, -0.36, 0.25, 0.335, 0.96, 18, 5.6),
    locks(-0.29, -0.54, 0.26, 0.365, 0.96, 19, 6.8),
    plain(
      new THREE.TorusGeometry(0.285, 0.02, 5, 18)
        .rotateX(Math.PI / 2)
        .scale(1, 1.3, 0.93)
        .translate(0, -0.03, 0),
      "#4a3520",
    ),
    box(0.06, 0.075, 0.05, [0.05, -0.03, -0.275], "#a58a3c"),
  ]);
const upperSleeve = () => mergeGeometries([locks(0.09, -0.13, 0.05, 0.118, 1, 9, 0.5), locks(-0.08, -0.31, 0.085, 0.118, 1, 9, 1.9)]);
const foreSleeve = () => mergeGeometries([locks(0.06, -0.12, 0.07, 0.115, 1, 9, 2.7), locks(-0.07, -0.23, 0.08, 0.115, 1, 9, 3.3)]);

/** `path` runs from the root to the tip. */
function horn(path: V3[], thick: number, from: string, to: string): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const steps = 7;
  const sides = 6;
  const g = new THREE.TubeGeometry(curve, steps, thick, sides, false);
  const p = g.getAttribute("position");
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  const along: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / (sides + 1)) / steps;
    curve.getPointAt(t, c);
    v.fromBufferAttribute(p, i)
      .sub(c)
      .multiplyScalar((1 - t * 0.9) * (1 + 0.12 * Math.sin(t * 34)))
      .add(c);
    p.setXYZ(i, v.x, v.y, v.z);
    along.push(t);
  }
  g.computeVertexNormals();
  const corner = g.index!;
  const a = new THREE.Color(from);
  const b = new THREE.Color(to);
  return dye(g, (_x, _y, _z, i, out) => out.copy(a).lerp(b, along[corner.getX(i)]));
}
const pair = (path: V3[], thick: number, from: string, to: string) => [
  horn(path, thick, from, to),
  horn(
    path.map(([x, y, z]) => [-x, y, z]),
    thick,
    from,
    to,
  ),
];

const hood = (hex: string, seed: number) => [
  plain(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(1, 1.1, 1.02).translate(0, 0.21, 0.025), hex),
  locks(0.35, 0.14, 0.17, 0.225, 1, 13, seed).translate(0, 0, 0.035),
  locks(0.2, -0.03, 0.2, 0.24, 1, 13, seed + 2).translate(0, 0, 0.035),
];

type Sheet = { r: number; y: number };

/** Bends what is drawn flat round the face: `x` to the wearer's right, both in metres from the middle of the sheet. */
function bent(g: THREE.BufferGeometry, s: Sheet, off: number, hex: string): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / s.r;
    p.setXYZ(i, -Math.sin(a) * (s.r + off), p.getY(i) + s.y, -Math.cos(a) * (s.r + off));
    n.setXYZ(i, -Math.sin(a), 0, -Math.cos(a));
  }
  return plain(g, hex);
}
const sheet = (s: Sheet, w: number, h: number, hex: string) => bent(new THREE.PlaneGeometry(w, h, 14, 1), s, 0, hex);
const patch = (s: Sheet, hex: string, pts: [number, number][], off = 0.004) =>
  bent(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))), s, off, hex);
const strip = (s: Sheet, hex: string, x: number, y: number, w: number, h: number, off = 0.003) =>
  bent(new THREE.PlaneGeometry(w, h, 2, 1).translate(x, y, 0), s, off, hex);
const ring = (s: Sheet, hex: string, x: number, y: number, r: number, off: number) => bent(new THREE.CircleGeometry(r, 9).translate(x, y, 0), s, off, hex);

const INK = "#120e0b";

const bark = () => {
  const s = { r: 0.215, y: 0.18 };
  const marks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 34; i++) {
    const w = 0.02 + 0.07 * hash01(i, 1, 7);
    marks.push(
      strip(
        s,
        hash01(i, 2, 7) > 0.45 ? "#4a4036" : "#b7a98e",
        (hash01(i, 3, 7) - 0.5) * 0.4,
        (hash01(i, 4, 7) - 0.5) * 0.4,
        w,
        0.004 + 0.006 * hash01(i, 5, 7),
        0.002,
      ),
    );
  }
  for (let i = 0; i < 9; i++) for (const x of [-0.245, 0.245]) marks.push(strip(s, "#8a2d1c", x, -0.18 + i * 0.045, 0.022, 0.009));
  return mergeGeometries([
    ...hood("#6f5b41", 0.4),
    sheet(s, 0.52, 0.44, "#e4dccb"),
    ...marks,
    patch(s, INK, [
      [-0.115, 0.04],
      [-0.045, 0.028],
      [-0.04, 0.075],
      [-0.108, 0.1],
    ]),
    patch(s, INK, [
      [0.04, 0.045],
      [0.125, 0.05],
      [0.118, 0.085],
      [0.045, 0.092],
    ]),
    patch(s, INK, [
      [-0.12, -0.075],
      [-0.02, -0.115],
      [0.1, -0.135],
      [0.125, -0.115],
      [0.03, -0.085],
      [-0.09, -0.04],
    ]),
    plain(new THREE.ConeGeometry(0.036, 0.19, 4).rotateX(-0.35).translate(0, 0.19, -0.245), "#c8a878"),
    ...pair(
      [
        [0.12, 0.36, 0.02],
        [0.27, 0.4, 0.0],
        [0.37, 0.51, -0.03],
        [0.35, 0.65, -0.08],
      ],
      0.045,
      "#d9cdb2",
      "#2b241d",
    ),
  ]);
};

const sack = () => {
  const s = { r: 0.21, y: 0.21 };
  const eye = (x: number) => [ring(s, "#efe8d6", x, 0.05, 0.043, 0.004), ring(s, INK, x + 0.008, 0.042, 0.019, 0.008)];
  const seams = [-0.19, 0.0, 0.17].map((x) => strip(s, "#7b6a48", x, 0, 0.005, 0.38, 0.002));
  return mergeGeometries([
    ...hood("#8b8069", 1.4),
    sheet(s, 0.48, 0.39, "#a08d67"),
    ...seams,
    strip(s, "#6a7f95", 0.12, -0.1, 0.09, 0.08),
    ...eye(-0.082),
    ...eye(0.082),
    box(0.1, 0.075, 0.27, [0, 0.175, -0.325], "#8a5f36", [0.12, 0, 0]),
    box(0.092, 0.036, 0.23, [0, 0.092, -0.295], "#6d4826", [0.34, 0, 0]),
    box(0.07, 0.02, 0.19, [0, 0.126, -0.31], "#7d2620", [0.22, 0, 0]),
    box(0.03, 0.022, 0.012, [0.026, 0.215, -0.462], INK, [0.12, 0, 0]),
    box(0.03, 0.022, 0.012, [-0.026, 0.215, -0.462], INK, [0.12, 0, 0]),
    locks(0.085, -0.11, 0.02, 0.05, 1, 5, 0.8).translate(0, 0, -0.36),
    ...[-1, 1].map((k) =>
      plain(
        new THREE.ConeGeometry(0.055, 0.22, 5)
          .scale(1, 1, 0.4)
          .rotateZ(k * 1.95)
          .translate(-k * 0.28, 0.27, 0.02),
        "#6d5a3f",
      ),
    ),
    ...pair(
      [
        [0.06, 0.38, 0.0],
        [0.09, 0.53, 0.05],
        [0.12, 0.65, 0.15],
        [0.16, 0.69, 0.29],
      ],
      0.036,
      "#8d8470",
      "#1f1a16",
    ),
  ]);
};

const straw = () => {
  const stalks: THREE.BufferGeometry[] = [];
  const hues = ["#d9b45a", "#c49a3e", "#e6cd84", "#a77f30"];
  const hue = (i: number, k: number) => hues[Math.floor(hash01(i, k, 9) * hues.length)];
  const n = 54;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const drop = 0.58 + 0.12 * hash01(i, 1, 9);
    stalks.push(
      plain(
        new THREE.BoxGeometry(0.034, drop, 0.014)
          .translate(0, -drop / 2, 0)
          .rotateX(-0.44 - 0.07 * hash01(i, 2, 9))
          .translate(0, 0, 0.055)
          .rotateY(a)
          .translate(0, 0.56, 0),
        hue(i, 3),
      ),
    );
    if (i % 2 === 0)
      stalks.push(
        plain(
          new THREE.BoxGeometry(0.02, 0.2 + 0.12 * hash01(i, 4, 9), 0.012)
            .translate(0, 0.1, 0)
            .rotateX(0.32 + 0.35 * hash01(i, 5, 9))
            .rotateY(a)
            .translate(0, 0.55, 0),
          hue(i, 6),
        ),
      );
  }
  const slit = (x: number) => box(0.09, 0.036, 0.03, [x, 0.27, -0.188], INK, [0.45, -x * 4.5, x * 1.5]);
  return mergeGeometries([
    ...stalks,
    plain(new THREE.CylinderGeometry(0.07, 0.235, 0.42, 11).translate(0, 0.32, 0), "#5e4517"),
    plain(new THREE.TorusGeometry(0.064, 0.02, 5, 10).rotateX(Math.PI / 2).translate(0, 0.55, 0), "#8a2d1c"),
    slit(-0.07),
    slit(0.07),
  ]);
};

const soot = () => {
  const s = { r: 0.212, y: 0.21 };
  const eye = (x: number) => [ring(s, "#e8e1d0", x, 0.045, 0.052, 0.004), ring(s, INK, x, 0.045, 0.029, 0.008)];
  const teeth = [-0.075, -0.045, -0.012, 0.028, 0.064].map((x, i) => strip(s, "#e8e1d0", x, -0.1, 0.02, 0.045 - 0.006 * (i % 2), 0.007));
  return mergeGeometries([
    ...hood("#2e2925", 2.2),
    sheet(s, 0.48, 0.38, "#24201d"),
    ...eye(-0.078),
    ...eye(0.078),
    strip(s, INK, 0, -0.1, 0.21, 0.056),
    ...teeth,
    plain(new THREE.SphereGeometry(0.045, 7, 5).scale(1.2, 0.8, 1.2).translate(0, 0.2, -0.225), "#5b2c22"),
    locks(0.08, -0.26, 0.13, 0.18, 0.62, 11, 3.1).translate(0, 0, -0.12),
    horn(
      [
        [0.09, 0.37, 0.0],
        [0.17, 0.47, 0.06],
        [0.29, 0.45, 0.13],
        [0.33, 0.32, 0.09],
        [0.27, 0.24, 0.0],
      ],
      0.052,
      "#6b5d49",
      "#1a1512",
    ),
    plain(new THREE.CylinderGeometry(0.034, 0.048, 0.1, 6).rotateZ(0.5).translate(-0.12, 0.42, 0.01), "#6b5d49"),
  ]);
};

const spare = () => {
  const card = "#b08a58";
  const ladle = (k: number) =>
    [
      new THREE.CylinderGeometry(0.012, 0.014, 0.34, 5).translate(0, 0.17, 0),
      new THREE.SphereGeometry(0.058, 8, 5).scale(1, 1.25, 0.55).translate(0, 0.38, 0),
    ].map((g, i) => plain(g.rotateZ(-k * 0.42).translate(k * 0.12, 0.5, 0.02), i ? "#b98e54" : "#c9a36a"));
  const front = -0.216;
  return mergeGeometries([
    box(0.43, 0.5, 0.42, [0, 0.28, 0], card),
    box(0.43, 0.012, 0.2, [0, 0.572, 0.16], "#a5804f", [-0.45, 0, 0]),
    box(0.055, 0.505, 0.426, [0.05, 0.28, 0.003], "#c9b48c"),
    box(0.436, 0.075, 0.426, [0, 0.085, 0], "#a3271d"),
    box(0.085, 0.052, 0.012, [-0.09, 0.345, front], INK),
    box(0.075, 0.06, 0.012, [0.088, 0.35, front], INK, [0, 0, 0.12]),
    box(0.2, 0.034, 0.012, [0.005, 0.2, front], INK, [0, 0, -0.06]),
    ...ladle(1),
    ...ladle(-1),
  ]);
};

const HEADS: Record<MaskKind, () => THREE.BufferGeometry> = {
  [MASK.bark]: bark,
  [MASK.sack]: sack,
  [MASK.straw]: straw,
  [MASK.soot]: soot,
  [MASK.spare]: spare,
};

/** Sheep come in more than one colour. */
const WOOL: Record<MaskKind, THREE.Color> = {
  [MASK.bark]: new THREE.Color("#fff6e4"),
  [MASK.sack]: new THREE.Color("#b08f6b"),
  [MASK.straw]: new THREE.Color("#e8d3a2"),
  [MASK.soot]: new THREE.Color("#6a5f58"),
  [MASK.spare]: new THREE.Color("#d8d2c8"),
};

export const woolOf = (kind: MaskKind): THREE.Color => new THREE.Color(FLEECE[1]).multiply(WOOL[kind]).multiplyScalar(0.8);

const BODY = newBodyFrame();
const ARM = newArmFrame();
const _m = new THREE.Matrix4();
const _wide = new THREE.Matrix4();
const _size = new THREE.Vector3();
const NONE = new THREE.Matrix4();

/** A barn lantern, hung from the top. */
const lanternFrame = () =>
  mergeGeometries([
    plain(new THREE.TorusGeometry(0.06, 0.006, 4, 10, Math.PI).translate(0, -0.06, 0), "#2a2622"),
    plain(new THREE.ConeGeometry(0.066, 0.05, 8).translate(0, -0.085, 0), "#4b2a20"),
    plain(new THREE.CylinderGeometry(0.066, 0.074, 0.055, 8).translate(0, -0.285, 0), "#4b2a20"),
    ...[0, 1, 2, 3].map((i) => plain(new THREE.BoxGeometry(0.007, 0.16, 0.007).translate(0.06, -0.185, 0).rotateY((i * Math.PI) / 2), "#2a2622")),
  ]);

/** Masks and inside-out coats laid over people that something else has drawn. */
export class Costumes {
  readonly group = new THREE.Group();
  /** how much they shine by themselves, like the people around them */
  readonly glow = { value: 0 };
  readonly lantern = new THREE.Group();
  private readonly heads: (THREE.InstancedMesh | null)[];
  private readonly coats: THREE.InstancedMesh;
  private readonly upper: THREE.InstancedMesh;
  private readonly fore: THREE.InstancedMesh;
  private readonly all: THREE.InstancedMesh[];
  private readonly kept: number[];

  constructor(masks: readonly MaskKind[] = Object.values(MASK)) {
    const wool = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    wool.onBeforeCompile = (sh) => {
      sh.uniforms.uGoatGlow = this.glow;
      sh.fragmentShader = `uniform float uGoatGlow;\n${sh.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uGoatGlow;",
      )}`;
    };
    const mat = artMaterial("fleece", artMaterial("things", wool));
    const mesh = (geo: THREE.BufferGeometry, name: string, cap: number) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.name = name;
      m.count = 0;
      m.visible = false;
      m.castShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    this.group.name = "nuutti-goats";
    this.heads = Object.values(MASK).map((k) => (masks.includes(k) ? mesh(HEADS[k](), `goat-mask-${k}`, k === MASK.spare ? MOST : 1) : null));
    this.coats = mesh(coat(), "goat-coat", MOST);
    this.upper = mesh(upperSleeve(), "goat-sleeve-upper", MOST * 2);
    this.fore = mesh(foreSleeve(), "goat-sleeve-fore", MOST * 2);
    this.all = [...this.heads.filter((m) => m !== null), this.coats, this.upper, this.fore];
    this.kept = this.all.map(() => 0);
    const flame = artMaterial("sparks", new THREE.MeshBasicMaterial({ color: "#ffb35c", toneMapped: false }));
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.15, 8).translate(0, -0.185, 0), flame);
    this.lantern.add(new THREE.Mesh(lanternFrame(), mat), glass);
    this.group.add(this.lantern);
  }

  get worn(): number {
    return this.coats.count;
  }

  begin(): void {
    for (const m of this.all) m.count = 0;
    this.lantern.visible = false;
    this.keep();
  }

  /** What is on so far stays; what is put on later is taken off by `rewind`. */
  keep(): void {
    for (let i = 0; i < this.all.length; i++) this.kept[i] = this.all[i].count;
  }

  rewind(): void {
    for (let i = 0; i < this.all.length; i++) this.all[i].count = this.kept[i];
  }

  put(kind: MaskKind, x: number, y: number, z: number, yaw: number, pose: Pose, look: Partial<Look> | null, under: THREE.Matrix4 = NONE): void {
    const head = this.heads[kind];
    if (!head || this.coats.count >= MOST || head.count >= head.instanceMatrix.count) return;
    const m = placeFigure(BODY, x, y, z, yaw, pose, look);
    const bulk = look?.bulk ?? 1;
    const wool = WOOL[kind];
    this.add(head, BODY.head, under);
    this.add(this.coats, _wide.copy(BODY.torso).scale(_size.set(bulk, 1, bulk)), under, wool);
    if (kind === MASK.bark) {
      placeArm(ARM, BODY.torso, m.pose, true, bulk, m);
      this.lantern.position.set(0, -FARM - 0.07, 0).applyMatrix4(ARM.fore);
      this.lantern.rotation.y = yaw;
      this.lantern.visible = true;
    }
    for (let side = 0; side < 2; side++) {
      placeArm(ARM, BODY.torso, m.pose, side === 0, bulk, m);
      this.add(this.upper, ARM.upper, under, wool);
      this.add(this.fore, ARM.fore, under, wool);
    }
  }

  private add(mesh: THREE.InstancedMesh, at: THREE.Matrix4, under: THREE.Matrix4, tint: THREE.Color | null = null): void {
    if (tint) mesh.setColorAt(mesh.count, tint);
    mesh.setMatrixAt(mesh.count++, _m.multiplyMatrices(under, at));
  }

  end(show: boolean): void {
    this.group.visible = show;
    for (const m of this.all) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of this.all) {
      m.geometry.dispose();
      m.dispose();
    }
    (this.coats.material as THREE.Material).dispose();
    for (const o of this.lantern.children as THREE.Mesh[]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
}
