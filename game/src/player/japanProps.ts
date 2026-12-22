import * as THREE from "three";
import type { Pose } from "../npc/rig";
import { C, cyl, Proto, rod, type Part } from "../world/mesh";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function meshOf(proto: Proto, material: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(proto.pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(proto.nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(proto.col, 3));
  g.setIndex(new THREE.BufferAttribute(proto.idx, 1));
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  return m;
}

const RIBS = 36;
const ROOF = 0.66;
const RISE = 0.25;
const TOP = 0.98;

/** Janome-gasa: oiled paper over split bamboo, with the white "snake's eye" ring, and an hour of snow on it. */
function umbrella(): Proto {
  const red = C("#8e2a1f");
  const white = C("#eee6d2");
  const parts: Part[] = [];
  const ring = (r0: number, r1: number, color: THREE.Color, lift = 0) => {
    const pos: number[] = [];
    const y = (r: number) => TOP - RISE * (r / ROOF) ** 1.12 + lift;
    for (let i = 0; i < RIBS; i++) {
      const a = (i / RIBS) * Math.PI * 2;
      const b = ((i + 1) / RIBS) * Math.PI * 2;
      const m = (a + b) / 2;
      const p = (r: number, t: number, sag = 0) => [Math.cos(t) * r, y(r) - sag * r, Math.sin(t) * r];
      for (const [u, v] of [
        [a, m],
        [m, b],
      ]) {
        const s0 = u === m ? 0.016 : 0;
        const s1 = v === m ? 0.016 : 0;
        const quad = [p(r0, u, s0), p(r0, v, s1), p(r1, u, s0), p(r1, v, s1)];
        pos.push(...quad[0], ...quad[1], ...quad[2], ...quad[2], ...quad[1], ...quad[3]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    parts.push({ geo: g, color });
  };
  ring(0.02, 0.27, red);
  ring(0.27, 0.41, white);
  ring(0.41, ROOF, red);
  for (let i = 0; i < RIBS; i++) {
    const a = (i / RIBS) * Math.PI * 2;
    const at = (r: number, d: number) => V(Math.cos(a) * r, TOP - RISE * (r / ROOF) ** 1.12 - d, Math.sin(a) * r);
    parts.push({ geo: rod(at(0.03, 0.012), at(ROOF - 0.005, 0.012), 0.0035, 3), color: C("#b08a52") });
    if (i % 2 === 0) parts.push({ geo: rod(V(Math.cos(a) * 0.025, TOP - 0.36, Math.sin(a) * 0.025), at(0.34, 0.014), 0.003, 3), color: C("#7a5a34") });
  }
  parts.push({ geo: cyl(0.0125, 0.0125, 1.22, 8, 0, TOP - 0.6, 0), color: C("#6b4a28") });
  parts.push({ geo: cyl(0.03, 0.03, 0.05, 10, 0, TOP - 0.36, 0), color: C("#1a1310") });
  parts.push({ geo: cyl(0.018, 0.034, 0.07, 10, 0, TOP + 0.02, 0), color: C("#1a1310") });
  const snow = new THREE.SphereGeometry(1, 22, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const sp = snow.getAttribute("position");
  for (let i = 0; i < sp.count; i++) {
    const a = Math.atan2(sp.getZ(i), sp.getX(i));
    const r = Math.hypot(sp.getX(i), sp.getZ(i)) * (0.36 + 0.06 * Math.sin(a * 3 + 1) + 0.03 * Math.sin(a * 7));
    sp.setXYZ(i, Math.cos(a) * r + 0.06, TOP - RISE * (r / ROOF) ** 1.12 + 0.052 * Math.sqrt(Math.max(0, sp.getY(i))), Math.sin(a) * r + 0.04);
  }
  snow.computeVertexNormals();
  parts.push({ geo: snow, color: C("#eef3fa") });
  return new Proto(parts);
}

/** Chochin: the inn's hand lantern, on its bent stick. */
function handLantern(): { frame: Proto; paper: Proto } {
  const black = C("#14100e");
  const frame: Part[] = [
    { geo: rod(V(0, 0, 0.1), V(0, 0.03, -0.3), 0.009, 6), color: C("#3a2a1c") },
    { geo: rod(V(0, 0.03, -0.3), V(0, -0.1, -0.3), 0.003, 4), color: black },
    { geo: cyl(0.062, 0.062, 0.035, 12, 0, -0.115, -0.3), color: black },
    { geo: cyl(0.062, 0.062, 0.035, 12, 0, -0.435, -0.3), color: black },
  ];
  const paper: Part[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const at = (k: number) => 0.062 + 0.062 * Math.sin(Math.PI * (k / n)) ** 0.7;
    const y = -0.13 - (i / n) * 0.29;
    const h = 0.29 / n;
    paper.push({ geo: cyl(at(i) + 0.004, at(i + 0.5), h / 2, 14, 0, y - h / 4, -0.3, true), color: C(i > 5 ? "#c4452c" : "#ffcf90") });
    paper.push({ geo: cyl(at(i + 0.5), at(i + 1) + 0.004, h / 2, 14, 0, y - h * 0.75, -0.3, true), color: C(i > 5 ? "#a83822" : "#f3b468") });
  }
  return { frame: new Proto(frame), paper: new Proto(paper) };
}

const CARRY = { shR: 0.62, elbowR: 1.5, armOutR: 0.12, twistR: 0.15, shL: 0.1, elbowL: 1.35, armOutL: 0.22, twistL: 0.1 };
const CARRY_KEYS = Object.keys(CARRY) as (keyof typeof CARRY)[];

/** What the porter carries: an umbrella in one hand, the inn's lantern in the other. */
export class PorterProps {
  readonly group = new THREE.Group();
  private readonly shade = new THREE.Group();
  private readonly lamp = new THREE.Group();

  constructor() {
    const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.shade.add(meshOf(umbrella(), cloth));
    const { frame, paper } = handLantern();
    const glow = meshOf(paper, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    glow.castShadow = false;
    this.lamp.add(meshOf(frame, cloth), glow);
    this.group.add(this.shade, this.lamp);
  }

  pose(t: Pose): void {
    for (const k of CARRY_KEYS) t[k] = CARRY[k] + (k === "shL" ? t[k] * 0.25 : 0);
  }

  follow(on: boolean, right: THREE.Matrix4, left: THREE.Matrix4, yaw: number): void {
    this.group.visible = on;
    if (!on) return;
    this.shade.position.set(0, -0.1, 0).applyMatrix4(right);
    this.shade.rotation.set(-0.1, yaw, 0.12, "YXZ");
    this.shade.translateY(0.02);
    this.lamp.position.set(0, -0.1, 0).applyMatrix4(left);
    this.lamp.rotation.set(0, yaw + 0.35, 0);
  }
}
