import { hashStr } from "../../seeded";
import { rng } from "../util";
import { hasMarks, iconStrokes, layLetters, type Pen, type Stroke, stroke } from "./letters";
import type { SignColor, SignMake, VenueSignSpec } from "./spec";

export interface SignPaint {
  colors: Record<SignColor, string>;
  kelo: string;
  tray: string;
  tin: string;
  /** Printed flat with an ink line round it: no grain, glow or shade. */
  flat?: boolean;
}

export const SIGN_PAINT: SignPaint = {
  colors: {
    cream: "#f3ecda",
    black: "#1d1a18",
    blue: "#23487c",
    red: "#a92a20",
    green: "#24573f",
    yellow: "#f0bd3c",
    amber: "#ff9a3c",
    pink: "#ff5d7e",
    ice: "#8fdcf0",
    brown: "#5a3823",
  },
  kelo: "#b3aea2",
  tray: "#191b1f",
  tin: "#8b9094",
};

/** Metres. */
interface Shape {
  cap: number;
  gap: number;
  weight: number;
  side: number;
  edge: number;
}
const SHAPES: Record<SignMake, Shape> = {
  kelo: { cap: 0.52, gap: 36, weight: 18, side: 0.5, edge: 0.27 },
  letters: { cap: 0.66, gap: 46, weight: 24, side: 0.16, edge: 0.14 },
  neon: { cap: 0.54, gap: 38, weight: 10, side: 0.36, edge: 0.24 },
  box: { cap: 0.52, gap: 38, weight: 23, side: 0.34, edge: 0.24 },
  enamel: { cap: 0.46, gap: 42, weight: 20, side: 0.36, edge: 0.24 },
};
const SMALL_CAP = 0.26,
  SMALL_GAP = 62,
  LINE_GAP = 0.2,
  /** What the dots of Ä need over the capitals, in parts of their height. */
  DOTS = 0.34,
  SLANT = 0.16,
  WIDEST = 6;

export interface SignLayout {
  w: number;
  h: number;
  lines: { x: number; y: number; cap: number; strokes: Stroke[]; small: boolean }[];
}

/** Where every line goes on the sign, in metres from its top left corner. */
export function signLayout(spec: VenueSignSpec): SignLayout {
  const S = SHAPES[spec.make];
  const icon = spec.icon ? S.cap * 1.35 : 0,
    iconRoom = spec.icon ? icon + 0.24 : 0;
  const lean = spec.make === "neon" ? SLANT : 0;
  const room = WIDEST - S.side * 2 - iconRoom;
  const row = (text: string, gap: number, cap: number, small: boolean) => {
    const laid = layLetters(text, gap);
    return { text: laid, cap: Math.min(cap, room / (laid.width / 100 + lean)), small };
  };
  const rows = [
    ...(spec.above ? [row(spec.above, SMALL_GAP, SMALL_CAP, true)] : []),
    row(spec.name, S.gap, S.cap, false),
    ...(spec.below ? [row(spec.below, SMALL_GAP, SMALL_CAP, true)] : []),
  ];
  const wide = (r: (typeof rows)[number]) => (r.text.width / 100 + lean) * r.cap;
  const words = Math.max(...rows.map(wide));
  const w = words + S.side * 2 + iconRoom;
  let y = S.edge;
  const lines: SignLayout["lines"] = rows.map((r) => {
    if (!r.small && hasMarks(spec.name)) y += spec.above ? r.cap * DOTS - 0.06 : Math.max(0, r.cap * DOTS + 0.12 - S.edge);
    const at = { x: S.side + iconRoom + (words - wide(r)) / 2, y, cap: r.cap, strokes: r.text.strokes, small: r.small };
    y += r.cap + LINE_GAP;
    return at;
  });
  const h = y - LINE_GAP + S.edge;
  if (spec.icon) lines.push({ x: S.side - 0.08, y: (h - icon) / 2, cap: icon, strokes: iconStrokes(spec.icon).strokes, small: true });
  return { w, h, lines };
}

type G = CanvasRenderingContext2D;
const SLAB_WAVE = 0.09;

function plate(g: G, w: number, h: number, inset: number, r: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(inset, inset, w - inset * 2, h - inset * 2, r);
  g.fill();
}
function frame(g: G, w: number, h: number, inset: number, r: number, line: number, color: string): void {
  g.strokeStyle = color;
  g.lineWidth = line;
  g.beginPath();
  g.roundRect(inset, inset, w - inset * 2, h - inset * 2, r);
  g.stroke();
}

/** The slab keeps the shape the tree gave it: wavy long edges and ends sawn askew. */
function slab(g: G, w: number, h: number, r: () => number): void {
  const n = Math.max(3, Math.round(w / 0.7));
  const wave = () => r() * SLAB_WAVE;
  const [left, right] = [0.06 + r() * 0.12, 0.06 + r() * 0.12];
  const edge = (from: number, to: number, y: (d: number) => number) => {
    let x = from,
      d = wave();
    g.lineTo(from, y(d));
    for (let i = 1; i <= n; i++) {
      const nx = from + ((to - from) * i) / n,
        nd = wave();
      g.bezierCurveTo(x + (nx - x) * 0.45, y(d), x + (nx - x) * 0.55, y(nd), nx, y(nd));
      x = nx;
      d = nd;
    }
  };
  g.beginPath();
  g.moveTo(0, h / 2);
  edge(left, w - 0.02, (d) => d);
  g.lineTo(w - right * 0.4, h * 0.45);
  edge(w - right, 0.02, (d) => h - d);
  g.closePath();
}

function kelo(g: G, w: number, h: number, p: SignPaint, r: () => number): void {
  slab(g, w, h, r);
  g.fillStyle = p.kelo;
  g.fill();
  g.save();
  g.clip();
  g.lineCap = "round";
  for (const end of [0, 1])
    for (let i = 0; i < 3; i++) {
      const y = h * (0.2 + r() * 0.6),
        x = end ? w : 0,
        long = (0.14 + r() * 0.2) * (end ? -1 : 1);
      g.strokeStyle = "#4b453c";
      g.lineWidth = 0.014;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + long, y + (r() - 0.5) * 0.03);
      g.stroke();
    }
  const lines = p.flat ? Math.round(w * 1.6) : Math.round(w * h * 26);
  for (let i = 0; i < lines; i++) {
    const x = r() * w,
      y = r() * h,
      len = 0.3 + r() * 1.3,
      sag = (r() - 0.5) * 0.05;
    g.strokeStyle = p.flat ? p.colors.black : r() < 0.55 ? "#6f695f" : "#dcd8cd";
    g.globalAlpha = p.flat ? 0.45 : 0.16 + r() * 0.3;
    g.lineWidth = p.flat ? 0.012 : 0.008 + r() * 0.02;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + len / 2, y + sag, x + len, y);
    g.stroke();
  }
  g.globalAlpha = 1;
  if (!p.flat) {
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, "rgba(255,246,224,0.28)");
    shade.addColorStop(0.55, "rgba(255,246,224,0)");
    shade.addColorStop(1, "rgba(52,44,36,0.34)");
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
  }
  g.restore();
  for (const x of [0.24, w - 0.24])
    for (const y of [h * 0.3, h * 0.7])
      for (const [size, color] of [
        [0.034, "#38332d"],
        [0.02, p.tin],
      ] as const) {
        g.fillStyle = color;
        g.beginPath();
        g.arc(x, y, size, 0, Math.PI * 2);
        g.fill();
      }
}

function tray(g: G, w: number, h: number, p: SignPaint): void {
  plate(g, w, h, 0, 0.05, p.tray);
  frame(g, w, h, 0.035, 0.04, 0.03, p.flat ? p.colors.cream : "#3a3e45");
}

function shopBox(g: G, w: number, h: number, p: SignPaint, ground: string): void {
  plate(g, w, h, 0, 0.09, p.flat ? p.colors.black : p.tin);
  plate(g, w, h, 0.055, 0.06, ground);
  if (p.flat) return;
  g.save();
  g.beginPath();
  g.roundRect(0.055, 0.055, w - 0.11, h - 0.11, 0.06);
  g.clip();
  const tubes = g.createLinearGradient(0, 0, 0, h);
  for (const [at, a] of [
    [0, 0.24],
    [0.3, 0],
    [0.5, 0.1],
    [0.7, 0],
    [1, 0.3],
  ])
    tubes.addColorStop(at, `rgba(84,60,24,${a})`);
  g.fillStyle = tubes;
  g.fillRect(0, 0, w, h);
  g.restore();
}

function enamel(g: G, w: number, h: number, p: SignPaint, ground: string, ink: string, r: () => number): void {
  plate(g, w, h, 0, 0.13, p.flat ? p.colors.black : ink);
  plate(g, w, h, p.flat ? 0.03 : 0.04, 0.1, ground);
  frame(g, w, h, 0.105, 0.06, 0.022, ink);
  if (!p.flat) {
    const sheen = g.createLinearGradient(0, 0, w * 0.35, h);
    sheen.addColorStop(0, "rgba(255,255,255,0.2)");
    sheen.addColorStop(0.45, "rgba(255,255,255,0)");
    sheen.addColorStop(1, "rgba(0,0,0,0.16)");
    g.fillStyle = sheen;
    g.beginPath();
    g.roundRect(0.04, 0.04, w - 0.08, h - 0.08, 0.1);
    g.fill();
  }
  for (const x of [0.17, w - 0.17])
    for (const y of [0.17, h - 0.17]) {
      if (!p.flat && r() < 0.7) {
        g.fillStyle = "#5b2f1c";
        g.beginPath();
        g.ellipse(x + (r() - 0.5) * 0.03, y + 0.02, 0.045 + r() * 0.03, 0.05 + r() * 0.03, r() * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = p.flat ? ink : "#b9b4a8";
      g.beginPath();
      g.arc(x, y, 0.024, 0, Math.PI * 2);
      g.fill();
    }
}

function pens(spec: VenueSignSpec, p: SignPaint, weight: number, small: boolean): Pen[] {
  const ink = p.colors[spec.ink],
    ground = p.colors[spec.ground];
  switch (spec.make) {
    case "kelo":
      return [...(p.flat ? [] : [{ color: "#e9e5da", weight, dx: 2, dy: 3, alpha: 0.8 }]), { color: ink, weight }];
    case "letters": {
      if (small) return [{ color: ink, weight: 15 }];
      const cut = { cap: "butt", join: "miter" } as const;
      return [
        { color: ground, weight: weight + 18, cap: "square", join: "miter", dy: 2 },
        { color: ground, weight: weight + 14, cap: "square", join: "miter", dx: 3, dy: 9 },
        { color: ink, weight, ...cut },
      ];
    }
    case "neon": {
      const slant = SLANT;
      if (p.flat) return [{ color: ink, weight: weight + 3, slant }];
      return [
        { color: "#4c4f55", weight: 5, slant, dx: 5, dy: 8 },
        { color: ink, weight: weight + 24, alpha: 0.12, slant },
        { color: ink, weight: weight + 12, alpha: 0.26, slant },
        { color: ink, weight: weight + 2, slant },
        { color: "#fff4e2", weight: weight * 0.36, alpha: 0.85, slant },
      ];
    }
    case "box":
      return [{ color: ink, weight, cap: "butt", join: "miter" }];
    case "enamel":
      return [{ color: ink, weight, cap: "butt", join: "round" }];
  }
}

export function paintSign(spec: VenueSignSpec, seed: string, p: SignPaint, pxPerM: number): HTMLCanvasElement {
  const { w, h, lines } = signLayout(spec);
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(w * pxPerM);
  cv.height = Math.ceil(h * pxPerM);
  const g = cv.getContext("2d")!;
  g.scale(cv.width / w, cv.height / h);
  g.miterLimit = 4;
  const r = rng(hashStr(seed, 77));
  const ink = p.colors[spec.ink],
    ground = p.colors[spec.ground];
  if (spec.make === "kelo") kelo(g, w, h, p, r);
  else if (spec.make === "neon") tray(g, w, h, p);
  else if (spec.make === "box") shopBox(g, w, h, p, ground);
  else if (spec.make === "enamel") enamel(g, w, h, p, ground, ink, r);
  else
    for (const l of lines)
      if (l.small) {
        g.fillStyle = ground;
        g.fillRect(0.02, l.y - 0.1, w - 0.04, l.cap + 0.2);
      }
  const weight = SHAPES[spec.make].weight;
  for (const l of lines) stroke(g, l.strokes, l.x, l.y, l.cap, pens(spec, p, l.small && l.cap < 0.4 ? weight * 0.9 : l.small ? 9 : weight, l.small));
  return cv;
}
