// Safari has no CanvasRenderingContext2D.filter: setting it does nothing and reports nothing.
export const canvasFilters = typeof CanvasRenderingContext2D !== "undefined" && "filter" in CanvasRenderingContext2D.prototype;

/** Three rows of red, green, blue and a constant, for colours from 0 to 255. */
type ColourMatrix = readonly number[];

const LUMA = [0.213, 0.715, 0.072];
const towardsGrey = (s: number): ColourMatrix => [0, 1, 2].flatMap((row) => [...LUMA.map((l, col) => l * (1 - s) + (row === col ? s : 0)), 0]);

function sepia(amount: number): ColourMatrix {
  const full = [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0];
  return full.map((v, i) => v * amount + (i % 5 === 0 ? 1 - amount : 0));
}

function hueRotate(deg: number): ColourMatrix {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  const sines = [-0.213, -0.715, 0.928, 0.143, 0.14, -0.283, -0.787, 0.715, 0.072];
  return [0, 1, 2].flatMap((row) => [...LUMA.map((l, col) => l + c * ((row === col ? 1 : 0) - l) + s * sines[row * 3 + col]), 0]);
}

const scale = (k: number, add = 0): ColourMatrix => [k, 0, 0, add, 0, k, 0, add, 0, 0, k, add];

const MATRICES: Record<string, (amount: number) => ColourMatrix> = {
  saturate: towardsGrey,
  grayscale: (a) => towardsGrey(1 - Math.min(1, a)),
  brightness: (k) => scale(k),
  contrast: (k) => scale(k, 127.5 * (1 - k)),
  sepia: (a) => sepia(Math.min(1, a)),
  "hue-rotate": hueRotate,
};

export function colourMatrices(css: string): ColourMatrix[] {
  return [...css.matchAll(/([a-z-]+)\((-?[\d.]+)(?:deg)?\)/g)].map(([, name, amount]) => {
    const make = MATRICES[name];
    if (!make) throw new Error(`no canvas fallback for the filter ${name}`);
    return make(Number(amount));
  });
}

export function filterPixels(px: Uint8ClampedArray, css: string): void {
  for (const m of colourMatrices(css))
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i],
        g = px[i + 1],
        b = px[i + 2];
      px[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
      px[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
      px[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
    }
}

type Rect = [x: number, y: number, w: number, h: number];

/** drawImage() through a CSS colour filter, in every browser. */
export function drawFiltered(g: CanvasRenderingContext2D, css: string, img: CanvasImageSource, from: Rect, to: Rect): void {
  if (canvasFilters) {
    g.filter = css;
    g.drawImage(img, ...from, ...to);
    g.filter = "none";
    return;
  }
  g.drawImage(img, ...from, ...to);
  if (css === "none") return;
  const data = g.getImageData(...to);
  filterPixels(data.data, css);
  g.putImageData(data, to[0], to[1]);
}

/** Three box blurs look like the Gaussian of CSS blur(). */
function boxRadii(sigma: number): number[] {
  const ideal = Math.sqrt(4 * sigma * sigma + 1);
  const small = Math.max(1, 2 * Math.floor((ideal - 1) / 2) + 1);
  const smallOnes = Math.round((12 * sigma * sigma - 3 * small * small - 12 * small - 9) / (-4 * small - 4));
  return [0, 1, 2].map((i) => ((i < smallOnes ? small : small + 2) - 1) / 2);
}

function boxLine(a: Float32Array, line: Float32Array, start: number, step: number, n: number, r: number): void {
  for (let i = 0; i < n; i++) line[i] = a[start + i * step];
  const at = (i: number) => line[Math.max(0, Math.min(n - 1, i))];
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += at(i);
  for (let i = 0; i < n; i++) {
    a[start + i * step] = sum / (2 * r + 1);
    sum += at(i + r + 1) - at(i - r);
  }
}

export function blurGrey(a: Float32Array, w: number, h: number, sigma: number): void {
  const line = new Float32Array(Math.max(w, h));
  for (const r of boxRadii(sigma)) {
    for (let y = 0; y < h; y++) boxLine(a, line, y * w, 1, w, r);
    for (let x = 0; x < w; x++) boxLine(a, line, x, w, h, r);
  }
}
