/**
 * (things) Low-poly street machines: the Nosto ATM (a free-standing kiosk) and the Automaatti vending machine.
 * All machines are baked into two meshes in world space: the bodies (Lambert, vertex colours) and the lit faces
 * (one canvas atlas, MeshBasicMaterial whose colour main.ts / index.ts dims by day and brightens at night: the glow
 * without a real light).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type MachineKind = "atm" | "vend";

export interface MachineSpot {
  id: string;
  kind: MachineKind;
  name: string;
  x: number;
  y: number;
  z: number;
  /** front faces (sin yaw, cos yaw) */
  yaw: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  return g;
}

/** a quad facing +z with the uv rect [u0, v0, u1, v1] of the atlas */
function face(w: number, h: number, x: number, y: number, z: number, uv: [number, number, number, number]): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h).translate(x, y, z);
  const a = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) ? uv[2] : uv[0], a.getY(i) ? uv[3] : uv[1]);
  return g;
}

function bodyParts(kind: MachineKind): THREE.BufferGeometry[] {
  if (kind === "atm")
    return [
      box(0.78, 1.55, 0.6, 0, 0.775, 0, "#1d3f73"), // kiosk
      box(0.84, 0.12, 0.66, 0, 1.6, 0, "#e8b400"), // yellow lid
      box(0.84, 0.36, 0.08, 0, 1.86, -0.27, "#e8b400"), // sign board
      box(0.6, 0.06, 0.18, 0, 1.0, 0.36, "#2a2e33"), // keypad shelf
      box(0.9, 0.12, 0.7, 0, 1.69, 0.02, "#f2f4f6"), // snow on the lid
    ];
  return [
    box(1.0, 1.9, 0.78, 0, 0.95, 0, "#b3202a"), // cabinet
    box(0.92, 0.18, 0.06, 0, 0.22, 0.4, "#202326"), // pick-up flap
    box(1.06, 0.1, 0.84, 0, 1.95, 0, "#f2f4f6"), // snow
    box(0.18, 0.5, 0.04, 0.33, 0.95, 0.4, "#2a2e33"), // coin panel
  ];
}

function faceParts(kind: MachineKind): THREE.BufferGeometry[] {
  if (kind === "atm")
    return [
      face(0.78, 0.32, 0, 1.86, -0.225, [0, 0, 0.5, 0.25]), // NOSTO sign
      face(0.44, 0.34, 0, 1.25, 0.305, [0, 0.25, 0.5, 0.5]), // screen
    ];
  return [face(0.62, 1.3, -0.12, 1.15, 0.395, [0.5, 0, 1, 1])]; // glass front with the snacks
}

let tex: THREE.CanvasTexture | null = null;
function atlas(): THREE.CanvasTexture {
  if (tex) return tex;
  const W = 512,
    H = 512;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d")!;
  // ATM sign (v 0..0.25 = bottom quarter of the left half; canvas y is flipped)
  g.fillStyle = "#e8b400";
  g.fillRect(0, H * 0.75, W / 2, H * 0.25);
  g.fillStyle = "#1d3f73";
  g.font = "bold 70px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("NOSTO", W / 4, H * 0.875);
  // ATM screen
  g.fillStyle = "#3a8fd8";
  g.fillRect(0, H * 0.5, W / 2, H * 0.25);
  g.fillStyle = "#e9f4ff";
  g.font = "bold 30px sans-serif";
  g.fillText("TERVETULOA", W / 4, H * 0.59);
  g.font = "22px sans-serif";
  g.fillText("insert card · syötä kortti", W / 4, H * 0.67);
  // vending glass: shelves of colourful snacks
  g.fillStyle = "#1a2430";
  g.fillRect(W / 2, 0, W / 2, H);
  const cols = ["#2a6cff", "#ffcf33", "#ff5a3c", "#3cc46a", "#ff7ad9", "#e8e8e8", "#8a4f2a"];
  let k = 0;
  for (let row = 0; row < 6; row++) {
    const y = 24 + row * 80;
    g.fillStyle = "#59626e";
    g.fillRect(W / 2 + 10, y + 58, W / 2 - 20, 6);
    for (let c = 0; c < 4; c++) {
      g.fillStyle = cols[(k++ * 3 + row) % cols.length];
      const x = W / 2 + 20 + c * 58;
      if ((row + c) % 3 === 0)
        g.fillRect(x + 8, y + 6, 30, 52); // cans
      else g.fillRect(x, y + 22, 46, 36); // packets
    }
  }
  g.fillStyle = "rgba(200,230,255,0.12)";
  g.fillRect(W / 2, 0, W / 6, H);
  tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MachineView {
  readonly group = new THREE.Group();
  readonly faceMat: THREE.MeshBasicMaterial;
  constructor(spots: MachineSpot[]) {
    this.group.name = "things-machines";
    this.faceMat = new THREE.MeshBasicMaterial({ map: atlas(), color: 0x9aa4ae });
    if (!spots.length) return;
    const bodies: THREE.BufferGeometry[] = [];
    const faces: THREE.BufferGeometry[] = [];
    for (const s of spots) {
      _m.compose(_v.set(s.x, s.y, s.z), _q.setFromEuler(_e.set(0, s.yaw, 0)), _s);
      for (const g of bodyParts(s.kind)) bodies.push(g.applyMatrix4(_m));
      for (const g of faceParts(s.kind)) faces.push(g.applyMatrix4(_m));
    }
    const body = new THREE.Mesh(mergeGeometries(bodies, false)!, new THREE.MeshLambertMaterial({ vertexColors: true }));
    body.name = "things-machine-bodies";
    const front = new THREE.Mesh(mergeGeometries(faces, false)!, this.faceMat);
    front.name = "things-machine-faces";
    for (const m of [body, front]) {
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.group.add(m);
    }
    for (const g of [...bodies, ...faces]) g.dispose();
  }
  /** 0 = day … 1 = night: the lit faces brighten */
  setNight(n: number): void {
    const k = 0.62 + 0.5 * n;
    this.faceMat.color.setRGB(k, k, k);
  }
}
