/**
 * (clubs) Props for the per-concept nightclubs (interiors/clubs.ts). Static geometry goes into the room's
 * merged GeoBag (no extra draw calls); every animated effect is ONE mesh: the lit tile floor and the moving
 * heads are InstancedMeshes, the mirror-ball specks one Points cloud, the haze one billboard shader mesh, the
 * strobe heads one mesh, the LED wall / karaoke screen one canvas plane. Phones (LOW_END) get fewer of each.
 * All light shows run on the real music beat / bar (audio.musicBeat / musicBar via AnimCtx).
 */
import * as THREE from "three";
import { GeoBag } from "./geo";
import type { Prop } from "./layout";
import { mats, plane, shade, wpos, type Ctx } from "./build";
import { strobeLevel } from "./clubFx";
import { LOW_END } from "../ui/device";

type PropFn = (c: Ctx, p: Prop) => void;
const PI = Math.PI;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext("2d")!];
}
function canvasTex(cv: HTMLCanvasElement, nearest = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) t.magFilter = THREE.NearestFilter;
  return t;
}
/** soft round dot (specks, haze) */
let _dot: THREE.CanvasTexture | null = null;
function dotTex(): THREE.CanvasTexture {
  if (_dot) return _dot;
  const [cv, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.55)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  _dot = canvasTex(cv);
  return _dot;
}

const PALETTES: Record<string, string[]> = {
  retro: ["#ff2fae", "#2fe6ff", "#ffd23a", "#7a3aff", "#36ff7a", "#ff6a2a"],
  techno: ["#ffffff", "#ff1a1a", "#ffffff", "#ff1a1a"],
  warm: ["#ffb040", "#ff6a2a", "#ffd27a", "#ff3a2a"],
};

export const CLUB_PROPS: Record<string, PropFn> = {
  // ---------------------------------------------------------------- disco
  /** retro light-up dance floor: frosted tiles in a black grid, Saturday-night patterns that change every 4 bars */
  discoFloor(c, p) {
    const w = Math.round(p.w ?? 8),
      d = Math.round(p.d ?? 6);
    const g = new THREE.BoxGeometry(0.9, 0.05, 0.9);
    const m = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    const im = new THREE.InstancedMesh(g, m, w * d);
    const mx = new THREE.Matrix4();
    const col = new THREE.Color(0);
    let i = 0;
    for (let a = 0; a < w; a++)
      for (let k = 0; k < d; k++) {
        mx.makeTranslation(p.x - w / 2 + 0.5 + a, 0.0, p.z - d / 2 + 0.5 + k);
        im.setMatrixAt(i, mx);
        im.setColorAt(i++, col);
      }
    im.name = "club-discoFloor";
    c.root.add(im);
    c.geos.push(g);
    c.materials.push(m);
    c.b.box(p.x, -0.02, p.z, w + 0.2, 0.03, d + 0.2, "#060606");
    c.b.box(p.x, 0.0, p.z - d / 2 - 0.08, w + 0.3, 0.05, 0.08, "#c0c0c8"); // chrome edge
    c.b.box(p.x, 0.0, p.z + d / 2 + 0.08, w + 0.3, 0.05, 0.08, "#c0c0c8");
    const pal = ["#ff2a8a", "#ffd21a", "#2ad6ff", "#9a3aff", "#2aff7a", "#ff7a1a"].map((h) => new THREE.Color(h));
    let acc = 0;
    c.anims.push(({ t, dt, beat, bar }) => {
      acc += dt;
      if (acc < 1 / 30) return;
      acc = 0;
      const mode = Math.floor(bar / 4) % 4;
      const step = Math.floor(bar * 4);
      let j = 0;
      for (let a = 0; a < w; a++)
        for (let k = 0; k < d; k++) {
          let ci: number, l: number;
          if (mode === 0) {
            // classic checker, swaps on every kick
            const on = ((a + k + Math.floor(bar * 2)) & 1) === 0;
            ci = (a * 3 + k * 5) % pal.length;
            l = on ? 0.55 + 0.45 * beat : 0.08;
          } else if (mode === 1) {
            // diagonal chase
            const ph = (((a + k - step) % 6) + 6) % 6;
            ci = ((a + k) >> 1) % pal.length;
            l = ph === 0 ? 1 : ph === 1 ? 0.45 : 0.08;
          } else if (mode === 2) {
            // ripple from the centre
            const rr = Math.hypot(a - w / 2 + 0.5, k - d / 2 + 0.5);
            ci = Math.floor(rr + bar) % pal.length;
            l = 0.15 + 0.85 * Math.max(0, Math.sin(rr * 1.6 - t * 7));
          } else {
            // sparkle: random tiles on each 16th
            const hsh = Math.imul((a * 73856093) ^ (k * 19349663) ^ (step * 83492791), 2654435761) >>> 0;
            ci = hsh % pal.length;
            l = hsh % 5 === 0 ? 1 : 0.1 + 0.25 * beat;
          }
          col.copy(pal[ci]).multiplyScalar(l);
          im.setColorAt(j++, col);
        }
      im.instanceColor!.needsUpdate = true;
    });
  },
  /** light specks from the mirror ball, swept over walls / floor / ceiling (projected onto the room box) */
  ballSpecks(c, p) {
    const n = Math.round((p.n ?? 160) * (LOW_END ? 0.4 : 1));
    const W = p.w ?? 20,
      D = p.d ?? 15,
      H = p.h ?? 4.5;
    const bx = p.x,
      by = p.y ?? 3.5,
      bz = p.z;
    const dirs = new Float32Array(n * 3);
    const pos = new Float32Array(n * 3);
    const colA = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // biased downward: most specks land on the walls and floor
      const y = -0.15 - Math.random() * 0.85 + (i % 5 === 0 ? 0.9 : 0);
      const a = Math.random() * PI * 2;
      const rr = Math.sqrt(Math.max(0, 1 - y * y));
      dirs.set([Math.cos(a) * rr, y, Math.sin(a) * rr], i * 3);
      const tint = [1, 1, 1, 1, 0.85, 0.9][i % 6];
      colA.set([1, tint, i % 7 === 0 ? 0.75 : 1], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(colA, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, H / 2, 0), Math.hypot(W, D, H));
    const m = new THREE.PointsMaterial({
      size: 0.12,
      map: dotTex(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.9,
    });
    const pts = new THREE.Points(g, m);
    pts.name = "club-specks";
    pts.renderOrder = 3;
    c.root.add(pts);
    c.geos.push(g);
    c.materials.push(m);
    const x0 = -W / 2 + 0.05,
      x1 = W / 2 - 0.05,
      z0 = -D / 2 + 0.05,
      z1 = D / 2 - 0.05;
    c.anims.push(({ t, beat }) => {
      const a = t * 0.8;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      for (let i = 0; i < n; i++) {
        const dx0 = dirs[i * 3],
          dy = dirs[i * 3 + 1],
          dz0 = dirs[i * 3 + 2];
        const dx = dx0 * ca - dz0 * sa,
          dz = dx0 * sa + dz0 * ca;
        let k = 1e9;
        if (dx > 1e-4) k = Math.min(k, (x1 - bx) / dx);
        else if (dx < -1e-4) k = Math.min(k, (x0 - bx) / dx);
        if (dz > 1e-4) k = Math.min(k, (z1 - bz) / dz);
        else if (dz < -1e-4) k = Math.min(k, (z0 - bz) / dz);
        if (dy > 1e-4) k = Math.min(k, (H - 0.05 - by) / dy);
        else if (dy < -1e-4) k = Math.min(k, (0.03 - by) / dy);
        pos[i * 3] = bx + dx * k;
        pos[i * 3 + 1] = by + dy * k;
        pos[i * 3 + 2] = bz + dz * k;
      }
      g.attributes.position.needsUpdate = true;
      m.opacity = 0.7 + 0.3 * beat;
    });
  },
  /** moving-head beams: one InstancedMesh of soft cones, palette by p.s (retro / techno / warm) */
  spotBeams(c, p) {
    const n = Math.max(2, Math.round((p.n ?? 6) * (LOW_END ? 0.5 : 1)));
    const cols = PALETTES[p.s ?? "retro"] ?? PALETTES.retro;
    const len = (p.y ?? 4) + 0.2;
    const g = new THREE.CylinderGeometry(0.03, 0.55, len, 12, 1, true);
    g.translate(0, -len / 2, 0);
    // brighter at the lens, fading to the floor
    const pa = g.getAttribute("position");
    const ca = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const k = 1 - Math.min(1, -pa.getY(i) / len) * 0.8;
      ca.set([k, k, k], i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(ca, 3));
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: p.s === "techno" ? 0.16 : 0.2,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const im = new THREE.InstancedMesh(g, m, n);
    im.name = "club-beams";
    im.renderOrder = 2;
    im.frustumCulled = false;
    const heads: [number, number][] = [];
    const W = p.w ?? 6,
      D = p.d ?? 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + 0.3;
      const hx = p.x + (Math.cos(a) * W) / 2,
        hz = p.z + (Math.sin(a) * D) / 2;
      heads.push([hx, hz]);
      im.setColorAt(i, new THREE.Color(cols[i % cols.length]));
      c.b.box(hx, (p.y ?? 4) - 0.28, hz, 0.26, 0.28, 0.26, "#1a1a1a");
      c.b.cyl(hx, (p.y ?? 4) - 0.3, hz, 0.08, 0.02, cols[i % cols.length], 8, "glow");
    }
    c.root.add(im);
    c.geos.push(g);
    c.materials.push(m);
    const o = new THREE.Object3D();
    const techno = p.s === "techno";
    c.anims.push(({ t, beat, bar }) => {
      const b16 = Math.floor(bar * 4);
      for (let i = 0; i < n; i++) {
        let rx: number,
          rz: number,
          on = true;
        if (techno) {
          // snap to a new pose every beat, pairs alternate; all in on the drop
          const step = Math.floor((bar * 4) / 2) + i * 7;
          rx = Math.sin(step * 1.7) * 0.55;
          rz = Math.cos(step * 2.3) * 0.55;
          on = ((i + Math.floor(bar * 4)) & 1) === 0 || strobeLevel(bar, beat) > 0.5;
        } else {
          rx = Math.sin(t * (0.7 + i * 0.13) + i) * 0.55;
          rz = Math.cos(t * (0.9 + i * 0.11) + i * 2) * 0.55;
          on = (b16 + i) % 8 !== 0 || beat > 0.5;
        }
        o.position.set(heads[i][0], p.y ?? 4, heads[i][1]);
        o.rotation.set(rx, 0, rz);
        o.scale.setScalar(on ? 1 : 0.0001);
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    });
  },
  /** a karaoke screen with a highlight sweeping through the (original, terrible) lyrics */
  karaokeScreen(c, p) {
    const [cv, g] = canvas(512, 256);
    const tx = canvasTex(cv);
    const w = p.w ?? 4,
      h = p.h ?? 2;
    const [x, z] = wpos(p, 0, -0.03);
    plane(c, tx, x, (p.y ?? 1) + h / 2, z, p.yaw ?? 0, w, h);
    const LYR = [
      ["PORSAS, PORSAS,", "DANCE ALL NIGHT"],
      ["PINK NEON PIGGY", "SHINING SO BRIGHT"],
      ["HAALARIT ON AND", "THE FLOOR IS LIT"],
      ["OINK OINK BABY", "THIS IS IT!"],
    ];
    let acc = 1;
    c.anims.push(({ dt, bar, beat }) => {
      acc += dt;
      if (acc < 1 / 10) return;
      acc = 0;
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0, "#2a0a4a");
      gr.addColorStop(1, "#0a0420");
      g.fillStyle = gr;
      g.fillRect(0, 0, 512, 256);
      // star field
      for (let i = 0; i < 30; i++) {
        g.fillStyle = `rgba(255,255,255,${0.2 + ((i * 37 + Math.floor(bar * 4)) % 7) / 10})`;
        g.fillRect((i * 97) % 512, (i * 53) % 150, 2, 2);
      }
      const bb = Number.isFinite(bar) ? Math.abs(bar) : 0; // musicBar can be negative / NaN between songs
      const verse = LYR[Math.floor(bb / 2) % LYR.length] ?? LYR[0];
      const f = (bb % 2) / 2;
      g.font = "bold 40px sans-serif";
      g.textAlign = "left";
      verse.forEach((line, li) => {
        const y = 140 + li * 52;
        const tw = g.measureText(line).width;
        const x0 = 256 - tw / 2;
        g.fillStyle = "#ffffff";
        g.fillText(line, x0, y);
        const prog = Math.max(0, Math.min(1, f * 2 - li));
        if (prog > 0) {
          g.save();
          g.beginPath();
          g.rect(x0, y - 44, tw * prog, 56);
          g.clip();
          g.fillStyle = "#ff3aa4";
          g.fillText(line, x0, y);
          g.restore();
        }
      });
      g.fillStyle = `rgba(255,210,58,${0.6 + 0.4 * beat})`;
      g.font = "bold 26px sans-serif";
      g.textAlign = "center";
      g.fillText("♪ HULLU PORSAS KARAOKE-DISCO ♪", 256, 40);
      tx.needsUpdate = true;
    });
  },
  /** neon tube bands round the walls + a black / white checker skirting (90s) */
  neonBands(c, p) {
    const b = c.b;
    const W = p.w ?? 20,
      D = p.d ?? 15,
      y = p.y ?? 3;
    const ca = p.c ?? "#ff2fae",
      cb = p.c2 ?? "#2fe6ff";
    for (const [z, sgn] of [
      [-D / 2, 1],
      [D / 2, -1],
    ] as const) {
      b.box(0, y, z + sgn * 0.04, W - 0.2, 0.05, 0.05, ca, "glow");
      b.box(0, y + 0.22, z + sgn * 0.04, W - 0.2, 0.05, 0.05, cb, "glow");
      for (let x = -W / 2; x < W / 2 - 0.01; x += 0.3)
        b.box(x + 0.15, 0, z + sgn * 0.02, 0.3, 0.5, 0.02, Math.round((x + W / 2) / 0.3) % 2 ? "#111" : "#e8e8e8");
    }
    for (const [x, sgn] of [
      [-W / 2, 1],
      [W / 2, -1],
    ] as const) {
      b.box(x + sgn * 0.04, y, 0, 0.05, 0.05, D - 0.2, ca, "glow");
      b.box(x + sgn * 0.04, y + 0.22, 0, 0.05, 0.05, D - 0.2, cb, "glow");
      for (let z = -D / 2; z < D / 2 - 0.01; z += 0.3)
        b.box(x + sgn * 0.02, 0, z + 0.15, 0.02, 0.5, 0.3, Math.round((z + D / 2) / 0.3) % 2 ? "#111" : "#e8e8e8");
    }
  },
  /** a big pink neon pig face on the wall (local x-y plane, front = local -z) */
  pigNeon(c, p) {
    const b = c.b;
    const col = p.c ?? "#ff5ab4";
    b.push(p.x, p.y ?? 2.8, p.z, p.yaw);
    const ring = (cx: number, cy: number, rx: number, ry: number, n: number, th = 0.05) => {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * PI * 2,
          a1 = ((i + 1) / n) * PI * 2;
        const x0 = cx + Math.cos(a0) * rx,
          y0 = cy + Math.sin(a0) * ry,
          x1 = cx + Math.cos(a1) * rx,
          y1 = cy + Math.sin(a1) * ry;
        const len = Math.hypot(x1 - x0, y1 - y0);
        b.boxC((x0 + x1) / 2, (y0 + y1) / 2, -0.03, len + th * 0.6, th, th, col, "glow", 0, 0, Math.atan2(y1 - y0, x1 - x0));
      }
    };
    ring(0, 0, 0.75, 0.65, 28); // face
    ring(0, -0.15, 0.3, 0.2, 16); // snout
    ring(-0.1, -0.15, 0.04, 0.06, 6); // nostrils
    ring(0.1, -0.15, 0.04, 0.06, 6);
    ring(-0.28, 0.2, 0.06, 0.06, 8); // eyes
    ring(0.28, 0.2, 0.06, 0.06, 8);
    for (const s of [-1, 1]) {
      // ears
      b.boxC(s * 0.5, 0.72, -0.03, 0.42, 0.05, 0.05, col, "glow", 0, 0, s * 0.9);
      b.boxC(s * 0.7, 0.62, -0.03, 0.32, 0.05, 0.05, col, "glow", 0, 0, -s * 0.5);
    }
    b.box(0, -0.6, 0.0, 1.9, 1.6, 0.02, "#1a0820"); // backing board
    b.pop();
  },
  /** dance-off ring set into the floor */
  danceRing(c, p) {
    const b = c.b;
    const col = p.c ?? "#ffd23a";
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * PI * 2;
      b.boxC(p.x + Math.cos(a) * 1.0, 0.012, p.z + Math.sin(a) * 1.0, 0.22, 0.02, 0.06, col, "glow", 0, -a + PI / 2);
    }
    b.box(p.x, 0, p.z, 1.9, 0.008, 1.9, "#14080c");
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2 - PI / 2;
      b.boxC(p.x + Math.cos(a) * 0.3, 0.014, p.z + Math.sin(a) * 0.3, 0.55, 0.012, 0.05, col, "glow", 0, -a);
    }
  },
  /** round retro booth (on the west wall): a half ring of tufted sofa round a glowing table */
  retroBooth(c, p) {
    const b = c.b;
    const col = p.c ?? "#ff3a8a";
    const cx = p.x + 0.15,
      cz = p.z;
    for (let i = 0; i < 9; i++) {
      const a = PI * 0.55 + (i / 8) * PI * 0.9;
      const x = cx + Math.cos(a) * 1.05,
        z = cz + Math.sin(a) * 1.05;
      b.boxC(x, 0.22, z, 0.5, 0.44, 0.42, shade(col, 0.8), "solid", 0, -a);
      b.boxC(x + Math.cos(a) * 0.22, 0.75, z + Math.sin(a) * 0.22, 0.4, 1.0, 0.16, col, "solid", 0, -a);
    }
    b.cyl(cx, 0, cz, 0.08, 0.72, "#c0c0c8", 8);
    b.cyl(cx, 0.72, cz, 0.55, 0.05, "#f2f2f2", 18);
    b.cyl(cx, 0.7, cz, 0.57, 0.03, "#2fe6ff", 18, "glow");
    for (let i = 0; i < 3; i++) b.cyl(cx + Math.cos(i * 2) * 0.25, 0.77, cz + Math.sin(i * 2) * 0.25, 0.04, 0.14, "#ff5ab4", 6, "glass");
  },
  /** photo booth: curtain, flash panel, photo strips (front = local -z) */
  photoBooth(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.05, 1.3, 2.25, 1.1, "#ffd23a");
    b.box(0, 2.25, 0.05, 1.36, 0.12, 1.16, "#e81a6a");
    b.box(-0.3, 0.05, -0.51, 0.6, 1.95, 0.04, "#c8102a"); // curtain (half open)
    b.box(0.32, 0.6, -0.5, 0.5, 1.2, 0.02, "#111");
    b.box(0.32, 1.45, -0.52, 0.2, 0.2, 0.02, "#ffffff", "glow"); // flash
    for (let i = 0; i < 3; i++) b.box(0.66, 0.9 + i * 0.32, -0.2 + i * 0.12, 0.02, 0.28, 0.08, ["#f4f4f4", "#ffd0e8", "#d0f0ff"][i], "glow");
    b.pop();
  },
  /** DJ console on the disco stage: two turntables and a mixer (front = local +z) */
  retroDj(c, p) {
    const b = c.b;
    const y = p.y ?? 0;
    b.box(p.x, y, p.z, 2.0, 0.95, 0.8, "#1a1020");
    b.box(p.x, y + 0.92, p.z + 0.43, 2.0, 0.05, 0.03, "#ff2fae", "glow");
    b.box(p.x, y + 0.95, p.z, 2.1, 0.05, 0.85, "#2a2a30");
    for (const s of [-1, 1]) {
      b.cyl(p.x + s * 0.6, y + 1.0, p.z, 0.2, 0.03, "#111", 16);
      b.cyl(p.x + s * 0.6, y + 1.03, p.z, 0.06, 0.01, "#ffd23a", 8, "glow");
    }
    b.box(p.x, y + 1.0, p.z, 0.4, 0.05, 0.35, "#444");
    b.box(p.x + 0.85, y, p.z - 0.6, 0.45, 0.4, 0.35, "#5a3a22"); // record crate
  },

  // ---------------------------------------------------------------- techno
  /** board-formed concrete: panel seams + tie holes on all four walls (p.w x p.d x p.h room) */
  concrete(c, p) {
    const b = c.b;
    const W = p.w ?? 20,
      D = p.d ?? 15,
      H = p.h ?? 6;
    const seam = "#2a2a2c",
      hole = "#1c1c1e";
    const wall = (along: "x" | "z", at: number, sgn: number, len: number) => {
      for (let s = -len / 2 + 2.4; s < len / 2; s += 2.4)
        along === "x" ? b.box(s, 0, at + sgn * 0.015, 0.03, H, 0.02, seam) : b.box(at + sgn * 0.015, 0, s, 0.02, H, 0.03, seam);
      for (let y = 1.2; y < H; y += 1.2) {
        along === "x" ? b.box(0, y, at + sgn * 0.015, len, 0.025, 0.02, seam) : b.box(at + sgn * 0.015, y, 0, 0.02, 0.025, len, seam);
        for (let s = -len / 2 + 0.6; s < len / 2; s += 1.2)
          along === "x" ? b.box(s, y - 0.6, at + sgn * 0.02, 0.05, 0.05, 0.02, hole) : b.box(at + sgn * 0.02, y - 0.6, s, 0.02, 0.05, 0.05, hole);
      }
    };
    wall("x", -D / 2, 1, W);
    wall("x", D / 2, -1, W);
    wall("z", -W / 2, 1, D);
    wall("z", W / 2, -1, D);
    // red work lights high on the walls, a painted safety line on the floor
    for (let x = -W / 2 + 3; x < W / 2 - 2; x += 5) b.box(x, H - 1.4, D / 2 - 0.05, 0.5, 0.08, 0.06, "#ff2a1a", "glow");
    b.box(0, 0.001, -D / 2 + 3.6, W - 1, 0.004, 0.08, "#c8a020");
  },
  /** ceiling truss grid with chains */
  truss(c, p) {
    const b = c.b;
    const w = p.w ?? 16,
      d = p.d ?? 10,
      y = p.y ?? 5.5;
    const tc = "#2a2a2e";
    for (const z of [-d / 2, 0, d / 2]) {
      b.box(p.x, y, p.z + z, w, 0.04, 0.04, tc);
      b.box(p.x, y + 0.3, p.z + z, w, 0.04, 0.04, tc);
      for (let x = -w / 2; x < w / 2; x += 0.6) b.boxC(p.x + x + 0.3, y + 0.17, p.z + z, 0.03, 0.42, 0.03, tc, "solid", 0, 0, 0.78);
    }
    for (const x of [-w / 2, -w / 6, w / 6, w / 2]) b.box(p.x + x, y + 0.1, p.z, 0.08, 0.08, d, tc);
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) b.box(p.x + x, y + 0.3, p.z + z, 0.02, 2, 0.02, "#555");
  },
  /** a birch trunk as a pillar, UV rings top and bottom */
  birchPillar(c, p) {
    const b = c.b;
    const h = p.h ?? 6;
    b.cyl(p.x, 0, p.z, 0.22, h, "#e8e4da", 10);
    for (let y = 0.3; y < h - 0.2; y += 0.35 + ((y * 7.3) % 0.4)) {
      const a = (y * 13.7) % (PI * 2);
      b.boxC(p.x + Math.cos(a) * 0.2, y, p.z + Math.sin(a) * 0.2, 0.18, 0.04 + ((y * 3.1) % 0.05), 0.12, "#1a1816", "solid", 0, -a);
    }
    b.cyl(p.x, 0.02, p.z, 0.32, 0.05, p.c ?? "#b35cff", 12, "glow");
    b.cyl(p.x, h - 0.6, p.z, 0.25, 0.05, p.c ?? "#b35cff", 12, "glow");
    // a couple of bare branches up top
    for (let i = 0; i < 3; i++) b.cyl(p.x, h - 1.6 - i * 0.4, p.z, 0.035, 1.1, "#d8d4ca", 5, "solid", 0.4, 0.8 * Math.cos(i * 2.1), 0.8 * Math.sin(i * 2.1));
  },
  /** DJ deck on scaffolding (front = +z), p.h = deck height */
  scaffold(c, p) {
    const b = c.b;
    const w = p.w ?? 5.6,
      d = p.d ?? 3,
      h = p.h ?? 1.5;
    const pipe = "#8a8c90";
    for (const x of [-w / 2, -w / 6, w / 6, w / 2]) for (const z of [-d / 2, d / 2]) b.cyl(p.x + x, 0, p.z + z, 0.035, h + 1.1, pipe, 6);
    for (const y of [0.15, h * 0.55, h - 0.05]) {
      b.box(p.x, y, p.z + d / 2, w, 0.06, 0.06, pipe);
      b.box(p.x, y, p.z - d / 2, w, 0.06, 0.06, pipe);
    }
    for (let x = -w / 2; x < w / 2 - 0.1; x += w / 3)
      b.boxC(p.x + x + w / 6, h / 2, p.z + d / 2, Math.hypot(w / 3, h) * 0.98, 0.05, 0.05, pipe, "solid", 0, 0, Math.atan2(h, w / 3));
    b.box(p.x, h - 0.05, p.z, w, 0.08, d, "#3a2c20"); // deck boards
    b.box(p.x, h + 1.05, p.z + d / 2, w, 0.05, 0.05, pipe); // guard rail
    b.box(p.x, 0, p.z + d / 2 + 0.02, w, h - 0.05, 0.02, "#111", "solid"); // black scrim
    b.box(p.x, h * 0.45, p.z + d / 2 + 0.04, 2.6, 0.32, 0.01, "#ff2a2a", "glow"); // banner strip
    // CDJs + mixer
    b.box(p.x, h, p.z + 0.4, 2.8, 0.95, 0.75, "#151517");
    for (const x of [-1.0, -0.45, 0.45, 1.0]) {
      b.box(p.x + x, h + 0.95, p.z + 0.4, 0.42, 0.08, 0.5, "#222");
      b.cyl(p.x + x, h + 1.03, p.z + 0.35, 0.14, 0.01, "#3a3a3a", 14);
      b.box(p.x + x, h + 1.03, p.z + 0.62, 0.3, 0.01, 0.06, "#4adfff", "glow");
    }
    b.box(p.x, h + 0.95, p.z + 0.4, 0.4, 0.1, 0.5, "#2a2a2a");
  },
  /** LED wall: red / white geometric patterns, switching every 8 bars; the drop flashes the club name */
  technoWall(c, p) {
    const [cv, g] = canvas(192, 64);
    const tx = canvasTex(cv, true);
    const w = p.w ?? 12,
      h = p.h ?? 4;
    const [x, z] = wpos(p, 0, -0.02);
    plane(c, tx, x, (p.y ?? 1) + h / 2, z, p.yaw ?? PI, w, h);
    c.b.box(p.x, (p.y ?? 1) - 0.08, p.z - 0.045, w + 0.2, h + 0.16, 0.03, "#050505"); // backing, behind the screen
    let acc = 1;
    c.anims.push(({ dt, t, bar, beat }) => {
      acc += dt;
      if (acc < 1 / 20) return;
      acc = 0;
      g.fillStyle = "#000";
      g.fillRect(0, 0, 192, 64);
      const st = strobeLevel(bar, beat);
      const mode = Math.floor(bar / 8) % 4;
      if (st > 0.9 && Math.floor(bar) % 16 === 0) {
        g.fillStyle = "#fff";
        g.font = "bold 44px monospace";
        g.textAlign = "center";
        g.fillText("TAIGA", 96, 50);
      } else if (mode === 0) {
        for (let i = 0; i < 24; i++) {
          const on = (i + Math.floor(bar * 4)) % 6 < 2;
          g.fillStyle = on ? (i % 3 ? "#ff1a1a" : "#ffffff") : "#1a0000";
          g.fillRect(i * 8, 0, 6, 64);
        }
      } else if (mode === 1) {
        const r0 = ((t * 30) % 24) + beat * 6;
        g.strokeStyle = "#ff2a2a";
        g.lineWidth = 3;
        for (let r = r0; r < 120; r += 24) {
          g.beginPath();
          g.arc(96, 32, r, 0, PI * 2);
          g.stroke();
        }
      } else if (mode === 2) {
        // birch forest: white trunks with black notches, lit on the beat
        for (let i = 0; i < 12; i++) {
          const bx = 6 + i * 16 + Math.sin(i * 3.7) * 4;
          g.fillStyle = `rgba(255,255,255,${0.35 + 0.65 * beat})`;
          g.fillRect(bx, 0, 5, 64);
          g.fillStyle = "#000";
          for (let y = (i * 7) % 11; y < 64; y += 9) g.fillRect(bx + ((y * 3) % 3), y, 3, 2);
        }
      } else {
        for (let i = 0; i < 40; i++) {
          const hsh = (Math.imul(i * 2654435761, Math.floor(bar * 4) + 1) >>> 0) % 192;
          g.fillStyle = i % 4 ? "#ff1a1a" : "#ffffff";
          g.fillRect(hsh, (i * 13) % 64, 4, 4);
        }
      }
      tx.needsUpdate = true;
    });
  },
  /** bass stack: three cabinets with big cones */
  bassStack(c, p) {
    const b = c.b;
    const h = p.h ?? 3;
    const n = 3,
      ch = h / n;
    for (let i = 0; i < n; i++) {
      const y = i * ch;
      b.box(p.x, y, p.z, 1.4, ch - 0.03, 1.1, "#111113");
      for (const s of [-1, 1]) {
        b.cyl(p.x + s * 0.33, y + ch / 2 - 0.3, p.z + 0.56, 0.28, 0.02, "#2a2a2a", 14, "solid", 1, PI / 2);
        b.cyl(p.x + s * 0.33, y + ch / 2 - 0.3, p.z + 0.58, 0.08, 0.02, "#444", 10, "solid", 1, PI / 2);
      }
    }
    b.box(p.x, h, p.z, 1.3, 0.04, 1.0, "#ff2a2a", "glow");
  },
  /** strobe heads on the truss: one mesh that blinks white with the strobe */
  strobes(c, p) {
    const n = p.n ?? 6;
    const bag = new GeoBag();
    const w = p.w ?? 10,
      d = p.d ?? 6,
      y = p.y ?? 5;
    for (let i = 0; i < n; i++) {
      const x = p.x - w / 2 + (i + 0.5) * (w / n),
        z = p.z + (i % 2 ? -d / 2 : d / 2);
      c.b.box(x, y - 0.05, z, 0.6, 0.2, 0.3, "#202022");
      bag.box(x, y - 0.12, z, 0.52, 0.08, 0.24, "#ffffff", "glow");
    }
    const grp = bag.build(mats());
    const mesh = grp.children[0] as THREE.Mesh;
    const m = new THREE.MeshBasicMaterial({ color: "#ffffff" });
    mesh.material = m;
    c.root.add(grp);
    c.materials.push(m);
    c.anims.push(({ bar, beat }) => {
      const s = strobeLevel(bar, beat);
      m.color.setScalar(0.08 + 0.92 * s);
    });
  },
  /** cheap haze: soft camera-facing billboards in one mesh (custom shader), brighter with the strobe */
  haze(c, p) {
    if (LOW_END) return;
    const n = p.n ?? 8;
    const w = p.w ?? 14,
      d = p.d ?? 9;
    const pos: number[] = [],
      unit: number[] = [],
      cor: number[] = [],
      idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const cx = p.x + (Math.random() - 0.5) * w,
        cz = p.z + (Math.random() - 0.5) * d,
        cy = 1.2 + Math.random() * 2.8;
      const sz = 3.5 + Math.random() * 3;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        pos.push(cx, cy, cz);
        unit.push(u, v);
        cor.push(u * sz, v * sz * 0.6);
      }
      const k = i * 4;
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("corner", new THREE.Float32BufferAttribute(cor, 2));
    g.setAttribute("unit", new THREE.Float32BufferAttribute(unit, 2));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.x, 2.5, p.z), Math.hypot(w, d));
    const u = { uCol: { value: new THREE.Color("#3a3448") }, uT: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec2 corner; attribute vec2 unit; uniform float uT; varying vec2 vUv;
        void main(){ vUv = unit; vec3 c = position; float s = c.x * 0.37 + c.z * 0.71;
          c.x += sin(uT * 0.13 + s) * 0.8; c.z += cos(uT * 0.11 + s * 1.3) * 0.6;
          vec4 mv = modelViewMatrix * vec4(c, 1.0); mv.xy += corner; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; varying vec2 vUv;
        void main(){ float r = length(vUv); float a = smoothstep(1.0, 0.0, r); a *= a; gl_FragColor = vec4(uCol * a, a); }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = "club-haze";
    mesh.renderOrder = 4;
    c.root.add(mesh);
    c.geos.push(g);
    c.materials.push(m);
    const base = new THREE.Color("#1e1a2c"),
      flash = new THREE.Color("#9a9aac");
    c.anims.push(({ t, bar, beat }) => {
      u.uT.value = t;
      const s = strobeLevel(bar, beat);
      u.uCol.value
        .copy(base)
        .lerp(flash, s * 0.6)
        .multiplyScalar(0.8 + 0.4 * beat);
    });
  },
  /** raised VIP gallery: dark deck, gold edge light, glass railing, 3 steps at x >= p.n down to the south */
  vipGallery(c, p) {
    const b = c.b;
    const w = p.w ?? 5,
      d = p.d ?? 7,
      h = p.h ?? 1.2;
    const x0 = p.x - w / 2,
      x1 = p.x + w / 2,
      z0 = p.z - d / 2,
      z1 = p.z + d / 2;
    const sx = p.n ?? x1 - 1.9;
    b.box(p.x, 0, p.z, w, h, d, "#18141a");
    b.box(p.x, h - 0.01, p.z, w - 0.05, 0.02, d - 0.05, "#2a1018");
    b.box(x0 - 0.02, h - 0.12, p.z, 0.03, 0.04, d, "#ffd27a", "glow");
    b.box((x0 + sx) / 2, h - 0.12, z1 + 0.02, sx - x0, 0.04, 0.03, "#ffd27a", "glow");
    // glass railing with a gold top rail
    b.box(x0 - 0.05, h, p.z, 0.04, 1.0, d, "#9ec8e0", "glass");
    b.box(x0 - 0.05, h + 1.0, p.z, 0.07, 0.05, d, "#c9a23a");
    b.box((x0 + sx) / 2, h, z1 + 0.05, sx - x0, 1.0, 0.04, "#9ec8e0", "glass");
    b.box((x0 + sx) / 2, h + 1.0, z1 + 0.05, sx - x0, 0.05, 0.07, "#c9a23a");
    b.box(sx - 0.05, 0, z1 + 1.05, 0.06, 1.0 + h * 0.5, 2.1, "#9ec8e0", "glass");
    for (let k = 0; k < 3; k++) {
      const sh = h - (k + 1) * 0.3;
      b.box((sx + x1) / 2, 0, z1 + k * 0.7 + 0.35, x1 - sx, sh, 0.7, "#1e1a20");
      b.box((sx + x1) / 2, sh - 0.02, z1 + k * 0.7 + 0.68, x1 - sx, 0.03, 0.03, "#ffd27a", "glow");
    }
  },
  /** mirror ceiling over the VIP: glossy dark panels with a gold grid (catches the lights' highlights) */
  mirrorCeiling(c, p) {
    const w = p.w ?? 5,
      d = p.d ?? 7,
      y = p.y ?? 4;
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(PI / 2);
    const m = new THREE.MeshPhongMaterial({ color: "#1a1e26", specular: "#ffffff", shininess: 120, emissive: "#0a0a12" });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(p.x, y, p.z);
    mesh.name = "club-mirrorCeiling";
    c.root.add(mesh);
    c.geos.push(g);
    c.materials.push(m);
    const b = c.b;
    for (let x = -w / 2; x <= w / 2 + 1e-3; x += w / 5) b.box(p.x + x, y - 0.02, p.z, 0.03, 0.02, d, "#c9a23a");
    for (let z = -d / 2; z <= d / 2 + 1e-3; z += d / 6) b.box(p.x, y - 0.02, p.z + z, w, 0.02, 0.03, "#c9a23a");
    // reflected sparklers / candles: little warm points in the "mirror"
    for (let i = 0; i < 14; i++)
      b.sphere(p.x + (Math.random() - 0.5) * w * 0.9, y - 0.01, p.z + (Math.random() - 0.5) * d * 0.9, 0.025, i % 3 ? "#ffd27a" : "#ffffff", 4, "glow");
    b.box(p.x, y, p.z, w + 0.2, 0.1, d + 0.2, "#0a0a0c"); // soffit (above the panel)
    for (const s of [-1, 1]) b.box(p.x + (s * w) / 2, y, p.z, 0.05, 0.08, d, "#ffd27a", "glow");
  },
  /** velvet rope between two brass posts along x */
  velvetRope(c, p) {
    const b = c.b;
    const w = p.w ?? 2;
    const ax = p.x - w / 2 + 0.1,
      bx = p.x + w / 2 - 0.1;
    for (const x of [ax, bx]) {
      b.cyl(x, 0, p.z, 0.14, 0.03, "#c9a23a", 10);
      b.cyl(x, 0, p.z, 0.03, 0.95, "#c9a23a", 6);
      b.sphere(x, 0.98, p.z, 0.055, "#e8c24a", 6);
    }
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      b.sphere(ax + (bx - ax) * t, 0.9 - Math.sin(t * PI) * 0.18, p.z, 0.035, "#9a0a20", 5);
    }
  },
  /** VIP booth on the gallery: tufted U-sofa against the wall, low table, bottle on ice with a sparkler */
  vipBooth(c, p) {
    const b = c.b;
    const col = p.c ?? "#2a0a14";
    b.push(p.x, p.y ?? 0, p.z, p.yaw);
    // local frame: wall behind at +z (yaw FACE.east puts +z to the east wall), seats face -z
    b.box(0, 0, 0.65, 2.6, 0.45, 0.7, col);
    b.box(0, 0.45, 0.95, 2.6, 0.75, 0.18, shade(col, 1.3));
    for (const s of [-1, 1]) b.box(s * 1.2, 0, 0.2, 0.22, 0.7, 1.4, shade(col, 0.9));
    for (let x = -1.0; x <= 1.01; x += 0.5) b.sphere(x, 0.85, 0.86, 0.03, "#c9a23a", 4);
    b.box(0, 0, -0.5, 1.2, 0.4, 0.6, "#0a0a0a");
    b.box(0, 0.4, -0.5, 1.24, 0.02, 0.64, "#c9a23a");
    b.cyl(0.2, 0.42, -0.5, 0.12, 0.2, "#c0c0c8", 10); // ice bucket
    b.cyl(0.2, 0.55, -0.5, 0.045, 0.32, "#1a3a1a", 6); // magnum
    b.cyl(0.2, 0.87, -0.5, 0.008, 0.2, "#888", 4); // sparkler
    b.sphere(0.2, 1.08, -0.5, 0.06, "#fff2c0", 6, "glow");
    for (let i = 0; i < 4; i++) b.cyl(-0.4 + i * 0.12, 0.42, -0.45, 0.025, 0.16, "#e8f4ff", 6, "glass");
    b.pop();
  },

  // ---------------------------------------------------------------- lodge
  /** gondola cabin as the DJ booth (front = local -z, open, with the DJ inside on a riser) */
  gondola(c, p) {
    const b = c.b;
    const col = p.c ?? "#d8202a";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 2.6, 0.35, 1.7, "#2a2a2a"); // riser
    b.box(0, 0.35, 0.75, 2.6, 2.0, 0.12, col); // back
    for (const s of [-1, 1]) {
      b.box(s * 1.25, 0.35, 0, 0.12, 2.0, 1.6, col);
      b.box(s * 1.25, 1.35, -0.1, 0.13, 0.7, 1.1, "#8ad0ff", "glow"); // side windows
    }
    b.box(0, 2.35, 0, 2.7, 0.18, 1.75, shade(col, 0.8)); // roof
    b.box(0, 2.53, 0, 1.6, 0.1, 0.9, "#c0c4c8");
    b.box(0, 2.6, 0, 0.12, 1.4, 0.12, "#8a8c90"); // hanger arm
    b.box(0, 0.35, -0.75, 2.6, 0.9, 0.08, col); // waist panel at the front
    b.box(0, 1.2, -0.76, 2.4, 0.05, 0.02, "#ffd23a", "glow");
    b.box(-0.9, 0.55, -0.8, 0.5, 0.25, 0.02, "#ffffff"); // cabin number plate
    b.box(-0.9, 0.6, -0.82, 0.3, 0.12, 0.01, "#111");
    // decks on the front sill
    b.box(0, 1.25, -0.55, 1.7, 0.06, 0.4, "#1a1a1a");
    for (const s of [-1, 1]) b.cyl(s * 0.5, 1.31, -0.55, 0.15, 0.02, "#111", 14);
    b.box(0, 1.31, -0.55, 0.3, 0.04, 0.3, "#ff2fae", "glow");
    b.pop();
  },
  /** the lift cable across the room with chairs gliding along it (one mesh, loops through the walls) */
  liftCable(c, p) {
    const w = p.w ?? 16,
      y = p.y ?? 3.5,
      n = p.n ?? 3;
    c.b.box(p.x, y, p.z, w, 0.03, 0.03, "#6a6c70");
    for (const s of [-1, 1]) {
      c.b.cyl(p.x + s * (w / 2 - 0.3), y - 0.05, p.z, 0.3, 0.1, "#3a3a3e", 14, "solid", 1, PI / 2);
      c.b.box(p.x + s * (w / 2 - 0.3), y, p.z + 0.3, 0.2, 0.2, 0.5, "#2a2a2a");
    }
    const bag = new GeoBag();
    const cols = ["#2a5ad8", "#d8202a", "#ffd23a"];
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      bag.box(x, -1.15, 0, 0.05, 1.15, 0.05, "#8a8c90");
      bag.box(x, -1.2, 0, 1.0, 0.06, 0.45, cols[i % 3]);
      bag.box(x, -1.2, 0.22, 1.0, 0.45, 0.05, cols[i % 3]);
      bag.box(x, -0.82, -0.18, 0.9, 0.03, 0.03, "#8a8c90");
      // a lost glove and a ski on one of them
      if (i === 1) bag.box(x + 0.2, -1.14, 0, 0.12, 0.05, 0.14, "#e8412c");
    }
    const grp = bag.build(mats());
    grp.position.set(p.x, y, p.z);
    c.root.add(grp);
    let off = 0;
    c.anims.push(({ dt }) => {
      off = (off + dt * 0.35) % (w / n);
      grp.position.x = p.x + off;
    });
  },
  /** an old chairlift chair as a two-seat bench (front = local -z) */
  liftChair(c, p) {
    const b = c.b;
    const col = p.c ?? "#2a5ad8";
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0.42, 0, 1.5, 0.08, 0.5, col);
    b.box(0, 0.5, 0.23, 1.5, 0.55, 0.06, col);
    for (const s of [-0.7, 0.7]) b.box(s, 0, 0, 0.06, 0.42, 0.06, "#8a8c90");
    b.box(0, 0.5, 0.3, 0.07, 2.4, 0.07, "#8a8c90"); // hanger up to the ceiling
    b.box(0, 1.25, -0.2, 1.3, 0.04, 0.04, "#8a8c90"); // safety bar (up)
    for (const s of [-0.65, 0.65]) b.box(s, 0.82, -0.02, 0.04, 0.45, 0.04, "#8a8c90");
    b.box(-0.3, 0.95, 0.27, 0.4, 0.12, 0.02, "#ffd23a"); // number
    b.pop();
  },
  /** the round bell: brass ship's bell on a bracket with a rope */
  roundBell(c, p) {
    const b = c.b;
    const y = p.y ?? 2.2;
    b.box(p.x, y + 0.35, p.z, 0.05, 0.05, 0.5, "#3b2414");
    b.box(p.x, y + 0.2, p.z + 0.25, 0.05, 0.2, 0.05, "#3b2414");
    b.cyl(p.x, y - 0.05, p.z, 0.16, 0.3, "#d8a838", 14, "solid", 0.6);
    b.cyl(p.x, y - 0.08, p.z, 0.18, 0.04, "#c89828", 14);
    b.sphere(p.x, y - 0.12, p.z, 0.04, "#8a6a28", 6);
    b.box(p.x, y - 0.9, p.z, 0.025, 0.8, 0.025, "#e8d8b0"); // rope
    b.sphere(p.x, y - 0.95, p.z, 0.05, "#e8d8b0", 6);
  },
  /** ice-block walls lining the ice bar (north, south, east walls), glowing blue seams */
  iceWalls(c, p) {
    const b = c.b;
    const w = p.w ?? 5,
      d = p.d ?? 5,
      h = p.h ?? 3;
    const x0 = p.x - w / 2,
      x1 = p.x + w / 2,
      z0 = p.z - d / 2,
      z1 = p.z + d / 2;
    const bh = 0.5;
    for (let y = 0; y < h - 0.2; y += bh) {
      const row = Math.round(y / bh);
      const off = row % 2 ? 0.4 : 0;
      for (const [z, s] of [
        [z0, 1],
        [z1, -1],
      ] as const)
        for (let x = x0 + off; x < x1 - 0.05; x += 0.8) {
          const bw = Math.min(0.78, x1 - x - 0.02);
          b.box(x + bw / 2, y, z + s * 0.14, bw, bh - 0.02, 0.24, "#bfe6ff", "glass");
          b.box(x + bw / 2, y + bh - 0.03, z + s * 0.27, bw, 0.02, 0.02, "#5ac8ff", "glow");
        }
      for (let z = z0 + 0.3 + off; z < z1 - 0.3; z += 0.8) {
        const bw = Math.min(0.78, z1 - 0.3 - z);
        b.box(x1 - 0.14, y, z + bw / 2, 0.24, bh - 0.02, bw, "#bfe6ff", "glass");
      }
    }
    // ice sculpture: a crystal reindeer-ish thing in the corner
    b.box(x0 + 0.5, 0, z0 + 0.9, 0.5, 0.9, 0.5, "#cfeeff", "glass");
    b.box(x0 + 0.5, 0.9, z0 + 0.9, 0.35, 0.55, 0.35, "#cfeeff", "glass", 0, 0.4);
    b.box(x0 + 0.5, 0.2, z0 + 0.9, 0.16, 1.1, 0.16, "#6ad8ff", "glow");
    b.box(p.x, 0.003, p.z, w - 0.6, 0.004, d - 0.6, "#e8f4ff");
  },
  /** ice counter: stacked translucent blocks over a blue-lit core, ice glasses on top (front = local -z) */
  iceCounter(c, p) {
    const b = c.b;
    const w = p.w ?? 3;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, w - 0.1, 1.0, 0.4, "#3a8ad8", "glow");
    for (let x = -w / 2; x < w / 2 - 0.05; x += 0.6) b.box(x + 0.3, 0, 0, 0.58, 1.05, 0.7, "#cfeeff", "glass");
    b.box(0, 1.05, 0, w + 0.05, 0.08, 0.8, "#e8f8ff", "glass");
    for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.35) b.cyl(x, 1.13, -0.2, 0.04, 0.1, "#dff4ff", 6, "glass");
    b.pop();
  },
  /** ice luge: a slanted block with a glowing groove (front = local -z) */
  iceLuge(c, p) {
    const b = c.b;
    b.push(p.x, p.y ?? 1.1, p.z, p.yaw);
    b.box(0, 0, 0.1, 0.5, 0.7, 0.35, "#cfeeff", "glass", -0.6);
    b.box(0, 0.05, -0.08, 0.06, 0.75, 0.03, "#6ad8ff", "glow", -0.6);
    b.cyl(0, 0, -0.35, 0.05, 0.08, "#dff4ff", 6, "glass");
    b.pop();
  },
  iceBench(c, p) {
    const b = c.b;
    const w = p.w ?? 1.2;
    b.box(p.x, 0, p.z, w, 0.42, 0.45, "#cfeeff", "glass");
    b.box(p.x, 0.02, p.z, w - 0.2, 0.3, 0.2, "#5ac8ff", "glow");
  },
};
