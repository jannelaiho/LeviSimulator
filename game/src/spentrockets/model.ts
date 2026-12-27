import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { PIECES } from "./limits.ts";
import { type Kind, type Piece, WRAPS } from "./rules";

const WOOD = "#b89a6c";
const SOOT = "#231f1c";
const FOOT = "#3b3d40";
const WRAP = ["#a3312d", "#27508c", "#c79a2e", "#2f7a4d", "#6b3a82"].map((c) => new THREE.Color(c));
const REACH_M = 40;

interface Shape {
  n: number;
  pos: number[];
  nor: number[];
  col: number[];
  wrapped: boolean[];
  /** how far it leans at most, radians */
  leans: number;
}

const along = new THREE.Matrix4().makeRotationZ(-Math.PI / 2);

function shape(leans: number, parts: [geo: THREE.BufferGeometry, color: string | null, x: number, y: number, z: number, lengthways?: boolean][]): Shape {
  const s: Shape = { n: 0, pos: [], nor: [], col: [], wrapped: [], leans };
  const c = new THREE.Color();
  const m = new THREE.Matrix4();
  for (const [geo, color, x, y, z, lengthways] of parts) {
    const g = geo.toNonIndexed();
    if (lengthways) g.applyMatrix4(along);
    g.applyMatrix4(m.makeTranslation(x, y, z));
    s.pos.push(...g.getAttribute("position").array);
    s.nor.push(...g.getAttribute("normal").array);
    if (color) c.set(color);
    for (let i = 0; i < g.getAttribute("position").count; i++) {
      s.col.push(c.r, c.g, c.b);
      s.wrapped.push(!color);
    }
    s.n += g.getAttribute("position").count;
    g.dispose();
    geo.dispose();
  }
  return s;
}

const tube = (r: number, len: number, sides: number, flare = r) => new THREE.CylinderGeometry(flare, r, len, sides, 1, true);

function shapes(): Record<Kind, Shape> {
  return {
    stick: shape(0.5, [
      [new THREE.BoxGeometry(0.95, 0.02, 0.02), WOOD, 0.475, 0.032, 0.042],
      [tube(0.032, 0.15, 7), null, 0.135, 0.032, 0, true],
      [tube(0.032, 0.06, 7, 0.045), SOOT, 0.03, 0.032, 0, true],
    ]),
    cake: shape(0.22, [
      [new THREE.BoxGeometry(0.26, 0.18, 0.26), null, 0, 0.085, 0],
      [new THREE.BoxGeometry(0.22, 0.016, 0.22), SOOT, 0, 0.176, 0],
    ]),
    tube: shape(1.25, [
      [new THREE.BoxGeometry(0.016, 0.16, 0.16), FOOT, 0.008, 0.075, 0],
      [tube(0.04, 0.32, 8), null, 0.176, 0.075, 0, true],
      [tube(0.043, 0.06, 8), SOOT, 0.366, 0.075, 0, true],
    ]),
  };
}

/** A standing tube is rare: most have fallen over. */
const leanOf = (p: Piece, s: Shape): number => (p.kind === "tube" ? (p.lean > 0.7 ? s.leans : 0) : p.lean * s.leans);

/** All the pieces in one mesh with room for every piece, so that showing or hiding one makes nothing new. */
export class Litter {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly shapes = shapes();
  private readonly slot = Math.max(...Object.values(this.shapes).map((s) => s.n));
  private readonly pos = new THREE.BufferAttribute(new Float32Array(PIECES * this.slot * 3), 3);
  private readonly nor = new THREE.BufferAttribute(new Float32Array(PIECES * this.slot * 3), 3);
  private readonly col = new THREE.BufferAttribute(new Float32Array(PIECES * this.slot * 3), 3);
  private readonly m = new THREE.Matrix4();
  private readonly turn = new THREE.Euler(0, 0, 0, "YZX");
  private readonly v = new THREE.Vector3();

  constructor(cx: number, cy: number, cz: number) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", this.pos);
    geo.setAttribute("normal", this.nor);
    geo.setAttribute("color", this.col);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), REACH_M);
    this.mesh = new THREE.Mesh(geo, artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    this.mesh.position.set(cx, cy, cz);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    this.mesh.name = "spent-rockets";
    this.mesh.updateMatrixWorld(true);
  }

  write(pieces: readonly (Piece | null)[], shown: number, heightAt: (x: number, z: number) => number): void {
    const { pos, nor, col, slot, m, v } = this;
    const at = this.mesh.position;
    for (let i = 0; i < PIECES; i++) {
      const p = pieces[i];
      const from = i * slot;
      if (!p || !((shown >> i) & 1)) {
        (pos.array as Float32Array).fill(0, from * 3, (from + slot) * 3);
        continue;
      }
      const s = this.shapes[p.kind];
      const wrap = WRAP[p.wrap % WRAPS];
      m.makeRotationFromEuler(this.turn.set(0, p.yaw, leanOf(p, s)));
      m.setPosition(p.x - at.x, heightAt(p.x, p.z) - at.y, p.z - at.z);
      for (let k = 0; k < slot; k++) {
        const j = from + k;
        if (k >= s.n) {
          pos.setXYZ(j, 0, 0, 0);
          continue;
        }
        v.set(s.pos[k * 3], s.pos[k * 3 + 1], s.pos[k * 3 + 2]).applyMatrix4(m);
        pos.setXYZ(j, v.x, v.y, v.z);
        v.set(s.nor[k * 3], s.nor[k * 3 + 1], s.nor[k * 3 + 2]).transformDirection(m);
        nor.setXYZ(j, v.x, v.y, v.z);
        if (s.wrapped[k]) col.setXYZ(j, wrap.r, wrap.g, wrap.b);
        else col.setXYZ(j, s.col[k * 3], s.col[k * 3 + 1], s.col[k * 3 + 2]);
      }
    }
    pos.needsUpdate = nor.needsUpdate = col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
