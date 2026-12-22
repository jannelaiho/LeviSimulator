import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { GeoBag, type MatClass } from "../interiors/geo";
import { degrees } from "./rules";

const W = 320;
const H = 960;
const PLATE_W = 0.72;
const PLATE_H = 2.16;
const PLATE_Y = 0.62;
const TOP_C = 5;
const BOTTOM_C = -55;
const SCALE_TOP = 170;
const PX_PER_C = 11.6;
const TUBE_X = 88;
const TAG_X = 110;
const TAG_W = 202;
const TAG_H = 124;

const ENAMEL = "#ece3cc";
const GREEN = "#1f3a2e";
const INK = "#211d18";
const SPIRIT = "#a8201a";
const CARD = "#f0bd4a";
const PEG = "#e2c794";
const WOOD = "#75695a";
const SNOW = "#e9eef3";
const FONT = '"Trebuchet MS", Arial, sans-serif';

const yOf = (c: number): number => SCALE_TOP + (TOP_C - Math.max(BOTTOM_C, Math.min(TOP_C, c))) * PX_PER_C;

/** null while nobody has a reading this week, undefined while the server has not answered */
export type Week = { nick: string; c: number } | null | undefined;

function drawScale(g: CanvasRenderingContext2D, villageC: number): void {
  g.textAlign = "right";
  g.textBaseline = "middle";
  g.fillStyle = INK;
  for (let c = TOP_C; c >= BOTTOM_C; c--) {
    const long = c % 10 === 0;
    const len = long ? 22 : c % 5 === 0 ? 15 : 8;
    g.fillRect(TUBE_X - 12 - len, yOf(c) - (long ? 2 : 1), len, long ? 4 : 2);
    if (!long) continue;
    g.font = `bold 28px ${FONT}`;
    g.fillText(String(Math.abs(c)), TUBE_X - 40, yOf(c) + 1);
  }
  g.fillStyle = "#fbf8ef";
  g.fillRect(TUBE_X - 7, yOf(TOP_C) - 14, 14, yOf(BOTTOM_C) - yOf(TOP_C) + 30);
  g.fillStyle = SPIRIT;
  g.fillRect(TUBE_X - 4, yOf(villageC), 8, yOf(BOTTOM_C) + 20 - yOf(villageC));
  g.beginPath();
  g.arc(TUBE_X, yOf(BOTTOM_C) + 30, 17, 0, Math.PI * 2);
  g.fill();
}

function drawTag(g: CanvasRenderingContext2D, nick: string, c: number): void {
  const y = yOf(c);
  g.fillStyle = INK;
  g.fillRect(TUBE_X + 8, y - 2, 34, 4);
  g.save();
  g.translate(TAG_X, y);
  g.rotate(-0.035);
  g.fillStyle = "rgba(33,29,24,.35)";
  g.fillRect(4, -TAG_H + 5, TAG_W, TAG_H);
  g.fillStyle = CARD;
  g.fillRect(0, -TAG_H, TAG_W, TAG_H);
  g.fillStyle = INK;
  g.textAlign = "center";
  g.font = `bold 58px ${FONT}`;
  g.fillText(degrees(c), TAG_W / 2 + 4, -TAG_H + 36, TAG_W - 20);
  g.font = `bold 42px ${FONT}`;
  g.fillText(nick, TAG_W / 2 + 4, -30, TAG_W - 18);
  g.fillStyle = PEG;
  g.fillRect(-10, -TAG_H + 8, 14, 46);
  g.fillStyle = WOOD;
  g.fillRect(-10, -TAG_H + 27, 14, 4);
  g.restore();
}

function draw(g: CanvasRenderingContext2D, villageC: number, week: Week): void {
  g.fillStyle = ENAMEL;
  g.fillRect(0, 0, W, H);
  g.fillStyle = GREEN;
  g.fillRect(0, 0, W, 132);
  g.strokeStyle = GREEN;
  g.lineWidth = 12;
  g.strokeRect(6, 6, W - 12, H - 12);
  // the enamel has come off where the screws went in
  g.fillStyle = "#5d4a3c";
  for (const [x, y, r] of [
    [22, 24, 9],
    [297, 25, 7],
    [24, 934, 8],
    [296, 932, 12],
    [309, 905, 6],
  ]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = ENAMEL;
  g.font = `bold 52px ${FONT}`;
  g.fillText("PAKKANEN", W / 2, 56, W - 56);
  g.font = `bold 32px ${FONT}`;
  g.fillText("coldest this week", W / 2, 102, W - 50);
  drawScale(g, villageC);
  g.textAlign = "left";
  g.fillStyle = INK;
  g.font = `22px ${FONT}`;
  g.fillRect(TUBE_X + 8, yOf(-51.5) - 1, 18, 3);
  g.fillText("−51.5 Pokka 1999", TUBE_X + 32, yOf(-51.5) + 1, W - TUBE_X - 48);
  if (week) drawTag(g, week.nick, week.c);
  else if (week === null) {
    g.font = `26px ${FONT}`;
    g.fillText("No name yet", TAG_X + 8, yOf(-25), TAG_W - 10);
  }
}

let mats: Record<MatClass, THREE.Material> | null = null;
function materials(): Record<MatClass, THREE.Material> {
  if (mats) return mats;
  const solid = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  mats = { solid, glow: solid, glass: solid, additive: solid, shade: solid };
  return mats;
}

export const postSolid = (at: { x: number; z: number; yaw: number }): number[] => [at.x, at.z, 0.5, 0.1, at.yaw];

/** Hangs from its top, a hand and a half long, with its face towards +z. */
export function smallThermometer(): THREE.Group {
  const b = new GeoBag();
  b.box(0, -0.3, 0, 0.075, 0.3, 0.014, "#a07a4c");
  b.box(0, -0.275, 0.009, 0.05, 0.25, 0.006, ENAMEL);
  b.box(0, -0.25, 0.014, 0.009, 0.1, 0.005, SPIRIT);
  b.sphere(0, -0.255, 0.014, 0.011, SPIRIT, 6);
  for (let i = 0; i < 6; i++) b.box(0.016, -0.235 + i * 0.036, 0.0125, 0.013, 0.003, 0.002, INK);
  const g = b.build(materials());
  g.name = "small-thermometer";
  return g;
}

export class ColdPost {
  readonly group = new THREE.Group();
  readonly small = smallThermometer();
  private readonly canvas = document.createElement("canvas");
  private readonly tex: THREE.CanvasTexture;
  private readonly plate: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  private shownC = Number.NaN;
  private shownWeek: Week;

  constructor(x: number, y: number, z: number, yaw: number) {
    this.canvas.width = W;
    this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const b = new GeoBag();
    for (const side of [-1, 1]) b.box(side * 0.43, -0.4, 0, 0.1, 3.35, 0.1, WOOD);
    b.box(0, PLATE_Y - 0.03, -0.01, PLATE_W + 0.08, PLATE_H + 0.06, 0.03, "#4c443a");
    b.boxC(0, 2.98, 0.12, 1.16, 0.035, 0.3, WOOD, "solid", 0, 0.32);
    b.boxC(0, 2.98, -0.14, 1.16, 0.035, 0.3, WOOD, "solid", 0, -0.32);
    b.boxC(0, 3.05, 0.12, 1.12, 0.1, 0.3, SNOW, "solid", 0, 0.32);
    b.boxC(0, 3.05, -0.14, 1.12, 0.1, 0.3, SNOW, "solid", 0, -0.32);
    b.box(0.43, 1.52, 0.07, 0.014, 0.014, 0.06, "#2a2a2a");
    const face = artMaterial("signs", new THREE.MeshLambertMaterial({ map: this.tex, emissiveMap: this.tex, emissive: "#ffffff", emissiveIntensity: 0.3 }));
    this.plate = new THREE.Mesh(new THREE.PlaneGeometry(PLATE_W, PLATE_H), face as THREE.MeshLambertMaterial);
    this.plate.position.set(0, PLATE_Y + PLATE_H / 2, 0.03);
    this.small.position.set(0.43, 1.52, 0.085);
    this.group.add(b.build(materials()), this.plate, this.small);
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.group.name = "cold-post";
  }

  show(villageC: number, week: Week): void {
    const c = Math.round(villageC);
    if (c === this.shownC && week === this.shownWeek) return;
    this.shownC = c;
    this.shownWeek = week;
    const g = this.canvas.getContext("2d");
    if (g) draw(g, c, week);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.plate.material.dispose();
    this.tex.dispose();
  }
}
