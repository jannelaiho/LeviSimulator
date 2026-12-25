import * as THREE from "three";
import { artMaterial } from "../../../../game/src/art/hooks";
import { sawGeometry } from "../../../../game/src/fallentree/model";
import { CUT_TOP } from "../../../../game/src/fallentree/pose";
import { mergeOrThrow, prep } from "../../../../game/src/npc/animalRig";

type Ground = (x: number, z: number) => number;
type Geo = THREE.BufferGeometry;

const SNOW = "#e9eff5";
const PINE = "#b98d5c";
const PLANK = "#8d7356";
const GREY_WOOD = "#8f8a82";
const STEEL = "#8f979e";
const IRON = "#2b2d30";
const BRASS = "#c79a3d";
const RED = "#b3372b";

const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, turn = 0): Geo =>
  prep(new THREE.BoxGeometry(w, h, d).rotateY(turn).translate(x, y, z), c);
const post = (r: number, h: number, x: number, y: number, z: number, c: string, seg = 7): Geo =>
  prep(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y + h / 2, z), c);
/** Shovelled snow: a slumped, lumpy pile. */
function heap(r: number, h: number, x: number, y: number, z: number): Geo {
  const g = new THREE.SphereGeometry(r, 13, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const at = g.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const [px, py, pz] = [at.getX(i) / r, at.getY(i) / r, at.getZ(i) / r];
    const lump = 1 + 0.13 * Math.sin(px * 5.3 + x * 7) * Math.sin(pz * 4.7 + z * 5) + 0.08 * Math.sin(px * 11 + pz * 9);
    const slump = 1.18 - 0.4 * py;
    at.setXYZ(i, px * r * slump * lump, py ** 1.25 * h * lump, pz * r * slump * lump);
  }
  g.computeVertexNormals();
  return prep(g.translate(x, y - 0.04, z), SNOW);
}
const UP = new THREE.Vector3(0, 1, 0);
function bar(r: number, from: readonly [number, number, number], to: readonly [number, number, number], c: string, seg = 6): Geo {
  const a = new THREE.Vector3(...from);
  const d = new THREE.Vector3(...to).sub(a);
  const long = d.length();
  return prep(
    new THREE.CylinderGeometry(r, r, long, seg)
      .translate(0, long / 2, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()))
      .translate(a.x, a.y, a.z),
    c,
  );
}

const BOXES = ["#2f5d3a", "#d9d4c6", "#c9a227", "#24272b", "#7c2f26", "#3d5f86", "#8e9499", "#b56a2c", "#4a4f3a"];
function mailboxes(g: Ground): Geo[] {
  const top = 1.02 + g(0, 0.35);
  const out = [box(3.3, 0.04, 0.34, 0, top, 0.35, PLANK), box(3.4, 0.05, 0.4, 0, top + 0.42, 0.37, SNOW)];
  for (const x of [-1.45, 0, 1.45]) out.push(post(0.05, top + 0.42 - g(x, 0.5), x, g(x, 0.5) - 0.1, 0.5, PLANK));
  BOXES.forEach((c, i) => {
    const x = (i - 4) * 0.36;
    const high = 0.3 + 0.03 * ((i * 5) % 3);
    out.push(box(0.27, high, 0.24, x, top + 0.02 + high / 2, 0.36, c), box(0.18, 0.014, 0.012, x, top + high - 0.05, 0.236, "#111111"));
    out.push(box(0.09, 0.07, 0.008, x, top + 0.12, 0.237, "#f2efe6"));
  });
  return out;
}

function digging(g: Ground): Geo[] {
  const out: Geo[] = [];
  for (const [x, z, r] of [
    [-1.9, 0.9, 0.34],
    [-0.1, 0.9, 0.28],
    [1.9, 0.5, 0.36],
    [0.2, -0.9, 0.3],
    [1.75, -1.1, 0.24],
  ])
    out.push(heap(r, r * 0.6, x, g(x, z), z));
  const y = g(0.35, 1.5);
  out.push(
    post(0.06, 1.25, 0.35, y - 0.1, 1.5, GREY_WOOD),
    box(0.26, 0.17, 0.13, 0.35, y + 0.95, 1.4, "#6f8a3f"),
    box(0.28, 0.035, 0.15, 0.35, y + 1.045, 1.4, "#55702f"),
  );
  out.push(box(0.1, 0.05, 0.005, 0.35, y + 0.93, 1.333, "#e8e2cf"));
  return out;
}

function hiding(g: Ground): Geo[] {
  const stake = g(1.5, 0.5);
  const tub = g(0.1, 0.95);
  const pole = g(-1.9, 1.2);
  return [
    post(0.02, 1.7, 1.5, stake - 0.1, 0.5, "#d8641f"),
    prep(new THREE.CylinderGeometry(0.021, 0.021, 0.18, 7).translate(1.5, stake + 1.4, 0.5), "#f1ede0"),
    prep(new THREE.CylinderGeometry(0.2, 0.15, 0.36, 12).translate(0.1, tub + 0.14, 0.95), "#2f6ca3"),
    post(0.11, 2.3, -1.9, pole - 0.1, 1.2, "#6d5138", 9),
    prep(new THREE.SphereGeometry(0.14, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(-1.9, pole + 2.19, 1.2), SNOW),
  ];
}

const LOG_R = 0.17;
function sawing(g: Ground): Geo[] {
  const y = CUT_TOP - LOG_R;
  const log = (x: number, long: number, turn: number, z: number, up: number) =>
    prep(
      new THREE.CylinderGeometry(LOG_R, LOG_R, long, 11)
        .rotateZ(Math.PI / 2)
        .rotateY(turn)
        .translate(x, up, z),
      "#a7a199",
    );
  const out = [log(-0.72, 1.4, 0, 0, y), log(0.72, 1.4, 0, 0, y)];
  for (const x of [-0.95, 0.95])
    for (const s of [-1, 1])
      out.push(bar(0.035, [x, g(x, s * 0.34) - 0.06, s * 0.34], [x, y + 0.2, -s * 0.2], PLANK), bar(0.03, [-0.95, 0.3, s * 0.2], [0.95, 0.3, s * 0.2], PLANK));
  [
    [-2.5, 1.1, 0],
    [-2.12, 1.1, 0],
    [-2.31, 1.1, 1],
    [-2.3, 1.62, 0],
  ].forEach(([x, z, up], i) => {
    const at = g(x, z) + 0.15 + up * 0.31;
    out.push(prep(new THREE.CylinderGeometry(LOG_R, LOG_R, 0.42, 11).rotateX(Math.PI / 2).translate(x, at, z), "#a7a199"));
    out.push(prep(new THREE.CircleGeometry(LOG_R - 0.02, 11).rotateY(Math.PI).translate(x, at, z - 0.214 - i * 0.001), "#d0a56c"));
  });
  out.push(prep(new THREE.ConeGeometry(0.4, 0.09, 9).translate(0, g(0, 0) + 0.02, 0), "#dcbf8e"));
  return out;
}

function stand(g: Ground): Geo[] {
  const x = 0.55;
  const z = -0.75;
  const y = g(x, z);
  return [
    post(0.012, 1.05, x, y, z, IRON),
    ...[0, 2.1, 4.2].map((a) => bar(0.01, [x, y + 0.25, z], [x + Math.sin(a) * 0.27, y - 0.02, z + Math.cos(a) * 0.27], IRON)),
    prep(new THREE.BoxGeometry(0.42, 0.3, 0.012).rotateX(0.35).translate(x, y + 1.14, z), IRON),
    prep(new THREE.BoxGeometry(0.4, 0.27, 0.008).rotateX(0.35).translate(x, y + 1.155, z + 0.014), "#f1eee4"),
  ];
}

function stove(g: Ground): Geo[] {
  const y = Math.max(g(0, -0.7), g(0, 0.9)) + 0.02;
  const out = [
    box(0.72, 0.05, 1.9, 0, y + 0.05, 0.15, "#c2541f"),
    box(0.05, 0.18, 1.9, -0.36, y + 0.13, 0.15, "#c2541f"),
    box(0.05, 0.18, 1.9, 0.36, y + 0.13, 0.15, "#c2541f"),
    prep(new THREE.BoxGeometry(0.72, 0.05, 0.4).rotateX(0.6).translate(0, y + 0.16, -0.93), "#c2541f"),
    box(0.56, 0.62, 0.52, 0, y + 0.42, -0.1, IRON),
    box(0.3, 0.24, 0.02, 0, y + 0.32, -0.37, "#3d4044"),
    box(0.03, 0.09, 0.03, 0.11, y + 0.33, -0.39, STEEL),
    box(0.6, 0.12, 0.56, 0, y + 0.79, -0.1, "#3d4044"),
    prep(new THREE.CylinderGeometry(0.075, 0.075, 1.0, 9).rotateX(Math.PI / 2).translate(-0.14, y + 0.16, 0.66), STEEL),
    box(0.3, 0.26, 0.3, 0.15, y + 0.21, 0.55, "#b08a5a"),
  ];
  for (let i = 0; i < 9; i++)
    out.push(
      prep(
        new THREE.DodecahedronGeometry(0.095).rotateX(i).translate(-0.18 + (i % 3) * 0.18, y + 0.88 + (i % 2) * 0.02, -0.28 + Math.floor(i / 3) * 0.18),
        i % 2 ? "#6c6f73" : "#5a5650",
      ),
    );
  for (const x of [-0.2, 0.2]) out.push(bar(0.012, [x, y + 0.2, -1.05], [x * 0.4, y + 0.06, -1.55], "#d9b13b"));
  return out;
}

const TAPE = "#d63a2e";
function plot(g: Ground): Geo[] {
  const out: Geo[] = [];
  const pegs: [number, number][] = [
    [-0.5, -1.5],
    [-2.3, -1.5],
    [-2.3, 2.3],
    [0.2, 2.3],
    [2.3, 2.3],
    [2.3, -1.5],
    [0.5, -1.5],
  ];
  const tip = ([x, z]: [number, number]): [number, number, number] => [x, g(x, z) + 0.5, z];
  pegs.forEach((p, i) => {
    if (i && i < pegs.length - 1) out.push(post(0.025, 0.65, p[0], g(...p) - 0.1, p[1], PINE));
    if (i) out.push(bar(0.007, tip(pegs[i - 1]), tip(p), TAPE, 4));
  });
  const y = g(0, -1.5);
  for (const x of [-0.47, 0.47]) out.push(box(0.09, 2.2, 0.14, x, y + 1.05, -1.5, PINE));
  out.push(box(1.03, 0.09, 0.14, 0, y + 2.19, -1.5, PINE), box(1.12, 0.05, 0.2, 0, y + 2.26, -1.5, SNOW), box(0.85, 2.04, 0.05, 0, y + 1.08, -1.5, "#7d2f27"));
  for (const h of [0.6, 1.5]) out.push(box(0.6, 0.62, 0.062, 0, y + h, -1.5, "#8d3a30"));
  for (const z of [-1.55, -1.45]) out.push(box(0.12, 0.025, 0.06, 0.32, y + 1.05, z, BRASS));
  const c = g(1.6, 1.7);
  const cloth = "#4f6b57";
  out.push(box(0.78, 0.3, 0.72, 1.6, c + 0.2, 1.7, cloth), box(0.78, 0.62, 0.18, 1.6, c + 0.62, 1.99, cloth), box(0.5, 0.05, 0.5, 1.6, c + 0.37, 1.62, SNOW));
  for (const x of [-0.34, 0.34]) out.push(box(0.14, 0.26, 0.66, 1.6 + x, c + 0.45, 1.68, "#45604d"));
  return out;
}

function catchOfTheDay(g: Ground): Geo[] {
  const x = 1.25;
  const y = g(x, 0.2);
  const fish = (l: number, fx: number, fz: number) => [
    prep(new THREE.SphereGeometry(l / 2, 8, 5).scale(1, 0.28, 0.34).translate(fx, y + 0.31, fz), "#5d6b3c"),
    prep(
      new THREE.ConeGeometry(l * 0.16, l * 0.25, 4)
        .rotateZ(-Math.PI / 2)
        .scale(1, 0.3, 1)
        .translate(fx - l * 0.55, y + 0.31, fz),
      "#c8542e",
    ),
  ];
  return [
    box(0.55, 0.04, 1.35, x, y + 0.05, 0.2, "#23262a"),
    box(0.04, 0.2, 1.35, x - 0.28, y + 0.13, 0.2, "#23262a"),
    box(0.04, 0.2, 1.35, x + 0.28, y + 0.13, 0.2, "#23262a"),
    prep(new THREE.BoxGeometry(0.55, 0.04, 0.32).rotateX(0.7).translate(x, y + 0.13, -0.56), "#23262a"),
    box(0.4, 0.24, 0.42, x, y + 0.18, -0.1, "#a58a5c"),
    ...fish(0.11, x, -0.1),
    bar(0.016, [x - 0.12, y + 0.12, 0.35], [x - 0.12, y + 0.95, 0.72], STEEL),
    bar(0.05, [x - 0.12, y + 0.12, 0.35], [x - 0.12, y + 0.34, 0.45], "#c8281e"),
    prep(new THREE.CylinderGeometry(0.14, 0.12, 0.26, 10).translate(x + 0.1, y + 0.2, 0.55), "#e4e0d4"),
    bar(0.01, [x, y + 0.2, 0.86], [x, y + 0.03, 1.4], "#d9b13b"),
  ];
}

function waxing(g: Ground): Geo[] {
  const top = 0.92;
  const out = [box(1.9, 0.05, 0.14, 0, top, 0, PLANK)];
  for (const x of [-0.75, 0.75]) for (const s of [-1, 1]) out.push(bar(0.03, [x, g(x, s * 0.3) - 0.06, s * 0.3], [x, top, s * 0.04], PLANK));
  out.push(box(1.86, 0.018, 0.045, 0, top + 0.075, 0, "#e8c53a"));
  for (const s of [-1, 1]) out.push(prep(new THREE.BoxGeometry(0.2, 0.018, 0.045).rotateZ(s * 0.35).translate(s * 1.02, top + 0.105, 0), "#e8c53a"));
  for (const x of [-0.6, 0.6]) out.push(box(0.05, 0.05, 0.06, x, top + 0.045, 0, IRON));
  const y = g(-0.95, -0.5);
  out.push(box(0.42, 0.2, 0.24, -0.95, y + 0.07, -0.5, RED), box(0.44, 0.03, 0.26, -0.95, y + 0.18, -0.5, "#8c2a21"));
  ["#2a5aa8", "#6a4a94", "#2a5aa8", "#3a8a58", "#6a4a94"].forEach((c, i) =>
    out.push(prep(new THREE.CylinderGeometry(0.022, 0.022, 0.045, 8).translate(-1.09 + i * 0.07, y + 0.217, -0.5), c)),
  );
  return out;
}

function border(g: Ground): Geo[] {
  const y = g(0, 0.3);
  return [
    post(0.02, 1.35, 0, y - 0.1, 0.4, "#d8641f"),
    prep(new THREE.CylinderGeometry(0.021, 0.021, 0.15, 7).translate(0, y + 1.05, 0.4), "#f1ede0"),
    heap(0.8, 0.85, -2.1, g(-2.1, 1), 1),
    heap(0.5, 0.4, -1.5, g(-1.5, 1.35), 1.35),
    heap(0.8, 0.88, 2.1, g(2.1, 0.9), 0.9),
    heap(0.45, 0.38, 1.55, g(1.55, 1.4), 1.4),
  ];
}

/** What stands on the ground, in metres from the middle of the scene; the road is towards minus z. */
export const PROPS = { mailboxes, digging, hiding, sawing, stand, stove, plot, catch: catchOfTheDay, waxing, border } satisfies Record<
  string,
  (g: Ground) => Geo[]
>;
export type PropName = keyof typeof PROPS;

const BELL = [
  [0.05, 0],
  [0.065, 0.1],
  [0.1, 0.2],
  [0.17, 0.28],
  [0.255, 0.33],
];
/** Open upwards; the lining is the same shape a little narrower and seen from within. */
function bell(wider: number, c: string): Geo {
  const cut = BELL.map(([r, y]) => new THREE.Vector2(r + wider, y));
  return prep(new THREE.LatheGeometry(wider ? cut.reverse() : cut, 16).rotateZ(0.12).translate(-0.16, 0.59, -0.27), c);
}

function tuba(): Geo[] {
  const ring = (r: number, tube: number, x: number, y: number, z: number) =>
    prep(new THREE.TorusGeometry(r, tube, 7, 18).scale(0.75, 1.35, 1).translate(x, y, z), BRASS);
  return [
    ring(0.17, 0.045, 0.02, 0.18, -0.29),
    ring(0.12, 0.03, 0.02, 0.17, -0.36),
    bar(0.05, [-0.13, 0.2, -0.29], [-0.16, 0.6, -0.27], BRASS, 9),
    bell(0, BRASS),
    bell(-0.008, "#8a6622"),
    bar(0.013, [0.08, 0.38, -0.31], [0.01, 0.63, -0.18], BRASS),
    ...[0, 1, 2].map((i) => prep(new THREE.CylinderGeometry(0.019, 0.019, 0.16, 7).translate(0.1 + i * 0.045, 0.27, -0.37), STEEL)),
  ];
}

function clarinet(): Geo[] {
  return [
    bar(0.014, [0, 0.61, -0.18], [0.01, 0.12, -0.4], "#17181a", 8),
    prep(new THREE.CylinderGeometry(0.014, 0.036, 0.09, 10).rotateX(-0.42).translate(0.01, 0.09, -0.415), "#17181a"),
    ...[0.25, 0.45, 0.65].map((k) =>
      prep(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8).rotateX(-0.42).translate(0, 0.61 - 0.49 * k, -0.18 - 0.22 * k), STEEL),
    ),
  ];
}

const accordionRight = (): Geo[] => [
  box(0.12, 0.36, 0.17, 0.15, 0.22, -0.28, RED),
  box(0.05, 0.34, 0.06, 0.2, 0.22, -0.385, "#f1eee4"),
  ...[0, 1, 2, 3, 4, 5].map((i) => box(0.051, 0.018, 0.03, 0.202, 0.09 + i * 0.052, -0.4, "#17181a")),
];
const accordionLeft = (): Geo[] => [
  box(0.1, 0.34, 0.17, -0.16, 0.22, -0.28, RED),
  ...[0, 1, 2].flatMap((i) => [0, 1, 2, 3].map((k) => box(0.006, 0.014, 0.014, -0.213, 0.1 + k * 0.07, -0.33 + i * 0.045, "#f1eee4"))),
];
/** One metre wide; it is drawn as wide as the bellows are open. */
const bellows = (): Geo[] =>
  Array.from({ length: 8 }, (_, i) => box(0.125, i % 2 ? 0.27 : 0.33, i % 2 ? 0.12 : 0.155, -0.4375 + i * 0.125, 0, 0, i % 2 ? "#1d1e20" : "#4a1a16"));

const tyre = (): Geo[] => [
  prep(new THREE.TorusGeometry(0.24, 0.09, 8, 18).rotateX(Math.PI / 2).translate(0, 0.08, 0), "#1c1d1f"),
  prep(new THREE.TorusGeometry(0.24, 0.05, 6, 14).rotateX(Math.PI / 2).translate(0, 0.145, 0), SNOW),
];
/** One metre long towards minus z. */
const line = (): Geo[] => [bar(0.012, [0, 0, 0], [0, 0, -1], "#d9b13b", 5)];
const letter = (): Geo[] => [box(0.2, 0.13, 0.006, -0.05, 0.08, -0.04, "#f4f1e8", 0.7)];
const cork = (): Geo[] => [box(0.09, 0.05, 0.05, 0, 0, 0, "#b98a55")];

const HELD = { tuba, clarinet, accordion: accordionRight, accordionLeft, bellows, tyre, line, letter, cork, saw: () => [sawGeometry()] } satisfies Record<
  string,
  () => Geo[]
>;
export type HeldName = "letter" | "tuba" | "clarinet" | "accordion" | "cork";

const material = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));

function mesh(parts: Geo[], name: string): THREE.Mesh {
  const m = new THREE.Mesh(mergeOrThrow(parts, name), material);
  for (const p of parts) p.dispose();
  m.name = `streetlife-${name}`;
  m.castShadow = m.receiveShadow = true;
  return m;
}

export const buildProps = (name: PropName, ground: Ground): THREE.Mesh => mesh(PROPS[name](ground), name);

/** Something that moves with a person: placed anew each frame by its matrix. */
export function buildHeld(name: keyof typeof HELD): THREE.Mesh {
  const m = mesh(HELD[name](), name);
  m.matrixAutoUpdate = false;
  m.visible = false;
  return m;
}
