import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VehicleKind } from "../sim/vehicle";
import { bevelBox } from "../world/mesh";
import { VMAT, type VShape } from "./vehicleLook";
import { STEERING_WHEEL, wheelTurn } from "./steeringWheel";

type P2 = readonly [number, number];

/** What stands round a driver, in metres of the vehicle: the foot and the top of the windscreen, and the seat (`y`, `z`) the driver's pose is measured from. */
export interface Cabin {
  foot: P2;
  top: P2;
  wide: number;
  seat: { y: number; z: number };
  /** metres from the seat to the wall behind it */
  behind: number;
  /** A back seat and a window behind it, instead of a wall. */
  backSeat: boolean;
  /** metres: how much bonnet there is to look over */
  bonnet: number;
}

const SEAT_BEHIND_SCREEN = 0.95;
/** In a low car friends see the driver sunk behind the dashboard, to fit a hat under the roof: from their own eyes, drivers sit as high as the windscreen lets them. */
const EYES_UNDER_TOP = 0.62;
const DIAL_TOP_KMH: Partial<Record<VehicleKind, number>> = { snowcat: 40 };

export function cabinOf(shape: VShape | undefined, kind: VehicleKind): Cabin | null {
  if (!shape) return null;
  if (shape.body) {
    const [a, b] = shape.body.screen;
    const [foot, top] = a[1] < b[1] ? [a, b] : [b, a];
    const seat = { y: Math.min(foot[1], top[1] - EYES_UNDER_TOP), z: foot[0] + SEAT_BEHIND_SCREEN };
    const backSeat = kind !== "pickup";
    return { foot, top, wide: shape.body.cabinW, seat, behind: backSeat ? 1.25 : 0.35, backSeat, bonnet: foot[0] + shape.L / 2 };
  }
  if (!shape.screen) return null;
  const { y, z, rx, len, w } = shape.screen;
  const up = (Math.sin(-rx) * len) / 2;
  const back = (Math.cos(rx) * len) / 2;
  const foot: P2 = [z - back, y - up];
  return { foot, top: [z + back, y + up], wide: w + 0.2, seat: { y: foot[1], z: foot[0] + SEAT_BEHIND_SCREEN }, behind: 0.35, backSeat: false, bonnet: 0 };
}

const DASH = 0x6e6b67;
const LOWER = 0x474441;
const CLOTH = 0x5f5a53;
const RUBBER = 0x25272a;
const LINING = 0x8d8a83;

function solid(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.getAttribute("position").count;
  const c = new THREE.Color(hex);
  const color = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(color, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  g.setAttribute("dirt", new THREE.BufferAttribute(new Float32Array(n), 1));
  g.deleteAttribute("uv");
  return g;
}
const block = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, r = 0.02) =>
  solid(bevelBox(w, h, d, Math.min(r, w * 0.4, h * 0.4, d * 0.4)).translate(x, y, z), hex);

/** A bar from one point to another, square in section. */
function beam(from: THREE.Vector3, to: THREE.Vector3, w: number, d: number, hex: number): THREE.BufferGeometry {
  const along = new THREE.Vector3().subVectors(to, from);
  const g = new THREE.BoxGeometry(w, along.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
  return solid(g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), hex);
}

function dashboard(c: Cabin): THREE.BufferGeometry[] {
  const [z0, y0] = c.foot;
  const w = c.wide - 0.1;
  const x = STEERING_WHEEL.x;
  const face = z0 + 0.55;
  return [
    block(w, 0.12, 0.5, 0, y0 + 0.075, z0 + 0.3, DASH, 0.05),
    block(0.34, 0.075, 0.2, x, y0 + 0.16, face - 0.14, DASH, 0.035),
    block(0.3, 0.09, 0.02, 0.02, y0 + 0.075, face, RUBBER, 0.008),
    ...[-0.09, -0.03, 0.03, 0.09].map((at) => block(0.004, 0.06, 0.012, 0.02 + at, y0 + 0.075, face + 0.008, LINING, 0.001)),
    block(w * 0.3, 0.012, 0.012, w * 0.3, y0 + 0.05, face + 0.002, LINING, 0.004),
    block(0.2, 0.07, c.seat.z - face, 0.02, y0 + 0.05, (face + c.seat.z) / 2, DASH, 0.03),
    block(0.05, 0.045, 0.22, 0.02, y0 + 0.1, face + 0.28, RUBBER, 0.015),
  ];
}

const KNEE_ROOM = 0.75;
/** radians: a bonnet falls away from the windscreen */
const BONNET_FALL = 0.09;

function walls(c: Cabin): THREE.BufferGeometry[] {
  const [z0, y0] = c.foot;
  const [z1, y1] = c.top;
  const back = c.seat.z + c.behind;
  const h = c.wide / 2;
  const out: THREE.BufferGeometry[] = [
    block(c.wide, KNEE_ROOM, 0.04, 0, y0 - KNEE_ROOM / 2 + 0.05, z0 + 0.5, LOWER),
    block(c.wide, 0.04, back - z0 - 0.4, 0, y0 - KNEE_ROOM, (z0 + 0.4 + back) / 2, LOWER),
    block(c.wide, 0.1, 0.12, 0, y1 + 0.01, z1 + 0.04, LINING),
    block(c.wide, 0.04, back - z1, 0, y1 + 0.05, (z1 + back) / 2, LINING),
  ];
  for (const s of [-1, 1]) {
    const post = (z: number, y: number, toZ: number, toY: number, w: number, d: number) =>
      beam(new THREE.Vector3(s * h, y, z), new THREE.Vector3(s * h, toY, toZ), w, d, LINING);
    out.push(post(z0, y0, z1, y1, 0.1, 0.075));
    out.push(post(c.seat.z + 0.3, y0, c.seat.z + 0.3, y1, 0.06, 0.12));
    out.push(post(back, y0, back, y1, 0.08, 0.16));
    out.push(block(0.05, KNEE_ROOM, back - z0 - 0.4, s * h, y0 - KNEE_ROOM / 2, (z0 + 0.4 + back) / 2, LOWER));
    out.push(block(0.08, 0.1, back - z0, s * h, y0, (z0 + back) / 2, LOWER));
    out.push(block(0.06, 0.09, back - z1, s * h, y1, (z1 + back) / 2, LINING));
    out.push(block(0.46, 0.6, 0.12, s * 0.42, c.seat.y + 0.2, c.seat.z + 0.1, CLOTH, 0.05));
    out.push(block(0.24, 0.16, 0.1, s * 0.42, c.seat.y + 0.56, c.seat.z + 0.16, CLOTH, 0.04));
  }
  const wall = c.backSeat ? y0 : y1;
  out.push(block(c.wide, wall - y0 + KNEE_ROOM, 0.04, 0, (y0 - KNEE_ROOM + wall) / 2, back + 0.02, LOWER));
  if (c.backSeat) out.push(block(c.wide - 0.2, 0.55, 0.14, 0, c.seat.y, back - 0.12, CLOTH, 0.05));
  return out;
}

function dialFace(top: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#101214";
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = g.fillStyle = "#e9e4d4";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "600 13px sans-serif";
  for (let i = 0; i <= DIAL_STEPS; i++) {
    const a = DIAL_FROM + (i / DIAL_STEPS) * DIAL_SWEEP;
    const x = Math.cos(a);
    const y = Math.sin(a);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(128 + x * 50, 64 + y * 50);
    g.lineTo(128 + x * 59, 64 + y * 59);
    g.stroke();
    g.fillText(String(Math.round((i / DIAL_STEPS) * top)), 128 + x * 36, 64 + y * 36);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const DIAL_FROM = Math.PI * 0.75;
const DIAL_SWEEP = Math.PI * 1.5;
const DIAL_STEPS = 6;
const DIAL_W = 0.25;

/** The inside of the vehicle the player drives, drawn only while the camera is at the driver's eyes. */
export class Cockpit {
  readonly group = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly needle: THREE.Mesh;
  private readonly glow = new THREE.MeshBasicMaterial();
  private readonly pointer = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
  private readonly glass: THREE.Mesh;
  private readonly onGlass: THREE.CanvasTexture;
  private readonly pane: THREE.MeshBasicMaterial;
  private readonly dialTop: number;

  constructor(
    readonly cabin: Cabin,
    kind: VehicleKind,
    screen: HTMLCanvasElement,
    paint: THREE.Material,
  ) {
    this.dialTop = DIAL_TOP_KMH[kind] ?? 180;
    const { foot, top, seat, wide, bonnet } = cabin;
    this.group.name = "cockpit";
    this.group.add(new THREE.Mesh(mergeGeometries([...dashboard(cabin), ...walls(cabin)], false), VMAT.matte));
    if (bonnet > 0.4) {
      const lid = solid(bevelBox(wide, 0.08, bonnet, 0.035).translate(0, 0, -bonnet / 2), 0xffffff);
      const mesh = new THREE.Mesh(lid, paint);
      mesh.position.set(0, foot[1] - 0.03, foot[0]);
      mesh.rotation.x = -BONNET_FALL;
      this.group.add(mesh);
    }

    const { x, up, ahead, r, tilt } = STEERING_WHEEL;
    const rim = solid(new THREE.TorusGeometry(r, 0.0185, 6, 24), RUBBER);
    const spokes = [0, Math.PI, -Math.PI / 2].map((a) => solid(new THREE.BoxGeometry(r, 0.03, 0.014).translate(r / 2, 0, 0).rotateZ(a), DASH));
    const hub = solid(new THREE.CylinderGeometry(0.055, 0.062, 0.03, 12).rotateX(Math.PI / 2), DASH);
    this.wheel.add(new THREE.Mesh(mergeGeometries([rim, ...spokes, hub], false), VMAT.matte));
    this.wheel.rotation.order = "XYZ";
    this.wheel.rotation.x = -tilt;
    this.wheel.position.set(x, seat.y + up, seat.z - ahead);
    this.group.add(this.wheel);

    this.glow.map = dialFace(this.dialTop);
    const dials = new THREE.Group();
    dials.add(new THREE.Mesh(new THREE.PlaneGeometry(DIAL_W, DIAL_W / 2), this.glow));
    this.needle = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.005).translate(0.018, 0, 0), this.pointer);
    this.needle.position.z = 0.002;
    dials.add(this.needle);
    dials.position.set(x, foot[1] + 0.165, foot[0] + 0.515);
    dials.rotation.x = -0.3;
    this.group.add(dials);

    this.onGlass = new THREE.CanvasTexture(screen);
    this.onGlass.colorSpace = THREE.SRGBColorSpace;
    this.onGlass.generateMipmaps = false;
    this.onGlass.minFilter = THREE.LinearFilter;
    this.pane = new THREE.MeshBasicMaterial({ map: this.onGlass, transparent: true, depthWrite: false });
    const dz = top[0] - foot[0];
    const dy = top[1] - foot[1];
    this.glass = new THREE.Mesh(new THREE.PlaneGeometry(wide - 0.12, Math.hypot(dz, dy)), this.pane);
    this.glass.position.set(0, (foot[1] + top[1]) / 2, (foot[0] + top[0]) / 2 + 0.03);
    this.glass.rotation.x = Math.atan2(dz, dy);
    this.glass.visible = false;
    this.group.add(this.glass);
  }

  update(steer: number, speed: number, dark: number, dirtyGlass: boolean): void {
    this.wheel.rotation.z = wheelTurn(steer);
    this.needle.rotation.z = -DIAL_FROM - Math.min(1, (Math.abs(speed) * 3.6) / this.dialTop) * DIAL_SWEEP;
    this.glow.color.setScalar(0.55 + 0.2 * dark);
    this.pane.color.setScalar(1 - 0.78 * dark);
    this.glass.visible = dirtyGlass;
    if (dirtyGlass) this.onGlass.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.glow.map?.dispose();
    this.glow.dispose();
    this.pointer.dispose();
    this.onGlass.dispose();
    this.pane.dispose();
  }
}
