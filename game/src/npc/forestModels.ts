import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("forest model merge failed");
  m.computeBoundingSphere();
  return m;
}
const ell = (rx: number, ry: number, rz: number, c: number, x: number, y: number, z: number, seg = 8) =>
  prep(new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.7))), c)
    .scale(rx, ry, rz)
    .translate(x, y, z);
const snout = (r: number, len: number, c: number, x: number, y: number, z: number, droop = 0, seg = 6) =>
  prep(new THREE.ConeGeometry(r, len, seg), c)
    .rotateX(-Math.PI / 2 - droop)
    .translate(x, y, z);

export function owlPerchGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.035, 0.05, 1.1, 6), 0x3e3026)
      .rotateZ(Math.PI / 2)
      .translate(0.25, -0.045, 0),
    prep(new THREE.CylinderGeometry(0.03, 0.045, 1.0, 6), 0xe8eef6)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.6, 1)
      .translate(0.3, -0.005, 0),
    prep(new THREE.CylinderGeometry(0.012, 0.02, 0.35, 4), 0x3e3026)
      .rotateZ(-0.9)
      .translate(0.62, 0.05, 0.04),
  ]);
}

export function legUnitGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(1, 0.75, 1, 5), 0xffffff).translate(0, -0.5, 0),
    prep(new THREE.SphereGeometry(0.9, 5, 3), 0xffffff)
      .scale(1, 0.6, 1.4)
      .translate(0, -1, -0.3),
  ]);
}

export function tripodGeo(): THREE.BufferGeometry {
  const M = 0x1b1b1e;
  const parts = [ell(0.07, 0.06, 0.1, 0x222226, 0, 1.42, 0, 6), snout(0.04, 0.12, 0x101012, 0, 1.43, -0.12, -0.6, 6)];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    parts.push(
      prep(new THREE.CylinderGeometry(0.012, 0.012, 1.42, 4), M)
        .translate(0, 0.71, 0)
        .rotateX(0.24)
        .rotateY(a)
        .translate(0, 0, 0),
    );
  }
  return merge(parts);
}

export function rifleGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.BoxGeometry(0.04, 0.07, 0.5), 0x5a3a22).translate(0, -0.01, 0.22),
    prep(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 5), 0x1e1e22)
      .rotateX(Math.PI / 2)
      .translate(0, 0.02, -0.35),
    prep(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 6), 0x1e1e22)
      .rotateX(Math.PI / 2)
      .translate(0, 0.07, -0.05),
  ]);
}

export function stickGeo(): THREE.BufferGeometry {
  return merge([
    prep(new THREE.CylinderGeometry(0.008, 0.012, 1.1, 4), 0x6a4a30)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -0.55),
    prep(new THREE.CapsuleGeometry(0.022, 0.13, 3, 6), 0x9a4a2a)
      .rotateX(Math.PI / 2)
      .translate(0, 0, -1.08),
  ]);
}

export function beamGeo(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.9, 6, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -3);
  return g;
}

export function laavuGeo(): THREE.BufferGeometry {
  const LOG = 0x6b4a32,
    LOG2 = 0x5a3c28,
    SNOW = 0xeef3fa,
    ROOF = 0x3a2a20,
    STONE = 0x55524e;
  const parts: THREE.BufferGeometry[] = [];
  const zb = 3.6,
    w = 4.2;
  for (let i = 0; i < 6; i++)
    parts.push(
      prep(new THREE.CylinderGeometry(0.11, 0.11, w, 6), i % 2 ? LOG : LOG2)
        .rotateZ(Math.PI / 2)
        .translate(0, 0.12 + i * 0.2, zb),
    );
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const len = 1.9 - i * 0.25;
      parts.push(
        prep(new THREE.CylinderGeometry(0.1, 0.1, len, 6), i % 2 ? LOG2 : LOG)
          .rotateX(Math.PI / 2)
          .translate(s * (w / 2), 0.12 + i * 0.2, zb - len / 2),
      );
    }
    parts.push(prep(new THREE.CylinderGeometry(0.1, 0.12, 2.6, 6), LOG2).translate(s * (w / 2), 1.3, zb - 1.9));
  }
  const roof = prep(new THREE.BoxGeometry(w + 0.6, 0.12, 2.6), ROOF)
    .rotateX(-0.42)
    .translate(0, 1.95, zb - 0.95);
  const roofSnow = prep(new THREE.BoxGeometry(w + 0.7, 0.25, 2.65), SNOW)
    .rotateX(-0.42)
    .translate(0, 2.13, zb - 0.9);
  parts.push(roof, roofSnow);
  parts.push(prep(new THREE.BoxGeometry(w - 0.3, 0.12, 1.2), 0x7a5a3e).translate(0, 0.35, zb - 0.75));
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    parts.push(
      prep(new THREE.DodecahedronGeometry(0.14, 0), STONE)
        .scale(1, 0.7, 1)
        .translate(Math.cos(a) * 0.55, 0.06, Math.sin(a) * 0.55),
    );
  }
  for (let k = 0; k < 3; k++)
    parts.push(
      prep(new THREE.CylinderGeometry(0.06, 0.07, 0.7, 5), 0x2a1c14)
        .rotateZ(Math.PI / 2 - 0.25)
        .rotateY((k * Math.PI * 2) / 3)
        .translate(0, 0.12, 0),
    );
  for (const s of [-1, 1]) {
    parts.push(
      prep(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 7), LOG)
        .rotateX(Math.PI / 2)
        .translate(s * 1.9, 0.18, -0.2),
    );
    parts.push(prep(new THREE.BoxGeometry(0.3, 0.08, 2.2), SNOW).translate(s * 1.9, 0.38, -0.2));
  }
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 5 - r; c++)
      parts.push(
        prep(new THREE.CylinderGeometry(0.09, 0.09, 0.6, 6), c % 2 ? 0xa07850 : 0x8a6440)
          .rotateX(Math.PI / 2)
          .translate(w / 2 + 0.7 + (c - (4 - r) / 2) * 0.19, 0.09 + r * 0.16, zb - 0.6),
      );
  parts.push(prep(new THREE.BoxGeometry(1.1, 0.12, 0.7), SNOW).translate(w / 2 + 0.7, 0.58, zb - 0.6));
  parts.push(prep(new THREE.CylinderGeometry(2.8, 3.0, 0.04, 16), 0xd2dae6).translate(0, 0.0, 0.4));
  return merge(parts);
}

export function flameGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    parts.push(prep(new THREE.ConeGeometry(0.16, 0.6, 5, 1, true), k === 0 ? 0xffb040 : 0xff7a20).translate(Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08));
  }
  parts.push(prep(new THREE.ConeGeometry(0.08, 0.35, 5, 1, true), 0xfff0a0).translate(0, 0.2, 0));
  return merge(parts);
}
