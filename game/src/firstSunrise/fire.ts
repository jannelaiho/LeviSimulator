import * as THREE from "three";
import { flameMesh } from "../world/flame";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";

const LOG = "#4a3424";
const SOOT = "#17161a";
const BIRCH = "#cfc6b4";

function tinted(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const n = flat.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

const log = (length: number, yaw: number, x: number, z: number, y = 0.07) =>
  tinted(
    new THREE.CylinderGeometry(0.06, 0.07, length, 6)
      .rotateZ(Math.PI / 2)
      .rotateY(yaw)
      .translate(x, y, z),
    LOG,
  );

function camp(): THREE.BufferGeometry {
  return mergeGeometries([
    log(0.9, 0.2, 0, 0.12),
    log(0.85, -0.25, 0, -0.14),
    log(0.7, 1.5, 0.05, 0, 0.18),
    tinted(new THREE.CylinderGeometry(0.02, 0.03, 1.9, 5).rotateZ(-0.95).translate(-0.72, 0.6, 0), BIRCH),
    tinted(new THREE.CylinderGeometry(0.09, 0.12, 0.19, 10).translate(0.02, 0.66, 0), SOOT),
    tinted(new THREE.CylinderGeometry(0.018, 0.03, 0.15, 5).rotateZ(-0.8).translate(0.17, 0.7, 0), SOOT),
    tinted(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 4).translate(0.02, 0.99, 0), SOOT),
    tinted(new THREE.TorusGeometry(0.1, 0.009, 4, 10, Math.PI).translate(0.02, 0.76, 0), SOOT),
  ]);
}

export class CoffeeFire {
  readonly group = new THREE.Group();
  private readonly flame = flameMesh(0.17, 0.5, 0.3);
  private readonly solid: THREE.Mesh;

  constructor() {
    this.group.name = "sunrise-fire";
    this.solid = new THREE.Mesh(camp(), artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.flame.position.y = 0.1;
    this.group.add(this.solid, this.flame);
    this.group.visible = false;
  }

  dispose(): void {
    this.solid.geometry.dispose();
    (this.solid.material as THREE.Material).dispose();
    this.flame.geometry.dispose();
  }
}
