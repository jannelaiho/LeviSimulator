import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { type InstancePart, instancePart } from "./bendyPoles";
import { RUN_SHAPE, type Shape, traceShape } from "../comfort/shapes";
import type { Difficulty } from "../types";
import { onPrefs, prefs } from "../ui/prefs";

const R = 0.26;
const RIM = 1.32;
const Y = 1.7;
/** half the thickness, wider than a pole is in a storm */
const OUT = 0.09;
const ROUND = 6;

export interface PoleMark {
  x: number;
  y: number;
  z: number;
  /** direction of the run */
  yaw: number;
  difficulty: Difficulty;
  color: string;
}

function outline<P extends THREE.Path>(path: P, shape: Shape, r: number): P {
  traceShape(
    {
      moveTo: (x, y) => void path.moveTo(x, -y),
      lineTo: (x, y) => void path.lineTo(x, -y),
      arc: (x, y, rad, a, b) => void path.absarc(x, -y, rad, a, b, false),
      rect: (x, y, w, h) =>
        void path
          .moveTo(x, -y)
          .lineTo(x, -y - h)
          .lineTo(x + w, -y - h)
          .lineTo(x + w, -y),
      closePath: () => path.closePath(),
    },
    shape,
    0,
    0,
    r,
  );
  return path;
}

function painted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  return g.setAttribute("color", new THREE.BufferAttribute(a, 3));
}

export function plateGeometry(shape: Shape, color: string): THREE.BufferGeometry {
  const fill = outline(new THREE.Shape(), shape, R);
  const rim = outline(new THREE.Shape(), shape, R * RIM);
  rim.holes.push(outline(new THREE.Path(), shape, R));
  const face = mergeGeometries([painted(new THREE.ShapeGeometry(fill, ROUND), color), painted(new THREE.ShapeGeometry(rim, ROUND), "#ffffff")]);
  face.translate(0, 0, OUT);
  const plate = mergeGeometries([face, face.clone().rotateY(Math.PI)]);
  return plate.translate(0, Y, 0);
}

/** Plates on the slope poles with the shape the map has for each grade, shown with "Shapes beside colours". */
export function mountPoleShapes(group: THREE.Group, marks: readonly PoleMark[]): (mark: number) => InstancePart | null {
  let plates: THREE.Group | null = null;
  const where: InstancePart[] = [];
  const show = () => {
    if (prefs.shapes && !plates) group.add((plates = build(marks, where)));
    if (plates) plates.visible = prefs.shapes;
  };
  show();
  onPrefs(show);
  return (mark) => where[mark] ?? null;
}

function build(marks: readonly PoleMark[], where: InstancePart[]): THREE.Group {
  const out = new THREE.Group();
  out.name = "piste-shapes";
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#222222" });
  artMaterial("signs", mat);
  const m = new THREE.Matrix4();
  for (const d of new Set(marks.map((k) => k.difficulty))) {
    const mine = marks.filter((k) => k.difficulty === d);
    const mesh = new THREE.InstancedMesh(plateGeometry(RUN_SHAPE[d].shape, mine[0].color), mat, mine.length);
    mesh.name = `piste-shapes-${d}`;
    mine.forEach((k, i) => {
      mesh.setMatrixAt(i, m.makeRotationY(k.yaw).setPosition(k.x, k.y, k.z));
      where[marks.indexOf(k)] = instancePart(mesh, i);
    });
    mesh.computeBoundingSphere();
    out.add(mesh);
  }
  return out;
}
