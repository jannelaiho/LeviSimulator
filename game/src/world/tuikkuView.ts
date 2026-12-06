/**
 * The view out of Tuikkuu's panorama windows, painted from the game's own world: the heightfield is
 * ray-marched from the restaurant's upper floor in every compass direction (snow, the forest from the forest mask,
 * distance haze, the lit pistes, the village's windows and street lamps at night), then the real far fells beyond
 * the map edge are added on the horizon where they are: the Pallas fells to the north-west (~45 km), Ounas behind
 * them, Ylläs and Aakenus to the south-west. Their height above the far horizon is exaggerated ×3 so they read
 * in a window (the real ones are a thin line, ~0.3° high).
 *
 * Two canvases (day = the game's blue polar-noon twilight, night = stars, the lit village) on one cylinder around
 * the room; a patched MeshBasicMaterial blends them by the hour, greys the distance out in overcast / a blizzard
 * (day alpha = how far away a pixel is) and lights the aurora curtain painted in the night alpha as strongly as the
 * sky outside has it. Painted once, in idle slices after the world loads (finished on the spot if someone walks in
 * first); half the size on low graphics.
 */
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { TuikkuPlan } from "./tuikkuPlan";
import { quality } from "../render/quality";

export interface ViewSource {
  plan: TuikkuPlan;
  heightAt: (x: number, z: number) => number;
  density: (x: number, z: number) => number;
  features: WorldFeatures;
  half: number;
}
let src: ViewSource | null = null;
export function setTuikkuViewSource(s: ViewSource): void {
  src = s;
  // paint the view in the background, a few ms per idle slice, so walking in does not stall on it
  if (typeof window === "undefined") return;
  // (Safari before 18 has no requestIdleCallback: a timer instead)
  const ric = "requestIdleCallback" in window ? window.requestIdleCallback.bind(window) : null;
  const tick = (dl?: IdleDeadline) => {
    if (tuikkuPanoramaStep(dl ? Math.min(10, Math.max(3, dl.timeRemaining())) : 4)) return;
    if (ric) ric(tick, { timeout: 250 });
    else window.setTimeout(tick, 40);
  };
  window.setTimeout(() => tick(), 3000);
}

/** How the painting went: total main-thread ms, slices, done. */
export const panoStats = { ms: 0, slices: 0, done: false, syncMs: 0 };

/** cylinder the textures are made for (interior metres, floor = 0, eye at 1.6); texture size in pixels */
export const PANO = { R: 60, y0: -40, y1: 45, eye: 1.6, W: 2048, H: 768 };
/** the texture size on low graphics: a quarter of the pixels (2 × 1.5 MB instead of 2 × 6 MB, plus mipmaps) */
const LOW_W = 1024,
  LOW_H = 384;

/** far fells: [compass bearing °, distance km, height m, half-width °] */
const FELLS: [number, number, number, number][] = [
  // Pallastunturit (Taivaskero 807 m and its neighbours), NW
  [299, 50, 600, 3.2],
  [305, 46, 705, 2.4],
  [309.5, 45, 765, 2.0],
  [313.5, 44, 807, 2.4],
  [317.5, 45, 772, 2.0],
  [321.5, 47, 718, 2.4],
  [326, 50, 640, 2.8],
  // Ounastunturi behind them, NNW
  [338, 68, 723, 3.6],
  [344, 72, 680, 3.0],
  // Ylläs and its neighbours, SW; Aakenus nearer, SSW
  [222, 38, 640, 2.8],
  [226, 37, 718, 2.6],
  [231, 39, 610, 3.0],
  [213, 22, 563, 3.2],
  [208, 24, 520, 2.6],
];

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type Pano = { day: THREE.CanvasTexture; night: THREE.CanvasTexture };
let painted: Pano | null = null;
let job: { c: number; w: number; col: (c: number) => void; finish: () => Pano } | null = null;

/** The two panorama textures (null without the world source); finishes any unpainted columns right now. */
export function tuikkuPanorama(): Pano | null {
  if (painted) return painted;
  const t0 = performance.now();
  job ??= startPano();
  if (!job) return null;
  while (job.c < job.w) job.col(job.c++);
  painted = job.finish();
  job = null;
  panoStats.syncMs = performance.now() - t0;
  panoStats.ms += panoStats.syncMs;
  panoStats.done = true;
  return painted;
}

/** Paint columns for up to `budgetMs`; true once the view is done. */
export function tuikkuPanoramaStep(budgetMs: number): boolean {
  if (painted) return true;
  const t0 = performance.now();
  job ??= startPano();
  if (!job) return false;
  while (job.c < job.w && performance.now() - t0 < budgetMs) job.col(job.c++);
  if (job.c >= job.w) {
    painted = job.finish();
    job = null;
    panoStats.done = true;
  }
  panoStats.ms += performance.now() - t0;
  panoStats.slices++;
  return !!painted;
}

function startPano(): { c: number; w: number; col: (c: number) => void; finish: () => Pano } | null {
  if (!src || typeof document === "undefined") return null;
  const { plan, heightAt, density, features, half } = src;
  const { R, y0, y1, eye } = PANO;
  const low = quality.tier === "low";
  const W = low ? LOW_W : PANO.W,
    H = low ? LOW_H : PANO.H;
  const day = new ImageData(W, H),
    night = new ImageData(W, H);
  const dd = day.data,
    nd = night.data;
  const eyeY = plan.floor2 + eye;
  const ex = plan.cx,
    ez = plan.cz;
  const yaw = plan.doorYaw,
    cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const rowOf = (el: number) => ((y1 - (R * Math.tan(el) + eye)) / (y1 - y0)) * H;
  const elOf = (row: number) => Math.atan2(y1 - ((row + 0.5) / H) * (y1 - y0) - eye, R);

  // night lights: building windows and street lamps on a coarse grid; lit pistes on a raster
  const CELL = 14;
  const lightGrid = new Map<number, number>();
  const key = (x: number, z: number) => (Math.floor((x + half) / CELL) << 12) | Math.floor((z + half) / CELL);
  for (const b of features.buildings) {
    if (b.id === plan.venue.id) continue;
    const cx = b.points.reduce((s, p) => s + p[0], 0) / b.points.length,
      cz = b.points.reduce((s, p) => s + p[1], 0) / b.points.length;
    if (Math.hypot(cx - ex, cz - ez) < 40) continue;
    lightGrid.set(key(cx, cz), (lightGrid.get(key(cx, cz)) ?? 0) + (b.levels || 1));
  }
  for (const r of features.roads) {
    if (r.kind !== "main" && r.kind !== "street") continue;
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1],
        [bx, bz] = r.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < L; s += 34)
        lightGrid.set(
          key(ax + ((bx - ax) * s) / L, az + ((bz - az) * s) / L),
          (lightGrid.get(key(ax + ((bx - ax) * s) / L, az + ((bz - az) * s) / L)) ?? 0) + 0.6,
        );
    }
  }
  const PC = 12,
    pn = Math.ceil((half * 2) / PC);
  const pisteR = new Uint8Array(pn * pn);
  for (const p of features.pistes) {
    if (p.type !== "downhill" || p.area) continue;
    for (let i = 1; i < p.points.length; i++) {
      const [ax, az] = p.points[i - 1],
        [bx, bz] = p.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= L; s += 6) {
        const x = ax + ((bx - ax) * s) / (L || 1),
          z = az + ((bz - az) * s) / (L || 1);
        for (let ox = -1; ox <= 1; ox++)
          for (let oz = -1; oz <= 1; oz++) {
            const gx = Math.floor((x + half) / PC) + ox,
              gz = Math.floor((z + half) / PC) + oz;
            if (gx >= 0 && gz >= 0 && gx < pn && gz < pn) pisteR[gz * pn + gx] = 1;
          }
      }
    }
  }
  const usedLight = new Set<number>();

  const put = (d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) => {
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    d[i + 3] = a;
  };
  const curv = (d: number) => ((d * d) / (2 * 6371000)) * 0.87;
  const farEl = Math.atan2(230 - eyeY - curv(30000), 30000);

  const col = (c: number): void => {
    // direction of this column: cylinder local (sin θ, cos θ) -> world through the interior frame's yaw
    const th = ((c + 0.5) / W) * Math.PI * 2;
    const lx = Math.sin(th),
      lz = Math.cos(th);
    const wx = lx * cy + lz * sy,
      wz = -lx * sy + lz * cy;
    const bearing = ((Math.atan2(wx, -wz) * 180) / Math.PI + 360) % 360;
    // sky first (whole column), the land paints over it
    for (let row = 0; row < H; row++) {
      const el = elOf(row),
        i = (row * W + c) * 4;
      const up = Math.max(0, el) / 0.6;
      const south = Math.max(0, Math.cos(((bearing - 180) * Math.PI) / 180));
      // day: the game's polar-noon twilight (lavender, as world/sky.ts), peach / pink glow low in the south
      const glow = Math.exp(-Math.max(0, el) * 7) * (0.35 + 0.65 * south);
      let r = 0.5 + 0.42 * glow,
        g = 0.5 + 0.18 * glow,
        b = 0.74 - 0.02 * glow;
      r = r * (1 - up) + 0.3 * up;
      g = g * (1 - up) + 0.33 * up;
      b = b * (1 - up) + 0.62 * up;
      put(dd, i, r * 255, g * 255, b * 255, 255);
      // night: navy and stars; the aurora curtain in the north goes in the alpha (1 = none), lit by the shader
      const h = Math.exp(-Math.max(0, el) * 5);
      let nr = 0.02 + 0.07 * h,
        ng = 0.04 + 0.1 * h,
        nb = 0.11 + 0.18 * h;
      const north = Math.cos(((bearing - 345) * Math.PI) / 180);
      let band = 0;
      // low over the northern horizon, so it shows in the windows (their tops are ~11° above the eye)
      if (north > 0.1 && el > 0.02 && el < 0.4) {
        const wave = Math.sin(bearing * 0.09 + Math.sin(bearing * 0.031) * 3);
        band = (Math.exp(-(((el - 0.12 - wave * 0.035) / 0.06) ** 2)) * (north - 0.1)) / 0.9;
      }
      if (el > 0.02 && hash(c, row) > 0.9965) {
        const k = 0.5 + hash(row, c) * 0.5;
        nr += k;
        ng += k;
        nb += k * 1.05;
      }
      put(nd, i, Math.min(1, nr) * 255, Math.min(1, ng) * 255, Math.min(1, nb) * 255, 255 - band * AURORA_A);
    }

    // far fells (behind everything on the map): exaggerated above the far horizon
    let ybuf = H;
    let fellEl = -Infinity,
      fellD = 0;
    for (const [fb, fd, fh, fw] of FELLS) {
      let db = Math.abs(bearing - fb);
      if (db > 180) db = 360 - db;
      if (db > fw * 2.2) continue;
      const k = Math.exp(-((db / fw) ** 2) * 1.2);
      const d = fd * 1000,
        el = Math.atan2(230 + (fh - 230) * k - eyeY - curv(d), d);
      const ex3 = farEl + (el - farEl) * 3;
      if (ex3 > fellEl) {
        fellEl = ex3;
        fellD = d;
      }
    }
    // lowland horizon (the forested flats beyond the map edge)
    const lowRow = Math.max(0, Math.floor(rowOf(farEl)));
    const fellRow = fellEl > farEl ? Math.max(0, Math.floor(rowOf(fellEl))) : lowRow;
    for (let row = fellRow; row < H; row++) {
      const i = (row * W + c) * 4;
      const isFell = row < lowRow;
      if (isFell) {
        const t = (row - fellRow) / Math.max(1, lowRow - fellRow);
        put(dd, i, (0.72 - t * 0.1) * 255, (0.71 - t * 0.1) * 255, (0.86 - t * 0.06) * 255, 255);
        put(nd, i, (0.2 - t * 0.05) * 255, (0.24 - t * 0.05) * 255, (0.34 - t * 0.06) * 255, 255);
      } else {
        const t = Math.min(1, (row - lowRow) / 30);
        put(dd, i, (0.55 - 0.12 * t) * 255, (0.55 - 0.12 * t) * 255, (0.72 - 0.1 * t) * 255, 255);
        put(nd, i, (0.07 - 0.02 * t) * 255, (0.09 - 0.02 * t) * 255, (0.15 - 0.03 * t) * 255, 255);
      }
    }
    void fellD;

    // the map: ray-march the heightfield from the window outwards, nearest first (each sample paints the rows it
    // newly reveals above everything nearer)
    let d = 11,
      edge = false;
    const order: { row0: number; row1: number; r: number; g: number; b: number; nr: number; ng: number; nb: number; a: number; light: number }[] = [];
    while (d < 9000) {
      const x = ex + wx * d,
        z = ez + wz * d;
      if (Math.abs(x) > half - 2 || Math.abs(z) > half - 2) {
        edge = true;
        break;
      }
      const h = heightAt(x, z);
      const el = Math.atan2(h - eyeY - curv(d), d);
      const row = Math.floor(rowOf(el));
      if (row < ybuf) {
        // shading: slope toward the low southern light; forest from the mask; haze by distance
        const e = Math.max(3, d * 0.01);
        const nx = heightAt(x - e, z) - heightAt(x + e, z),
          nz = heightAt(x, z - e) - heightAt(x, z + e);
        const nl = Math.hypot(nx, 2 * e, nz);
        const lit = 0.72 + 0.28 * ((nz * 0.6 + 2 * e * 0.6 - nx * 0.2) / nl);
        const fo = Math.min(1, density(x, z) * 1.15);
        const speck = fo > 0.15 ? (hash(Math.floor(x / 3), Math.floor(z / 3)) < fo * 0.8 ? 1 : 0.45) : 0;
        const tree = Math.min(1, fo * 0.55 + speck * 0.4 * Math.min(1, 900 / d));
        let r = (0.8 * (1 - tree) + 0.24 * tree) * lit,
          g = (0.81 * (1 - tree) + 0.28 * tree) * lit,
          b = (0.95 * (1 - tree) + 0.36 * tree) * lit;
        const haze = 1 - Math.exp(-d / 4200);
        r = r * (1 - haze) + 0.68 * haze;
        g = g * (1 - haze) + 0.68 * haze;
        b = b * (1 - haze) + 0.85 * haze;
        // night: moonlit blue snow, black forest, lit pistes
        const gx = Math.floor((x + half) / PC),
          gz = Math.floor((z + half) / PC);
        const onPiste = gx >= 0 && gz >= 0 && gx < pn && gz < pn && pisteR[gz * pn + gx] === 1;
        let nr = (0.3 * (1 - tree) + 0.05 * tree) * lit,
          ng = (0.36 * (1 - tree) + 0.07 * tree) * lit,
          nb = (0.5 * (1 - tree) + 0.1 * tree) * lit;
        if (onPiste && tree < 0.6) {
          nr = 0.62;
          ng = 0.64;
          nb = 0.72;
        }
        const nh = 1 - Math.exp(-d / 3000);
        nr = nr * (1 - nh) + 0.08 * nh;
        ng = ng * (1 - nh) + 0.1 * nh;
        nb = nb * (1 - nh) + 0.17 * nh;
        const k = key(x, z);
        let light = 0;
        if (!usedLight.has(k) && lightGrid.has(k)) {
          usedLight.add(k);
          light = lightGrid.get(k)!;
        }
        order.push({ row0: row, row1: ybuf, r, g, b, nr, ng, nb, a: Math.min(1, d / 6000), light });
        ybuf = row;
        if (row <= 0) break;
      }
      d = d * 1.008 + 0.6;
    }
    if (!edge && ybuf > lowRow) {
      // (looking at the fell itself: nothing reaches the far horizon)
    }
    for (const s of order) {
      for (let row = Math.max(0, s.row0); row < Math.min(H, s.row1); row++) {
        const i = (row * W + c) * 4;
        put(dd, i, s.r * 255, s.g * 255, s.b * 255, (0.4 + 0.6 * s.a) * 255);
        put(nd, i, s.nr * 255, s.ng * 255, s.nb * 255, 255);
      }
      if (s.light > 0 && s.row0 > 1 && s.row0 < H - 2) {
        // a warm cluster of lit windows / a lamp, a little above the ground point
        const n = Math.min(3, Math.ceil(s.light));
        for (let k = 0; k < n; k++) {
          const row = s.row0 - 1 - k,
            i = (row * W + c) * 4;
          if (row < 0) break;
          const w = 0.75 + hash(c, k) * 0.25;
          put(nd, i, 255 * w, 205 * w, 130 * w, 255);
          put(dd, i, Math.min(255, dd[i] * 0.9 + 25), dd[i + 1] * 0.9, dd[i + 2] * 0.85, dd[i + 3]);
        }
      }
    }
    // nearest pixels (below the first sample: the deck / the snow right under the windows)
    for (let row = Math.max(0, order.length ? order[0].row1 : ybuf); row < H; row++) {
      const i = (row * W + c) * 4;
      put(dd, i, 0.8 * 255, 0.81 * 255, 0.93 * 255, 102);
      put(nd, i, 0.22 * 255, 0.26 * 255, 0.36 * 255, 255);
    }
  };
  // soften the hard sample edges a touch: the far land rows are only a few pixels tall
  const mk = (img: ImageData): THREE.CanvasTexture => {
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    cv.getContext("2d")!.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = low ? 1 : 4;
    return t;
  };
  return { c: 0, w: W, col, finish: () => ({ day: mk(day), night: mk(night) }) };
}

/** how far the aurora lowers the night alpha at the curtain's brightest (of 255): the shader reads it back */
const AURORA_A = 128;

export interface PanoUniforms {
  uNightMap: { value: THREE.Texture | null };
  /** the aurora outside (render/weather.ts weather.aurora, 0..1) */
  uAurora: { value: number };
  uN: { value: number };
  uSun: { value: number };
  uCloud: { value: number };
  uWhite: { value: number };
}

/** The panorama material: day map, night map blended by uN; overcast / blizzard grey the distance out. */
export function panoramaMaterial(): { mat: THREE.MeshBasicMaterial; u: PanoUniforms } | null {
  const tex = tuikkuPanorama();
  if (!tex) return null;
  const u: PanoUniforms = {
    uNightMap: { value: tex.night },
    uAurora: { value: 0 },
    uN: { value: 1 },
    uSun: { value: 0 },
    uCloud: { value: 0 },
    uWhite: { value: 0 },
  };
  const mat = new THREE.MeshBasicMaterial({ map: tex.day, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uNightMap;\nuniform float uN, uSun, uCloud, uWhite, uAurora;")
      .replace(
        "#include <map_fragment>",
        `vec4 dT = texture2D( map, vMapUv );
        vec4 nT = texture2D( uNightMap, vMapUv );
        float far = clamp( ( dT.a - 0.4 ) / 0.6, 0.0, 1.0 );
        vec3 c = mix( dT.rgb, nT.rgb, uN );
        c += vec3( 0.1, 0.75, 0.42 ) * clamp( ( 1.0 - nT.a ) * ${(255 / AURORA_A).toFixed(3)}, 0.0, 1.0 ) * uAurora * uN;
        c = mix( c, c * vec3( 1.16, 1.18, 1.1 ) + vec3( 0.03, 0.03, 0.02 ), uSun * ( 1.0 - uN ) );
        vec3 grey = mix( vec3( 0.62, 0.66, 0.72 ), vec3( 0.05, 0.06, 0.09 ), uN );
        c = mix( c, grey, uCloud * far * 0.85 );
        c = mix( c, grey * 1.08, uWhite * ( 0.4 + 0.6 * far ) );
        diffuseColor.rgb *= c;`,
      );
  };
  mat.customProgramCacheKey = () => "tuikku-pano";
  return { mat, u };
}
