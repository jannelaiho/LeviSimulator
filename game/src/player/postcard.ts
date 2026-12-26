import { drawFiltered } from "../canvasFilter";
import { clockString, day, type SimState } from "../sim";
import type { World } from "../types";
import { fmtTemp } from "../weather/events";
import { wx } from "../weather/state";

export interface PhotoFilter {
  name: string;
  css: string;
  tint: string | null;
}

export const FILTERS: PhotoFilter[] = [
  { name: "Kaamos", css: "saturate(1.15) contrast(1.08) brightness(1.08)", tint: "rgba(70,120,255,0.10)" },
  { name: "Revontuli", css: "saturate(1.45) contrast(1.1) brightness(1.1) hue-rotate(-12deg)", tint: "rgba(60,255,170,0.12)" },
  { name: "Sauna", css: "sepia(0.45) saturate(1.3) contrast(1.05) brightness(1.15)", tint: "rgba(255,120,40,0.12)" },
  { name: "1987", css: "grayscale(1) contrast(1.25) brightness(1.15)", tint: null },
  { name: "Raw", css: "none", tint: null },
];

export function placeOf(world: World, s: SimState): string {
  const p = s.player;
  return s.interior
    ? (world.features.venues.find((v) => v.id === s.interior!.id.split(":")[0])?.name ?? "somewhere warm")
    : (world.venueNear(p.x, p.z, 50)?.name ?? world.pisteAt(p.x, p.z)?.name ?? "Levi fell, Lapland");
}

export function drawPostcard(gl: HTMLCanvasElement, F: PhotoFilter, s: SimState, nick: string, where: string): HTMLCanvasElement {
  const W = 1280;
  const pad = 36;
  const pw = W - pad * 2;
  const ph = Math.round((pw * gl.height) / gl.width);
  const band = 150;
  const H = pad + ph + band;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const paper = g.createLinearGradient(0, 0, W, H);
  paper.addColorStop(0, "#fbf3e1");
  paper.addColorStop(1, "#efe0c0");
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);
  drawFiltered(g, F.css, gl, [0, 0, gl.width, gl.height], [pad, pad, pw, ph]);
  if (F.tint) {
    g.fillStyle = F.tint;
    g.fillRect(pad, pad, pw, ph);
  }
  const vg = g.createRadialGradient(W / 2, pad + ph / 2, ph * 0.35, W / 2, pad + ph / 2, ph * 0.85);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.45)");
  g.fillStyle = vg;
  g.fillRect(pad, pad, pw, ph);
  g.strokeStyle = "#fff";
  g.lineWidth = 6;
  g.strokeRect(pad, pad, pw, ph);
  const y0 = pad + ph;
  g.textBaseline = "alphabetic";
  g.fillStyle = "#7a2a1a";
  g.font = "italic 600 30px Georgia, 'Times New Roman', serif";
  g.fillText("Greetings from", pad + 4, y0 + 46);
  g.font = "900 86px Impact, 'Arial Black', system-ui, sans-serif";
  const tx = pad + 2;
  const ty = y0 + 132;
  const grad = g.createLinearGradient(0, ty - 72, 0, ty);
  grad.addColorStop(0, "#1e5fbf");
  grad.addColorStop(0.5, "#46b6ff");
  grad.addColorStop(1, "#ff7a3d");
  g.lineJoin = "round";
  g.lineWidth = 9;
  g.strokeStyle = "#1b1206";
  g.strokeText("LEVI", tx, ty);
  g.fillStyle = grad;
  g.fillText("LEVI", tx, ty);
  const col = pad + 340;
  g.font = "600 20px system-ui, sans-serif";
  g.fillStyle = "#3d2f1c";
  g.fillText(`${nick || "A tourist"} was here. Wish you were too. (No you don't.)`, col, y0 + 50);
  g.font = "500 17px system-ui, sans-serif";
  g.fillStyle = "#5b4a33";
  g.fillText(`📍 ${where} · Day ${day(s)} · ${clockString(s)} · ${fmtTemp(wx.hereC)}`, col, y0 + 84);
  g.fillText(`Filter: ${F.name} · shot on a Nokkia with Frostagram`, col, y0 + 112);
  g.save();
  g.translate(W - pad - 82, y0 + 78);
  g.rotate(0.08);
  g.fillStyle = "#fff";
  g.fillRect(-62, -52, 124, 104);
  g.setLineDash([6, 5]);
  g.strokeStyle = "#b33";
  g.lineWidth = 3;
  g.strokeRect(-56, -46, 112, 92);
  g.setLineDash([]);
  g.font = "48px system-ui";
  g.textAlign = "center";
  g.fillText("🦌", 0, 14);
  g.font = "800 12px system-ui";
  g.fillStyle = "#b33";
  g.fillText("SUOMI · 0,95 €", 0, 38);
  g.fillText("FROSTAGRAM", 0, -30);
  g.restore();
  g.save();
  g.translate(pad + pw - 120, pad + 70);
  g.rotate(-0.18);
  g.fillStyle = "#ffd36b";
  g.beginPath();
  g.arc(0, 0, 56, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#1b1206";
  g.font = "900 17px system-ui";
  g.textAlign = "center";
  g.fillText("I SURVIVED", 0, -6);
  g.fillText("KAAMOS", 0, 16);
  g.restore();
  return c;
}
