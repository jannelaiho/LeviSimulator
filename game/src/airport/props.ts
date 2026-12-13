/**
 * The airport hall's own props, drawn by the interior room builder (it is a lazy chunk, so none of this is in the
 * first download). Static parts go into the room's merged geometry; the bags on belt 1 are ONE instanced mesh that
 * an animator moves round the oval, and the arrivals board is one canvas plane. Low graphics: fewer bags.
 */
import * as THREE from "three";
import type { Prop } from "../interiors/layout";
import { plane, wpos, type Ctx } from "../interiors/buildKit";
import { LOW_END } from "../ui/device";
import { BELT_RUN } from "./belt";

type PropFn = (c: Ctx, p: Prop) => void;
const PI = Math.PI;
const STEEL = "#a9b0b6";
const RUBBER = "#24272a";
const BAG_COLOURS = ["#1d5fd6", "#d62828", "#2a2a2a", "#3a6a3a", "#ff7a1a", "#7a3ad6", "#c8c0b0", "#16a6a0", "#e8412c", "#4a4a5a"];
/** belt speed, metres a second */
const BELT_V = 0.42;

/** A point on the stadium-shaped belt centreline at distance `s` along it, into `out` (x, z, heading). */
function beltAt(half: number, r: number, s: number, out: { x: number; z: number; a: number }): void {
  const straight = half * 2;
  const arc = PI * r;
  const per = 2 * straight + 2 * arc;
  s = ((s % per) + per) % per;
  if (s < straight) {
    out.x = -half + s;
    out.z = r;
    out.a = 0;
  } else if ((s -= straight) < arc) {
    const t = s / r;
    out.x = half + Math.sin(t) * r;
    out.z = Math.cos(t) * r;
    out.a = -t;
  } else if ((s -= arc) < straight) {
    out.x = half - s;
    out.z = -r;
    out.a = PI;
  } else {
    const t = (s - straight) / r;
    out.x = -half - Math.sin(t) * r;
    out.z = -Math.cos(t) * r;
    out.a = PI - t;
  }
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** made-up airlines and flights: the joke is in the remarks, not the names */
const FLIGHTS: [string, string, string, string][] = [
  ["LP 404", "HELSINKI", "13:45", "LASKEUTUNUT · LANDED · BELT 1"],
  ["NR 221", "LONDON", "14:05", "LASKEUTUNUT · LANDED · BELT 1"],
  ["LP 9", "MÜNCHEN", "14:20", "MYÖHÄSSÄ · DELAYED (reindeer)"],
  ["QX 76", "AMSTERDAM", "14:50", "ODOTETAAN · EXPECTED 15:40"],
  ["LP 17", "PARIS", "15:10", "LUMIMYRSKY · BLIZZARD"],
  ["SB 3", "MANCHESTER", "16:30", "AIKATAULUN MUK. · ON TIME?"],
];

export const AIRPORT_PROPS: Record<string, PropFn> = {
  carousel(c, p) {
    const b = c.b;
    const w = p.w ?? 7,
      d = p.d ?? 2.6;
    const r = d / 2,
      half = (w - d) / 2;
    // the stand: a steel skirt round a stadium shape, the black rubber belt on top, a raised centre island
    b.push(p.x, 0, p.z, 0);
    b.box(0, 0, 0, w - d, 0.42, d, STEEL);
    for (const s of [-1, 1]) b.cyl(s * half, 0, 0, r, 0.42, STEEL, 18);
    b.box(0, 0.42, 0, w - d, 0.03, d - 0.02, RUBBER);
    for (const s of [-1, 1]) b.cyl(s * half, 0.42, 0, r - 0.01, 0.03, RUBBER, 18);
    b.box(0, 0.45, 0, w - d, 0.28, d - 1.4, "#c4c9ce");
    for (const s of [-1, 1]) b.cyl(s * half, 0.45, 0, r - 0.7, 0.28, "#c4c9ce", 14);
    // slat lines across the rubber so it reads as a belt even when stopped
    for (let x = -half + 0.25; x < half; x += 0.5) for (const z of [-r + 0.35, r - 0.35]) b.box(x, 0.452, z, 0.03, 0.004, 0.62, "#3a3e42");
    b.pop();

    // the bags: one instanced mesh moved round the oval by an animator
    const n = LOW_END ? 6 : 10;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshLambertMaterial();
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = "airport-bags";
    const col = new THREE.Color();
    const size: [number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      mesh.setColorAt(i, col.set(BAG_COLOURS[i % BAG_COLOURS.length]));
      // most are hard cases, a few are long ski bags
      size.push(i % 4 === 3 ? [1.5, 0.22, 0.32] : [0.5 + c.r.next() * 0.25, 0.26 + c.r.next() * 0.1, 0.34 + c.r.next() * 0.12]);
    }
    c.root.add(mesh);
    c.geos.push(geo);
    c.materials.push(mat);
    const per = 4 * half + 2 * PI * (r - 0.35);
    const gap = per / n;
    const at = { x: 0, z: 0, a: 0 };
    const m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      pos = new THREE.Vector3(),
      sc = new THREE.Vector3(),
      up = new THREE.Vector3(0, 1, 0);
    let s0 = 0;
    const place = () => {
      for (let i = 0; i < n; i++) {
        beltAt(half, r - 0.35, s0 + i * gap, at);
        pos.set(p.x + at.x, 0.455, p.z + at.z);
        q.setFromAxisAngle(up, at.a + (i % 3) * 0.12);
        const [sx, sy, sz] = size[i];
        mesh.setMatrixAt(i, m4.compose(pos, q, sc.set(sx, sy, sz)));
      }
      mesh.instanceMatrix.needsUpdate = true;
    };
    place();
    c.anims.push((a) => {
      if (!BELT_RUN.on) return;
      s0 += a.dt * BELT_V;
      place();
    });
  },
  chute(c, p) {
    const b = c.b;
    const w = p.w ?? 1.5,
      d = p.d ?? 4;
    b.push(p.x, 0, p.z, 0);
    b.box(0, 0, 0, w, 0.5, d, STEEL);
    b.box(0, 0.5, 0, w - 0.2, 0.03, d, RUBBER);
    // the wall hatch the bags come through, with its rubber flaps
    b.box(0, 0, -d / 2 + 0.1, w + 0.4, 1.6, 0.2, "#8a9096");
    for (let i = 0; i < 6; i++) b.box(-w / 2 + 0.2 + i * ((w - 0.4) / 5), 0.53, -d / 2 + 0.22, (w - 0.4) / 6, 0.9, 0.02, "#151719");
    b.box(0, 1.45, -d / 2 + 0.22, w, 0.18, 0.04, "#ffd23a");
    b.pop();
  },
  slidingDoor(c, p) {
    const b = c.b;
    const w = p.w ?? 2.4;
    const shut = p.s === "shut";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 2.3, 0, w + 0.3, 0.3, 0.14, "#5a6066");
    for (const s of [-1, 1]) b.box(s * (w / 2 + 0.08), 0, 0, 0.14, 2.3, 0.14, "#5a6066");
    for (const s of [-1, 1]) {
      b.box(s * (w / 4), 0, 0.02, w / 2 - 0.04, 2.28, 0.04, "#9fc4dc", "glass");
      b.box(s * (w / 4), 0.95, 0.05, 0.03, 0.4, 0.03, "#c8ccd0");
    }
    if (shut) b.box(0, 1.0, 0.08, 0.7, 0.16, 0.01, "#d62828", "glow");
    b.pop();
  },
  arrivalsBoard(c, p) {
    const w = p.w ?? 2.8,
      h = p.h ?? 1.4,
      y = p.y ?? 1.7;
    c.b.push(p.x, y - 0.06, p.z, p.yaw);
    c.b.box(0, 0, -0.04, w + 0.12, h + 0.12, 0.08, "#1a1d22");
    c.b.pop();
    const [x, z] = wpos(p, 0, -0.09);
    const tex = canvasTex(1024, 512, (g) => {
      g.fillStyle = "#08142a";
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = "#ffd23a";
      g.font = "bold 44px 'Trebuchet MS', sans-serif";
      g.fillText("SAAPUVAT · ARRIVALS", 28, 58);
      g.fillStyle = "#2a3c5a";
      g.fillRect(20, 76, 984, 3);
      g.font = "30px 'Courier New', monospace";
      FLIGHTS.forEach(([f, from, t, note], i) => {
        const yy = 126 + i * 64;
        g.fillStyle = i % 2 ? "#0c1c38" : "#08142a";
        g.fillRect(20, yy - 38, 984, 60);
        g.fillStyle = "#ffffff";
        g.fillText(t, 30, yy);
        g.fillText(f, 140, yy);
        g.fillText(from, 290, yy);
        g.fillStyle = /LANDED/.test(note) ? "#6ef08a" : "#ffb03a";
        g.fillText(note, 530, yy);
      });
    });
    plane(c, tex, x, y + h / 2, z, p.yaw ?? 0, w, h);
  },
  bagPile(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(-0.4, 0, 0.1, 0.6, 0.7, 0.35, "#4a4a5a");
    b.box(0.25, 0, -0.2, 0.55, 0.55, 0.3, "#d62828");
    b.box(0.1, 0.55, -0.2, 0.45, 0.4, 0.28, "#ffd23a");
    b.box(-0.1, 0, 0.45, 1.4, 0.25, 0.32, "#2a2a2a");
    b.box(0.5, 0, 0.35, 0.35, 0.45, 0.3, "#16a6a0");
    // a single ski boot, unclaimed since 2019
    b.box(-0.55, 0.7, 0.05, 0.3, 0.25, 0.14, "#e8e8e8");
    b.pop();
  },
  nameBoard(c, p) {
    const [x, z] = wpos(p, 0.32, -0.3);
    const tex = canvasTex(256, 128, (g) => {
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 256, 128);
      g.fillStyle = "#1a1a1a";
      g.font = "bold 34px 'Trebuchet MS', sans-serif";
      g.textAlign = "center";
      g.fillText("MR SMITH?", 128, 56);
      g.font = "22px 'Trebuchet MS', sans-serif";
      g.fillText("(any Smith)", 128, 96);
    });
    plane(c, tex, x, 1.25, z, p.yaw ?? 0, 0.5, 0.25, { lit: true });
  },
};
