import type * as THREE from "three";
import { canvas, tex } from "./geo";

type Pen = CanvasRenderingContext2D;

const SKIN = ["#e6c2a0", "#d8ab86", "#eccfb4", "#c99772"];
const HAIR = ["#5a4634", "#a9a59c", "#8a5a33", "#e2ddd2", "#2f2a27"];
const BACKS = ["#66735f", "#6f6552", "#56666f", "#7a5a4c"];
const COATS = ["#2f4a5f", "#7a2f2c", "#4c5a3c", "#3a3633", "#8a6a3a"];
const FRAMES = ["#c9a24a", "#3b2a1e", "#8d6a3a", "#d8d2c4"];

function regular(g: Pen, who: number, x: number, y: number, w: number, h: number): void {
  const at = (list: string[], k: number) => list[(who * k + (who >> 1)) % list.length];
  const cx = x + w / 2,
    cy = y + h * 0.44,
    r = w * 0.21;
  g.fillStyle = at(BACKS, 3);
  g.fillRect(x, y, w, h);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = at(COATS, 2);
  g.beginPath();
  g.ellipse(cx, y + h * 1.02, w * 0.4, h * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = at(HAIR, 3);
  const cap = who % 4 === 1;
  g.beginPath();
  g.ellipse(cx, cy - r * 0.25, r * 1.14, r * 1.2, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = at(SKIN, 5);
  g.beginPath();
  g.ellipse(cx, cy + r * 0.12, r * 0.96, r * 1.18, 0, 0, Math.PI * 2);
  g.fill();
  if (cap) {
    g.fillStyle = at(COATS, 7);
    g.fillRect(cx - r * 1.15, cy - r * 1.25, r * 2.3, r * 0.75);
    g.fillRect(cx - r * 1.35, cy - r * 0.6, r * 2.7, r * 0.2);
  }
  g.fillStyle = "#2a2320";
  for (const s of [-1, 1]) g.fillRect(cx + s * r * 0.4 - r * 0.13, cy, r * 0.26, r * 0.14);
  g.fillRect(cx - r * 0.35, cy + r * 0.72, r * 0.7, r * 0.1);
  g.fillStyle = "rgba(90,50,30,0.35)";
  g.fillRect(cx - r * 0.1, cy + r * 0.12, r * 0.2, r * 0.36);
  if (who % 3 === 2) {
    g.strokeStyle = "#2a2320";
    g.lineWidth = Math.max(2, r * 0.1);
    for (const s of [-1, 1]) g.strokeRect(cx + s * r * 0.42 - r * 0.3, cy - r * 0.16, r * 0.6, r * 0.48);
  }
  if (who % 5 === 3) {
    g.fillStyle = at(HAIR, 3);
    g.fillRect(cx - r * 0.75, cy + r * 0.85, r * 1.5, r * 0.6);
  }
  g.restore();
}

/** `n` framed portraits side by side; with `away` the last frame is empty and carries that name. */
export function portraitRow(n: number, first: number, away?: string): THREE.CanvasTexture {
  const cell = 96,
    H = 112;
  const [c, g] = canvas(cell * n, H);
  for (let i = 0; i < n; i++) {
    const who = first + i;
    const small = who % 3 === 1 ? 7 : 0;
    const x = i * cell + 5 + small,
      y = 3 + small,
      w = cell - 10 - small * 2,
      h = H - 6 - small * 2;
    g.fillStyle = FRAMES[(who * 3) % FRAMES.length];
    g.fillRect(x, y, w, h);
    g.fillStyle = "#efe7d6";
    g.fillRect(x + 7, y + 7, w - 14, h - 14);
    if (away && i === n - 1) {
      g.fillStyle = "#2a2320";
      g.textAlign = "center";
      g.font = "bold 13px Georgia, serif";
      away.split("|").forEach((line, k) => {
        g.fillText(line, x + w / 2, y + h * 0.42 + k * 17, w - 18);
      });
      continue;
    }
    regular(g, who, x + 11, y + 11, w - 22, h - 28);
    g.fillStyle = "#b8963f";
    g.fillRect(x + w * 0.3, y + h - 13, w * 0.4, 5);
  }
  return tex(c);
}

export function noticeTexture(lines: string[], fg: string, bg: string, aspect: number): THREE.CanvasTexture {
  const H = 192,
    W = Math.min(768, Math.round(H * aspect));
  const [c, g] = canvas(W, H);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = fg;
  g.lineWidth = 5;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const step = (H - 36) / lines.length;
  let size = step * 0.86;
  const fit = () => {
    g.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
    return Math.max(...lines.map((line) => g.measureText(line).width));
  };
  const widest = fit();
  if (widest > W - 44) {
    size *= (W - 44) / widest;
    fit();
  }
  lines.forEach((line, i) => {
    g.fillText(line, W / 2, 18 + step * (i + 0.5));
  });
  return tex(c);
}

const outline = (g: Pen, W: number, H: number, points: [number, number][], ink: string): void => {
  g.fillStyle = ink;
  g.beginPath();
  g.moveTo(points[0][0] * W, points[0][1] * H);
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i],
      [nx, ny] = points[i + 1];
    g.quadraticCurveTo(x * W, y * H, ((x + nx) / 2) * W, ((y + ny) / 2) * H);
  }
  const last = points[points.length - 1];
  g.lineTo(last[0] * W, last[1] * H);
  g.closePath();
  g.fill();
};

/** Feet, knees, belly, chin and nose, read from the left as an ordinary row of fells. */
const SLEEPER: [number, number][] = [
  [0, 1],
  [0, 0.86],
  [0.07, 0.86],
  [0.1, 0.52],
  [0.125, 0.5],
  [0.15, 0.78],
  [0.24, 0.72],
  [0.31, 0.5],
  [0.38, 0.7],
  [0.45, 0.66],
  [0.52, 0.3],
  [0.62, 0.3],
  [0.68, 0.62],
  [0.735, 0.66],
  [0.755, 0.56],
  [0.77, 0.6],
  [0.785, 0.56],
  [0.8, 0.36],
  [0.815, 0.52],
  [0.84, 0.46],
  [0.88, 0.54],
  [0.92, 0.82],
  [1, 0.86],
  [1, 1],
];

export function sleepingFell(aspect: number): THREE.CanvasTexture {
  const H = 200,
    W = Math.min(1024, Math.round(H * aspect));
  const [c, g] = canvas(W, H);
  for (const [y, h, ink] of [
    [0, 0.42, "#5f7f92"],
    [0.42, 0.2, "#93a6a4"],
    [0.62, 0.14, "#d8b98a"],
    [0.76, 0.24, "#e6cf9c"],
  ] as const) {
    g.fillStyle = ink;
    g.fillRect(0, y * H, W, h * H + 1);
  }
  outline(
    g,
    W,
    H,
    [
      [0, 1],
      [0, 0.72],
      [0.2, 0.6],
      [0.4, 0.74],
      [0.6, 0.62],
      [0.86, 0.72],
      [1, 0.6],
      [1, 1],
    ],
    "#8d9d99",
  );
  outline(g, W, H, SLEEPER, "#e9e9df");
  g.strokeStyle = "#3d4a50";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0.832 * W, 0.6 * H, 9, 0.25, Math.PI - 0.25);
  g.stroke();
  g.fillStyle = "#33463c";
  for (let i = 0; i < W / 7; i++) {
    const x = i * 7 + ((i * 13) % 5),
      h = 12 + ((i * 29) % 17);
    g.beginPath();
    g.moveTo(x, H - 6 - h);
    g.lineTo(x - h * 0.24, H);
    g.lineTo(x + h * 0.24, H);
    g.fill();
  }
  g.fillStyle = "#f1efe4";
  for (const [x, y, size] of [
    [0.775, 0.34, 26],
    [0.75, 0.24, 34],
    [0.72, 0.17, 44],
  ] as const) {
    g.font = `bold ${size}px Georgia, serif`;
    g.fillText("z", x * W, y * H + size * 0.3);
  }
  return tex(c);
}

/** A board in columns: the first line is the heading, and a dish that starts with "-" is crossed out. */
export function dishBoard([title, ...dishes]: string[], aspect: number): THREE.CanvasTexture {
  const H = 192,
    W = Math.min(1024, Math.round(H * aspect));
  const [c, g] = canvas(W, H);
  g.fillStyle = "#23282a";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#e9e3d0";
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.font = "italic bold 36px Georgia, serif";
  g.fillText(title, W / 2, 28);
  const columns = Math.max(1, Math.round(W / 330)),
    rows = Math.ceil(dishes.length / columns);
  const step = (H - 60) / rows,
    wide = W / columns;
  g.textAlign = "left";
  dishes.forEach((dish, i) => {
    const gone = dish.startsWith("-"),
      text = gone ? dish.slice(1) : dish;
    const x = Math.floor(i / rows) * wide + 26,
      y = 56 + step * ((i % rows) + 0.5);
    g.font = `${gone ? "" : "bold "}${Math.min(30, step * 0.8)}px Georgia, serif`;
    g.fillStyle = gone ? "#9a9c94" : "#f0c867";
    g.fillText(text, x, y, wide - 40);
    if (!gone) return;
    g.strokeStyle = "#d8d3c2";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - 8, y + 4);
    g.lineTo(x + Math.min(wide - 40, g.measureText(text).width) + 8, y - 4 + (i % 3) * 3);
    g.stroke();
  });
  return tex(c);
}

const STEER: [number, number][] = [
  [0.1, 0.4],
  [0.06, 0.36],
  [0.04, 0.3],
  [0.1, 0.24],
  [0.17, 0.17],
  [0.27, 0.24],
  [0.4, 0.2],
  [0.6, 0.23],
  [0.8, 0.19],
  [0.88, 0.24],
  [0.9, 0.42],
  [0.87, 0.6],
  [0.85, 0.72],
  [0.855, 0.9],
  [0.79, 0.9],
  [0.78, 0.7],
  [0.72, 0.62],
  [0.5, 0.68],
  [0.37, 0.65],
  [0.36, 0.9],
  [0.3, 0.9],
  [0.29, 0.66],
  [0.22, 0.56],
  [0.18, 0.42],
];
const CUTS: [string, number, number][] = [
  ["NECK", 0.225, 0.36],
  ["CHUCK", 0.335, 0.33],
  ["RIB", 0.45, 0.32],
  ["SIRLOIN", 0.585, 0.33],
  ["RUMP", 0.79, 0.34],
  ["SHOULDER", 0.31, 0.52],
  ["BRISKET", 0.47, 0.55],
  ["FLANK", 0.66, 0.53],
  ["ROUND", 0.81, 0.53],
];

/** The butcher's chart of a steer, with one part that is not on the menu. */
export function steerChart(): THREE.CanvasTexture {
  const W = 768,
    H = 422;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#e6dcc0";
  g.fillRect(0, 0, W, H);
  outline(g, W, H, STEER, "#7a2f28");
  g.strokeStyle = "#7a2f28";
  g.lineCap = "round";
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(0.885 * W, 0.24 * H);
  g.quadraticCurveTo(0.96 * W, 0.3 * H, 0.94 * W, 0.62 * H);
  g.stroke();
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(0.13 * W, 0.22 * H);
  g.quadraticCurveTo(0.1 * W, 0.1 * H, 0.16 * W, 0.08 * H);
  g.stroke();
  g.strokeStyle = "#e6dcc0";
  g.lineWidth = 4;
  for (const [x0, y0, x1, y1] of [
    [0.19, 0.18, 0.25, 0.6],
    [0.28, 0.2, 0.29, 0.44],
    [0.4, 0.18, 0.4, 0.68],
    [0.5, 0.18, 0.5, 0.44],
    [0.69, 0.18, 0.72, 0.66],
    [0.26, 0.44, 0.9, 0.44],
    [0.57, 0.44, 0.57, 0.7],
  ]) {
    g.beginPath();
    g.moveTo(x0 * W, y0 * H);
    g.lineTo(x1 * W, y1 * H);
    g.stroke();
  }
  g.fillStyle = "#f3ead2";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = 'bold 20px "Trebuchet MS", Arial, sans-serif';
  for (const [name, x, y] of CUTS) g.fillText(name, x * W, y * H);
  g.fillStyle = "#3a2a20";
  g.font = "italic bold 21px Georgia, serif";
  g.textAlign = "left";
  g.fillText("face: has a name, not for sale", 0.02 * W, 0.955 * H);
  g.textAlign = "right";
  g.fillText("wags: free", 0.98 * W, 0.7 * H);
  return tex(c);
}

/** The dial goes from minus forty to plus forty and is wrong all year but for one day in April. */
export function zeroDial(): THREE.CanvasTexture {
  const S = 384,
    m = S / 2;
  const [c, g] = canvas(S, S);
  g.fillStyle = "#eeeade";
  g.beginPath();
  g.arc(m, m, m - 2, 0, Math.PI * 2);
  g.fill();
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI * (0.75 + (i / 16) * 1.5),
      big = i % 2 === 0,
      degrees = -40 + i * 5;
    g.strokeStyle = degrees < 0 ? "#2f5f86" : degrees > 0 ? "#b5382c" : "#1f1e1d";
    g.lineWidth = big ? 8 : 4;
    g.beginPath();
    g.moveTo(m + Math.cos(a) * m * 0.92, m + Math.sin(a) * m * 0.92);
    g.lineTo(m + Math.cos(a) * m * (big ? 0.78 : 0.84), m + Math.sin(a) * m * (big ? 0.78 : 0.84));
    g.stroke();
    if (!big) continue;
    g.fillStyle = "#1f1e1d";
    g.font = `bold ${degrees === 0 ? 52 : 30}px "Trebuchet MS", Arial, sans-serif`;
    g.fillText(String(Math.abs(degrees)), m + Math.cos(a) * m * 0.62, m + Math.sin(a) * m * 0.62);
  }
  g.fillStyle = "#1f1e1d";
  g.fillRect(m - 7, m * 0.5, 14, m * 0.62);
  g.beginPath();
  g.moveTo(m - 17, m * 0.53);
  g.lineTo(m, m * 0.36);
  g.lineTo(m + 17, m * 0.53);
  g.fill();
  g.beginPath();
  g.arc(m, m, 20, 0, Math.PI * 2);
  g.fill();
  g.font = "italic bold 25px Georgia, serif";
  g.fillText("always nice", m, m * 1.58);
  g.fillText("in here", m, m * 1.75);
  return tex(c);
}

export function burgerMonarch(): THREE.CanvasTexture {
  const W = 320,
    H = 400;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#4b5a4a";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#3b483c";
  g.fillRect(0, 0, W, H * 0.3);
  const blob = (x: number, y: number, rx: number, ry: number, ink: string) => {
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  blob(160, 400, 142, 170, "#2f4f74");
  blob(160, 292, 104, 52, "#ece7d8");
  for (let i = 0; i < 11; i++) blob(74 + i * 17, 288 + ((i * 13) % 22), 3.5, 7, "#24272b");
  blob(160, 178, 62, 78, "#e2b48c");
  blob(104, 190, 13, 20, "#d59f78");
  blob(216, 190, 13, 20, "#d59f78");
  blob(160, 232, 55, 40, "#a8622f");
  blob(160, 214, 40, 13, "#b8743c");
  blob(160, 224, 17, 6, "#6b2a22");
  blob(160, 190, 13, 15, "#d08d68");
  for (const s of [-1, 1]) {
    blob(160 + s * 25, 164, 11, 7, "#f3ecdc");
    blob(160 + s * 25 + 3, 165, 5, 6, "#24272b");
    g.fillStyle = "#8a4c22";
    g.fillRect(160 + s * 25 - 15, 145, 30, 8);
  }
  g.fillStyle = "#d9ab3c";
  g.beginPath();
  g.moveTo(98, 130);
  g.lineTo(88, 58);
  g.lineTo(122, 92);
  g.lineTo(160, 42);
  g.lineTo(198, 92);
  g.lineTo(232, 58);
  g.lineTo(222, 130);
  g.fill();
  g.fillStyle = "#8f2830";
  g.fillRect(98, 112, 124, 12);
  blob(228, 340, 33, 28, "#e2b48c");
  blob(228, 324, 50, 14, "#c98f4a");
  g.fillStyle = "#5a3426";
  g.fillRect(180, 306, 96, 12);
  g.fillStyle = "#6fa04a";
  g.fillRect(176, 298, 104, 9);
  blob(228, 294, 49, 25, "#c98f4a");
  for (let i = 0; i < 7; i++) blob(196 + i * 11, 280 + ((i * 7) % 9), 2.5, 2, "#f0ddb0");
  return tex(c);
}

interface Line {
  ink: string;
  stops: [string, number, number][];
}
const METRO: Line[] = [
  {
    ink: "#3f6b4f",
    stops: [
      ["Counter", 80, 250],
      ["Sauce", 220, 250],
      ["Extra sauce", 340, 180],
      ["Napkins", 500, 180],
      ["Summit (stairs only)", 690, 90],
    ],
  },
  {
    ink: "#d9a233",
    stops: [
      ["Sauna", 130, 100],
      ["Bigger sauna", 260, 110],
      ["Extra sauce", 340, 180],
      ["Avanto (mind the hole)", 460, 285],
      ["Reindeer depot", 700, 285],
    ],
  },
];

export function metroMap(): THREE.CanvasTexture {
  const W = 896,
    H = 336;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#f3f1e8";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#24272b";
  g.font = 'bold 34px "Trebuchet MS", Arial, sans-serif';
  g.fillText("SIRKKA METRO", 24, 46);
  g.font = 'bold 19px "Trebuchet MS", Arial, sans-serif';
  g.fillText("opens 2087, if the ground thaws", 300, 44);
  g.lineJoin = "round";
  for (const { ink, stops } of METRO) {
    g.strokeStyle = ink;
    g.lineWidth = 13;
    g.beginPath();
    for (const [, x, y] of stops) g.lineTo(x, y);
    g.stroke();
  }
  for (const { stops } of METRO)
    for (const [name, x, y] of stops) {
      g.fillStyle = "#f3f1e8";
      g.strokeStyle = "#24272b";
      g.lineWidth = 5;
      g.beginPath();
      g.arc(x, y, 11, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "#24272b";
      g.fillText(name, x - 12, y + 36);
    }
  return tex(c);
}

const SIGN_FONT = '"Trebuchet MS", Arial, sans-serif';

/** Arrows on one post. They have been turned by guests, and by staff trying to help. */
export function signpost(): THREE.CanvasTexture {
  const W = 640,
    H = 396;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#6b4a2c";
  g.fillRect(W / 2 - 13, 0, 26, H);
  const arrows: [string, number, number, string][] = [
    ["RECEPTION", 1, -0.05, "#e6dfcd"],
    ["RECEPTION", -1, 0.04, "#d9a233"],
    ["ROOMS 1–9", 1, 0.03, "#e6dfcd"],
    ["ROOMS 9–1", -1, -0.05, "#c8d3d2"],
    ["YOU WERE HERE", 1, -0.03, "#d9a233"],
  ];
  g.textAlign = "center";
  g.textBaseline = "middle";
  arrows.forEach(([words, way, tilt, paint], i) => {
    g.save();
    g.translate(W / 2 + way * 44, 42 + i * 76);
    g.rotate(tilt);
    g.fillStyle = paint;
    g.strokeStyle = "#2f2119";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-way * 200, -30);
    g.lineTo(way * 200, -30);
    g.lineTo(way * 245, 0);
    g.lineTo(way * 200, 30);
    g.lineTo(-way * 200, 30);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "#2f2119";
    g.font = `bold 42px ${SIGN_FONT}`;
    g.fillText(words, 0, 3);
    g.restore();
  });
  return tex(c);
}

const ZONES = ["SIRKKA", "KITTILÄ", "KÖNGÄS", "RAATTAMA", "TOKYO", "ROOM 6"];
/** World clocks for a small world: every hour on every dial is six. */
export function sixClocks(): THREE.CanvasTexture {
  const S = 168,
    H = 222;
  const [c, g] = canvas(S * 3, H * 2);
  g.textAlign = "center";
  g.textBaseline = "middle";
  ZONES.forEach((name, i) => {
    const x = ((i % 3) + 0.5) * S,
      top = i < 3 ? 0 : H,
      y = top + 84,
      r = 72;
    g.fillStyle = "#24272b";
    g.beginPath();
    g.arc(x, y, r + 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f3efe2";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#24272b";
    g.font = `bold 21px ${SIGN_FONT}`;
    for (let k = 0; k < 12; k++) g.fillText("6", x + Math.sin((k * Math.PI) / 6) * r * 0.8, y - Math.cos((k * Math.PI) / 6) * r * 0.8);
    g.lineCap = "round";
    g.strokeStyle = "#24272b";
    for (const [turn, long, wide] of [
      [6 + (i % 3) * 0.1, 0.4, 8],
      [i * 2.3, 0.6, 5],
    ]) {
      g.lineWidth = wide;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.sin((turn * Math.PI) / 6) * r * long, y - Math.cos((turn * Math.PI) / 6) * r * long);
      g.stroke();
    }
    g.fillStyle = "#24272b";
    g.fillRect(x - 74, top + 178, 148, 38);
    g.fillStyle = "#f3efe2";
    g.font = `bold 26px ${SIGN_FONT}`;
    g.fillText(name, x, top + 199);
  });
  return tex(c);
}

/** One star for each name. A name is `who, for what`. */
export function fameWalk(names: string[]): THREE.CanvasTexture {
  const W = 224,
    S = 200;
  const [c, g] = canvas(W, S * names.length);
  g.fillStyle = "#3a4550";
  g.fillRect(0, 0, W, S * names.length);
  g.fillStyle = "#c9a24a";
  for (const x of [6, W - 12]) g.fillRect(x, 0, 6, S * names.length);
  g.textAlign = "center";
  g.textBaseline = "middle";
  names.forEach((name, i) => {
    const x = W / 2,
      y = i * S + 86;
    g.fillStyle = "#d9b13c";
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5,
        r = k % 2 ? 40 : 84;
      g.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r);
    }
    g.fill();
    const [who, why = ""] = name.split(", ");
    g.fillStyle = "#2b2420";
    g.font = `bold 25px ${SIGN_FONT}`;
    g.fillText(who, x, y + 4);
    g.fillStyle = "#efe6cd";
    g.font = `bold 19px ${SIGN_FONT}`;
    g.fillText(why, x, y + 92);
  });
  return tex(c);
}

/** The hotel's own map of the fell. Everybody who asked the way has marked where they were. */
export function lostMap(): THREE.CanvasTexture {
  const W = 640,
    H = 400;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#e2d9b8";
  g.fillRect(0, 0, W, H);
  g.lineWidth = 3;
  for (const [cx, cy, n, ink] of [
    [210, 170, 7, "#b08a58"],
    [470, 250, 5, "#b08a58"],
    [520, 90, 3, "#7f9a6a"],
  ] as const) {
    g.strokeStyle = ink;
    for (let k = 1; k <= n; k++) {
      g.beginPath();
      for (let a = 0; a <= 40; a++) {
        const t = (a / 40) * Math.PI * 2,
          r = k * 19 * (1 + 0.16 * Math.sin(t * 3 + k * 0.4 + cx));
        g.lineTo(cx + Math.cos(t) * r * 1.35, cy + Math.sin(t) * r * 0.85);
      }
      g.stroke();
    }
  }
  g.strokeStyle = "#5f8fa8";
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(0, 330);
  g.bezierCurveTo(160, 260, 300, 420, 420, 340);
  g.bezierCurveTo(500, 290, 560, 380, W, 320);
  g.stroke();
  g.strokeStyle = "#b5382c";
  g.lineWidth = 5;
  g.setLineDash([14, 10]);
  const marks: [string, number, number][] = [
    ["YOU ARE HERE", 120, 110],
    ["OR HERE", 330, 200],
    ["NOT HERE", 505, 80],
    ["HERE LAST YEAR", 420, 300],
    ["BUS (LEFT 15:10)", 110, 345],
  ];
  g.beginPath();
  for (const [, x, y] of marks) g.lineTo(x, y);
  g.stroke();
  g.setLineDash([]);
  g.textBaseline = "middle";
  g.font = `bold 25px ${SIGN_FONT}`;
  for (const [words, x, y] of marks) {
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x - 11, y - 11);
    g.lineTo(x + 11, y + 11);
    g.moveTo(x + 11, y - 11);
    g.lineTo(x - 11, y + 11);
    g.stroke();
    const wide = g.measureText(words).width;
    g.fillStyle = "#f6f1de";
    g.fillRect(x + 16, y - 36, wide + 14, 32);
    g.fillStyle = "#24272b";
    g.fillText(words, x + 23, y - 19);
  }
  return tex(c);
}

/** The village notice board by the till. */
export function noteBoard(): THREE.CanvasTexture {
  const W = 640,
    H = 384;
  const [c, g] = canvas(W, H);
  g.fillStyle = "#b98f5c";
  g.fillRect(0, 0, W, H);
  const papers: [string[], number, number, number, number, number, string][] = [
    [["SKIS", "used once", "€40"], 20, 22, 150, 150, -0.03, "#f3efe2"],
    [["LOST", "1 mitten", "(left)"], 192, 14, 140, 130, 0.04, "#f0dd8a"],
    [["FOUND", "1 mitten", "(also left)"], 350, 24, 150, 132, -0.02, "#c8dbe0"],
    [["CAT", "free", "please"], 518, 16, 104, 150, 0.03, "#f3efe2"],
    [["SNOW", "you collect", "any amount"], 24, 196, 178, 160, 0.02, "#e8b7a4"],
    [["HUMPPA", "every Friday", "until it stops"], 226, 172, 190, 190, -0.04, "#f3efe2"],
    [["NOT FOR SALE", "Kalevi's van", "stop asking"], 436, 196, 186, 156, 0.03, "#f0dd8a"],
  ];
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const [lines, x, y, w, h, tilt, paper] of papers) {
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.rotate(tilt);
    g.fillStyle = paper;
    g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = "#24272b";
    lines.forEach((words, i) => {
      let size = i ? 25 : 34;
      g.font = `bold ${size}px ${SIGN_FONT}`;
      const wide = g.measureText(words).width;
      if (wide > w - 16) g.font = `bold ${(size *= (w - 16) / wide)}px ${SIGN_FONT}`;
      g.fillText(words, 0, -h / 2 + 34 + i * ((h - 40) / 3));
    });
    g.fillStyle = "#b5382c";
    g.beginPath();
    g.arc(0, -h / 2 + 7, 7, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  return tex(c);
}
