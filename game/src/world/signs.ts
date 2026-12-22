// Procedural texture atlas for prop signs: trail map, piste signs, street names, flags, banners.
import * as THREE from "three";
import { JAPAN } from "../render/japan/mode";
import { rng } from "./util";

const REUSE_Y0 = 608,
  REUSE_Y1 = 940;
const W = 2048,
  H0 = 1024;

export const STREET_NAMES = [
  "Levintie",
  "Tähtitie",
  "Hissitie",
  "Sirkantie",
  "Rakkavaarantie",
  "Eturinteentie",
  "Kätkänrannantie",
  "Myllyjoentie",
  "Hiihtäjäntie",
  "Ounasvaarantie",
];
export const DIRECTIONS = ["↑ Eturinne · Front Slope", "← Keskusta · Centre", "→ Gondoli", "↑ Hullu Porsas", "← Hiihtobussi · Ski bus", "→ Levi Summit 6 km"];

export const KIOSK_SIGNS: [string, string, string, string][] = [
  ["NAKKI-NIILO", "Makkarat · SULJETTU / closed", "#c8371f", "#fff4d0"],
  ["LÄTTYLÄ PÖPERÖ", "Lättyjä · avataan klo 18", "#f2c200", "#3a1e0e"],
  ["KAAKAO-KAIJA", "Kuumaa · back at 6 pm", "#24456e", "#ffffff"],
  ["PORO-PEKAN KOJU", "Käristys · kiinni / closed", "#4a2a1a", "#ffd34a"],
];

const JAPAN_KIOSK_SIGNS: typeof KIOSK_SIGNS = [
  ["焼きいも", "本日休業", "#8f2f22", "#f2efe4"],
  ["たい焼き", "午後六時開店", "#e0b25a", "#33241b"],
  ["甘酒", "午後六時開店", "#2b3f63", "#f2efe4"],
  ["おでん", "本日休業", "#33241b", "#f2efe4"],
];

export type Rect = [number, number, number, number];

export interface SignAtlas {
  texture: THREE.CanvasTexture;
  rect: Record<string, Rect>;
}

export interface SignLabels {
  streets: string[];
  dirs: { text: string; brown: boolean }[];
  pistes: { ref: string; color: string }[];
  lifts: string[];
}
export const labelKey = {
  street: (name: string) => "st:" + name,
  dir: (text: string) => "dir:" + text,
  piste: (ref: string, color: string) => "pr:" + ref + ":" + color,
  lift: (text: string) => "lift:" + text,
  banner: "wc_g2",
  taxi: "taxi",
};

const font = (px: number, bold = true) => `${bold ? "bold " : ""}${px}px 'Trebuchet MS', 'Segoe UI', Arial, sans-serif`;

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = "center", maxW?: number): void {
  g.font = font(px);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(s, x, y, maxW);
}

function board(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bg: string, s: string, px: number): void {
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  g.strokeStyle = "#fff";
  g.lineWidth = 4;
  g.strokeRect(x + 6, y + 6, w - 12, h - 12);
  text(g, s, x + w / 2, y + h / 2 + 2, px, "#fff", "center", w - 30);
}

type SignDraw = (g: CanvasRenderingContext2D, x: number, y: number) => void;
type SignItem = { key: string; w: number; h: number; draw: SignDraw };
type Reg = (name: string, x: number, y: number, w: number, h: number) => void;

function collectItems(labels: SignLabels): SignItem[] {
  const items: SignItem[] = [];
  const seen = new Set<string>();
  const add = (key: string, w: number, h: number, draw: SignDraw) => {
    if (!seen.has(key)) {
      seen.add(key);
      items.push({ key, w, h, draw });
    }
  };
  // 256 x 54 boards (a 1.5-1.7 m sign: ~160 px per metre), 96 px piste discs: keeps the atlas to ~2048 x 1600
  for (const n of labels.streets) add(labelKey.street(n), 256, 54, (g, x, y) => board(g, x, y, 256, 54, "#1a4ea8", n, 28));
  for (const d of labels.dirs) add(labelKey.dir(d.text), 256, 54, (g, x, y) => board(g, x, y, 256, 54, d.brown ? "#6b3a1e" : "#1a4ea8", d.text, 24));
  for (const l of labels.lifts) add(labelKey.lift(l), 256, 54, (g, x, y) => board(g, x, y, 256, 54, "#13233f", l, 26));
  for (const pr of labels.pistes)
    add(labelKey.piste(pr.ref, pr.color), 96, 96, (g, x, y) => {
      g.fillStyle = "#f4f4f4";
      g.fillRect(x, y, 96, 96);
      g.fillStyle = pr.color;
      g.beginPath();
      g.arc(x + 48, y + 48, 43, 0, Math.PI * 2);
      g.fill();
      text(g, pr.ref, x + 48, y + 50, pr.ref.length > 3 ? 26 : 36, "#fff", "center", 80);
    });
  add(labelKey.banner, 1024, 160, (g, x, y) => {
    g.fillStyle = "#0b0b0d";
    g.fillRect(x, y, 1024, 160);
    g.strokeStyle = "#e8c547";
    g.lineWidth = 6;
    g.strokeRect(x + 8, y + 8, 1008, 144);
    text(g, "LEVI BLACK · G.2 · LÄHTÖ / START", x + 512, y + 62, 62, "#ffffff", "center", 960);
    text(g, "Maailmancup-pujottelurinne · World Cup slalom slope · max 52 % · no pressure", x + 512, y + 122, 30, "#e8c547", "center", 960);
  });
  add(labelKey.taxi, 96, 96, (g, x, y) => {
    g.fillStyle = "#1a4ea8";
    g.fillRect(x, y, 96, 96);
    g.strokeStyle = "#fff";
    g.lineWidth = 4;
    g.strokeRect(x + 6, y + 6, 84, 84);
    text(g, "TAXI", x + 48, y + 51, 28, "#fff");
  });
  return items;
}

function packItems(items: SignItem[]): { packed: { it: SignItem; x: number; y: number }[]; H: number } {
  const packed: { it: SignItem; x: number; y: number }[] = [];
  let x = 0,
    y = REUSE_Y0,
    rowH = 0;
  for (const it of items) {
    if (x + it.w > W) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    if (y < H0 && y + it.h > REUSE_Y1) {
      x = 0;
      y = H0;
      rowH = 0;
    }
    packed.push({ it, x, y });
    x += it.w;
    rowH = Math.max(rowH, it.h);
  }
  const H = Math.ceil((y + rowH) / 64) * 64;
  return { packed, H };
}

function paintMap(g: CanvasRenderingContext2D, reg: Reg): void {
  const x0 = 0,
    y0 = 0,
    w = 640,
    h = 448;
  const sky = g.createLinearGradient(0, y0, 0, y0 + h);
  sky.addColorStop(0, "#9cc3ea");
  sky.addColorStop(1, "#eef4fb");
  g.fillStyle = sky;
  g.fillRect(x0, y0, w, h);
  g.fillStyle = "#f7fbff";
  g.beginPath();
  g.moveTo(x0, y0 + h);
  g.bezierCurveTo(x0 + 140, y0 + 230, x0 + 250, y0 + 95, x0 + 330, y0 + 90);
  g.bezierCurveTo(x0 + 420, y0 + 95, x0 + 520, y0 + 220, x0 + w, y0 + 300);
  g.lineTo(x0 + w, y0 + h);
  g.fill();
  const r = rng(5);
  for (let i = 0; i < 900; i++) {
    const fx = r() * w,
      fy = 160 + r() * 280;
    if (fy < 330 - Math.abs(fx - 330) * 0.25 && r() < 0.6) continue;
    g.fillStyle = `rgba(40,80,60,${0.35 + r() * 0.4})`;
    g.beginPath();
    g.moveTo(x0 + fx, y0 + fy - 6);
    g.lineTo(x0 + fx - 3, y0 + fy + 3);
    g.lineTo(x0 + fx + 3, y0 + fy + 3);
    g.fill();
  }
  const cols = ["#2e9e44", "#1f5fd1", "#1f5fd1", "#d12a2a", "#1f5fd1", "#111", "#d12a2a", "#2e9e44", "#1f5fd1"];
  g.lineCap = "round";
  cols.forEach((col, i) => {
    g.strokeStyle = col;
    g.lineWidth = 6;
    g.beginPath();
    const sx = x0 + 300 + (i - 4) * 9,
      sy = y0 + 100;
    g.moveTo(sx, sy);
    const ex = x0 + 40 + i * 70,
      ey = y0 + h - 30;
    g.bezierCurveTo(sx + (i - 4) * 30, sy + 120, ex + (r() - 0.5) * 80, ey - 140, ex, ey);
    g.stroke();
  });
  g.strokeStyle = "#222";
  g.lineWidth = 2.5;
  g.setLineDash([10, 5]);
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(x0 + 90 + i * 110, y0 + h - 35);
    g.lineTo(x0 + 260 + i * 25, y0 + 110 + Math.abs(i - 2) * 25);
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = "rgba(10,40,90,0.9)";
  g.fillRect(x0, y0, w, 64);
  text(g, "LEVI  ·  RINNEKARTTA / SLOPE MAP", x0 + w / 2, y0 + 33, 30, "#fff");
  g.fillStyle = "#fff";
  g.fillRect(x0 + 470, y0 + 370, 160, 70);
  [
    ["#2e9e44", "helppo"],
    ["#1f5fd1", "keskivaikea"],
    ["#d12a2a", "vaikea"],
    ["#111", "erittäin vaikea"],
  ].forEach(([col, s], i) => {
    g.fillStyle = col;
    g.fillRect(x0 + 478, y0 + 376 + i * 16, 22, 10);
    g.font = font(12, false);
    g.fillStyle = "#222";
    g.textAlign = "left";
    g.fillText(s, x0 + 506, y0 + 382 + i * 16);
  });
  g.strokeStyle = "#1b2b44";
  g.lineWidth = 8;
  g.strokeRect(x0 + 4, y0 + 4, w - 8, h - 8);
  reg("map", x0, y0, w, h);
}

function paintBanners(g: CanvasRenderingContext2D, reg: Reg): void {
  const banner = (name: string, x: number, y: number, bg: string, fg: string, s: string, sub?: string) => {
    g.fillStyle = bg;
    g.fillRect(x, y, 640, 160);
    g.strokeStyle = fg;
    g.lineWidth = 6;
    g.strokeRect(x + 8, y + 8, 624, 144);
    text(g, s, x + 320, y + (sub ? 64 : 82), sub ? 64 : 80, fg, "center", 600);
    if (sub) text(g, sub, x + 320, y + 122, 34, fg, "center", 600);
    reg(name, x, y, 640, 160);
  };
  if (JAPAN) {
    banner("slow", 640, 0, "#f2efe4", "#8f2f22", "徐行", "ゲレンデ合流 · SLOW");
    banner("skischool", 640, 160, "#2b3f63", "#f2efe4", "スキー学校", "レヴィ · SKI SCHOOL");
    banner("tickets", 1280, 0, "#33241b", "#f2efe4", "リフト券売場", "LIFT TICKETS");
    banner("icebar", 1280, 160, "#33241b", "#f2efe4", "かまくら", "甘酒あります");
    banner("sculpture", 640, 320, "#f2efe4", "#17161a", "雪うさぎ", "なめないでください");
    banner("welcome", 1280, 320, "#8f2f22", "#f2efe4", "ようこそ レヴィへ", "雪国 · LEVI");
    return;
  }
  banner("slow", 640, 0, "#ff7a00", "#111", "HIDASTA · SLOW", "Hidastusalue / Slow zone");
  banner("skischool", 640, 160, "#1f5fd1", "#fff", "HIIHTOKOULU", "SKI SCHOOL · Levi");
  banner("tickets", 1280, 0, "#13233f", "#ffd34a", "LIPUT · TICKETS", "Hissiliput / Lift passes");
  banner("icebar", 1280, 160, "#071a33", "#7fe6ff", "ICE BAR", "Jääbaari · −5 °C inside!");
  banner("sculpture", 640, 320, "#e8eef6", "#13233f", "LUMIVEISTOS", "Snow sculpture · Do not lick");
  banner("welcome", 1280, 320, "#8b1a1a", "#fff", "HYVÄÄ JOULUA!", "Merry Christmas from Levi");
}

function paintFlags(g: CanvasRenderingContext2D, reg: Reg): void {
  let x = 0;
  const y = 448;
  g.fillStyle = "#ffffff";
  g.fillRect(x, y, 192, 128);
  g.fillStyle = "#003580";
  g.fillRect(x + 52, y, 30, 128);
  g.fillRect(x, y + 49, 192, 30);
  reg("flag_fi", x, y, 192, 128);
  x += 192;
  g.fillStyle = "#0c2f6b";
  g.fillRect(x, y, 192, 128);
  text(g, "LEVI", x + 96, y + 64, 62, "#ffffff");
  g.fillStyle = "#e02a2a";
  g.fillRect(x, y + 110, 192, 18);
  reg("flag_levi", x, y, 192, 128);
  x += 192;
  g.fillStyle = "#d8262f";
  g.fillRect(x, y, 192, 128);
  text(g, "LAPLAND", x + 96, y + 52, 34, "#fff");
  text(g, "kaamos · polar night", x + 96, y + 90, 20, "#ffe9a0");
  reg("flag_lapland", x, y, 192, 128);
  x += 192;
  g.fillStyle = "#ffd200";
  g.fillRect(x, y, 192, 128);
  text(g, "WORLD CUP", x + 96, y + 64, 30, "#111");
  reg("flag_cup", x, y, 192, 128);
}

function paintPisteIcons(g: CanvasRenderingContext2D, reg: Reg): void {
  const cols: [string, string][] = [
    ["green", "#2e9e44"],
    ["blue", "#1f5fd1"],
    ["red", "#d12a2a"],
    ["black", "#111111"],
  ];
  cols.forEach(([n, col], i) => {
    const x = 768 + i * 128,
      y = 480;
    g.fillStyle = "#f4f4f4";
    g.fillRect(x, y, 128, 128);
    g.fillStyle = col;
    g.beginPath();
    g.arc(x + 64, y + 64, 54, 0, Math.PI * 2);
    g.fill();
    text(g, String(3 + i * 5), x + 64, y + 66, 56, "#fff");
    reg("piste_" + n, x, y, 128, 128);
  });
  let x = 1280;
  const y = 480;
  g.fillStyle = "#ffd200";
  g.fillRect(x, y, 128, 128);
  g.fillStyle = "#1a4ea8";
  g.fillRect(x + 8, y + 8, 112, 112);
  g.fillStyle = "#fff";
  g.fillRect(x + 28, y + 34, 72, 48);
  g.fillStyle = "#1a4ea8";
  g.fillRect(x + 34, y + 40, 26, 18);
  g.fillRect(x + 66, y + 40, 26, 18);
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(x + 42, y + 88, 8, 0, Math.PI * 2);
  g.arc(x + 86, y + 88, 8, 0, Math.PI * 2);
  g.fill();
  reg("bus", x, y, 128, 128);
  x += 128;
  g.fillStyle = "#1a4ea8";
  g.fillRect(x, y, 128, 128);
  g.strokeStyle = "#fff";
  g.lineWidth = 5;
  g.strokeRect(x + 8, y + 8, 112, 112);
  text(g, "P", x + 64, y + 68, 96, "#fff");
  reg("parking", x, y, 128, 128);
  x += 128;
  g.fillStyle = "#1a4ea8";
  g.fillRect(x, y, 128, 128);
  text(g, "i", x + 64, y + 68, 96, "#fff");
  reg("info", x, y, 128, 128);
  x += 128;
  g.fillStyle = "#1a4ea8";
  g.beginPath();
  g.arc(x + 64, y + 64, 60, 0, Math.PI * 2);
  g.fill();
  text(g, "🚶", x + 64, y + 66, 64, "#fff");
  reg("walk", x, y, 128, 128);
}

function paintFallbackSigns(g: CanvasRenderingContext2D, reg: Reg): void {
  STREET_NAMES.forEach((s, i) => {
    const x = (i % 5) * 384,
      y = 608 + Math.floor(i / 5) * 80;
    g.fillStyle = "#1a4ea8";
    g.fillRect(x, y, 384, 80);
    g.strokeStyle = "#fff";
    g.lineWidth = 4;
    g.strokeRect(x + 6, y + 6, 372, 68);
    text(g, s, x + 192, y + 42, 42, "#fff", "center", 350);
    reg("street" + i, x, y, 384, 80);
  });
  DIRECTIONS.forEach((s, i) => {
    const x = (i % 5) * 384,
      y = 776 + Math.floor(i / 5) * 80;
    g.fillStyle = i % 2 ? "#6b3a1e" : "#1a4ea8";
    g.fillRect(x, y, 384, 80);
    g.strokeStyle = "#fff";
    g.lineWidth = 4;
    g.strokeRect(x + 6, y + 6, 372, 68);
    text(g, s, x + 192, y + 42, 32, "#fff", "center", 360);
    reg("dir" + i, x, y, 384, 80);
  });
}

function paintKiosks(g: CanvasRenderingContext2D, reg: Reg): void {
  (JAPAN ? JAPAN_KIOSK_SIGNS : KIOSK_SIGNS).forEach(([s, sub, bg, fg], i) => {
    const x = i * 384,
      y = 940;
    g.fillStyle = bg;
    g.fillRect(x, y, 384, 80);
    g.strokeStyle = fg;
    g.lineWidth = 4;
    g.strokeRect(x + 6, y + 6, 372, 68);
    text(g, s, x + 192, y + 32, 34, fg, "center", 360);
    text(g, sub, x + 192, y + 62, 20, fg, "center", 360);
    reg("kiosk" + i, x, y, 384, 80);
  });
}

export function buildSignAtlas(labels?: SignLabels): SignAtlas {
  let items: SignItem[] = [];
  let packed: { it: SignItem; x: number; y: number }[] = [];
  let H = H0;
  if (labels) {
    items = collectItems(labels);
    ({ packed, H } = packItems(items));
  }
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const rect: Record<string, Rect> = {};
  const reg: Reg = (name, x, y, w, h) => {
    rect[name] = [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];
  };
  g.fillStyle = "#808080";
  g.fillRect(0, 0, W, H);

  paintMap(g, reg);
  paintBanners(g, reg);
  paintFlags(g, reg);
  paintPisteIcons(g, reg);
  if (!(!!labels && labels.streets.length > 0)) paintFallbackSigns(g, reg);
  paintKiosks(g, reg);

  for (const { it, x, y } of packed) {
    it.draw(g, x, y);
    reg(it.key, x, y, it.w, it.h);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { texture: t, rect };
}
