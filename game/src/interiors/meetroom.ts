/**
 * Kokoustila Poro: the conference room in the conference wing of your hotel (the default spawn
 * building), with its own street door a few steps along the facade from the hotel entrance. Built for a real team's
 * daily stand-up over proximity voice: a long table with 12 chairs (the normal sit system), a wall screen running a
 * synced meeting board, a whiteboard, a flip chart whose burndown only goes up, a coffee corner with pulla, a
 * window with the fell, and the obligatory tangled conference speakerphone. No NPCs.
 *
 * Meeting board sync: rides on the existing quest relay ("q" / "Q", questId "standup"; no worker change).
 * E at the screen starts a meeting: open [startedBy, run, 0]; E again (anyone) ends it: done [startedBy, run, msTotal].
 * Clients run the clock from the arrival time; who is in the room is read live from the remote players. Someone
 * walking in asks with "join"; anyone with a running meeting answers prog [startedBy, run, msElapsed] after a random
 * short delay (cancelled if someone else answered first). Messages are only acted on inside the room.
 *
 * Local frame as every interior (layout.ts): street door in the south wall (+z), walking in faces north (-z).
 */
import * as THREE from "three";
import { L, FACE, exitDoor } from "./layoutKit";
import type { InteriorLayout, LayoutInput, Point, Prop } from "./layout";
import type { Rand } from "./layout";
import { plane, type Ctx } from "./buildKit";
import type { World } from "../types";
import type { SimState, ToastKind } from "../sim/types";
import type { RemoteLike } from "./index";
import { voiceApi } from "../voice/flag";
import type { ChoiceWheel } from "../ui/choiceWheel";

const PI = Math.PI,
  H_PI = PI / 2;

export const MEET_ID = "meetroom";
export const MEET_NAME = "Kokoustila Poro (meeting room)";

/**
 * Every meeting room: the same room built behind a street door next to a hotel's. Ids are stable (saves and other
 * players name them) and must start with "meetroom" (voice/proto.ts isMeetRoom): append, never renumber.
 * Each room is its own meeting: the clock, the wall screen and the open mic are shared only with players inside it.
 */
export interface MeetSite {
  id: string;
  name: string;
  /** the hotel whose facade the door is on */
  hotel: RegExp;
  /** upper-case name on the signs */
  title: string;
}
export const MEET_SITES: readonly MeetSite[] = [
  { id: MEET_ID, name: MEET_NAME, hotel: /your hotel/i, title: "KOKOUSTILA PORO" },
  { id: "meetroom-panodraama", name: "Kokoustila Panodraama (meeting room)", hotel: /panodraama/i, title: "KOKOUSTILA PANODRAAMA" },
  { id: "meetroom-k6", name: "Kokoustila K6 (meeting room)", hotel: /^K6 Levi/i, title: "KOKOUSTILA K6" },
  { id: "meetroom-sirkkatahti", name: "Kokoustila Sirkkatähti (meeting room)", hotel: /Sirkkat/i, title: "KOKOUSTILA SIRKKATÄHTI" },
];
export const meetSite = (id: string | null | undefined): MeetSite | undefined => MEET_SITES.find((q) => q.id === id);
export const STANDUP_QID = "standup";

const W = 9,
  D = 10,
  HGT = 3.8;
const TX = 0.3,
  TZ = -0.4,
  TW = 1.3,
  TL = 5.2;
const SCREEN = { x: TX, z: -D / 2 + 0.07, y: 2.25, w: 4.27, h: 2.4 };

export function meetDoor(
  world: World,
  site: MeetSite = MEET_SITES[0],
): { door: [number, number]; yaw: number; wall: [number, number]; along: [number, number] } | null {
  const f = world.features;
  const sp = f.spawns.find((s) => s.id === "village") ?? f.spawns[0];
  let v = f.venues.find((q) => q.kind === "hotel" && site.hotel.test(q.name));
  if (!v && sp && site.id === MEET_ID) {
    let bd = 80;
    for (const q of f.venues) {
      const d = Math.hypot(q.door[0] - sp.x, q.door[1] - sp.z);
      if (q.kind === "hotel" && d < bd) (bd = d), (v = q);
    }
  }
  const b = v ? f.buildings.find((q) => q.venueId === v!.id) : undefined;
  if (!v || !b || b.points.length < 3) return null;
  const pts = b.points;
  let cx = 0,
    cz = 0;
  for (const p of pts) (cx += p[0]), (cz += p[1]);
  cx /= pts.length;
  cz /= pts.length;
  let bi = 0,
    bd = Infinity,
    bt = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i],
      q = pts[(i + 1) % pts.length];
    const ex = q[0] - a[0],
      ez = q[1] - a[1];
    const len2 = ex * ex + ez * ez;
    if (len2 < 1) continue;
    const t = Math.max(0, Math.min(1, ((v.door[0] - a[0]) * ex + (v.door[1] - a[1]) * ez) / len2));
    const d = Math.hypot(a[0] + ex * t - v.door[0], a[1] + ez * t - v.door[1]);
    if (d < bd) (bd = d), (bi = i), (bt = t);
  }
  const a = pts[bi],
    q = pts[(bi + 1) % pts.length];
  const len = Math.hypot(q[0] - a[0], q[1] - a[1]);
  const ux = (q[0] - a[0]) / len,
    uz = (q[1] - a[1]) / len;
  const s0 = bt * len;
  let s = s0 + 9 <= len - 1.5 ? s0 + 9 : s0 - 9 >= 1.5 ? s0 - 9 : len - s0 > s0 ? Math.min(len - 1.5, s0 + 6) : Math.max(1.5, s0 - 6);
  if (Math.abs(s - s0) < 4) s = len / 2;
  const wx = a[0] + ux * s,
    wz = a[1] + uz * s;
  let nx = -uz,
    nz = ux;
  if (nx * (wx - cx) + nz * (wz - cz) < 0) (nx = -nx), (nz = -nz);
  const p = new THREE.Vector3();
  let dx = wx + nx * 1.2,
    dz = wz + nz * 1.2;
  for (let k = 1.2; k < 5; k += 0.4) {
    dx = wx + nx * k;
    dz = wz + nz * k;
    p.set(dx, world.heightAt(dx, dz) + 0.1, dz);
    if (!world.collide(p, 0.5)) break;
  }
  return { door: [dx, dz], yaw: Math.atan2(-nx, -nz), wall: [wx, wz], along: [ux, uz] };
}

export function meetMarker(world: World, m: NonNullable<ReturnType<typeof meetDoor>>, site: MeetSite = MEET_SITES[0]): THREE.Group {
  const g = new THREE.Group();
  g.name = "meetroom-marker";
  const [wx, wz] = m.wall;
  const y = world.heightAt(wx, wz);
  g.position.set(wx, y, wz);
  g.rotation.y = m.yaw + PI;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.12), new THREE.MeshLambertMaterial({ color: "#3e444c" }));
  leaf.position.set(0, 1.07, 0.08);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.2), new THREE.MeshBasicMaterial({ color: "#ffd9a0" }));
  glass.position.set(0.3, 1.25, 0.145);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.5),
    new THREE.MeshBasicMaterial({
      map: textTex(512, 136, (c) => {
        c.fillStyle = "#1d2a3a";
        c.fillRect(0, 0, 512, 136);
        c.fillStyle = "#ffe7a8";
        c.textAlign = "center";
        c.font = "bold 52px 'Trebuchet MS', sans-serif";
        c.fillText(site.title, 256, 62, 480);
        c.font = "26px 'Trebuchet MS', sans-serif";
        c.fillStyle = "#cfe3ff";
        c.fillText("meeting room · daily stand-ups · pulla", 256, 108);
      }),
    }),
  );
  plate.position.set(0, 2.55, 0.15);
  const hint = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.36),
    new THREE.MeshBasicMaterial({
      map: textTex(160, 116, (c) => {
        c.fillStyle = "#f4f1e8";
        c.fillRect(0, 0, 160, 116);
        c.fillStyle = "#c0302a";
        c.textAlign = "center";
        c.font = "bold 24px 'Trebuchet MS', sans-serif";
        c.fillText("VARATTU", 80, 36);
        c.fillStyle = "#333";
        c.font = "15px 'Trebuchet MS', sans-serif";
        c.fillText("recurring daily", 80, 66);
        c.fillText("until heat death", 80, 88);
        c.fillText("of the universe", 80, 108);
      }),
    }),
  );
  hint.position.set(-0.95, 1.45, 0.14);
  g.add(leaf, glass, plate, hint);
  return g;
}

function textTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function meetLayout(inp: LayoutInput, r: Rand, seed: number): InteriorLayout {
  const l = new L(r);
  const site = meetSite(inp.id) ?? MEET_SITES[0];
  l.room("Kokoustila", -W / 2, -D / 2, W / 2, D / 2, HGT, "#6f747a", "#e6e3db", "#f1f0ea");
  const doorX = -2.8;
  exitDoor(l, doorX, D, 1.3, "#555c64");
  l.prop("mtTable", TX, TZ, { w: TW, d: TL });
  l.solid(TX, TZ, TW, TL);
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const x = TX + side * (TW / 2 + 0.42),
        z = TZ - 2.0 + i * 1.0;
      const yaw = Math.atan2(side, 0);
      l.prop("chair", x, z, { yaw, c: "#2f3a4a" });
      l.seat(x, z, yaw, 0.47, "chair");
    }
  l.prop("chair", TX, TZ + TL / 2 + 0.5, { yaw: 0, c: "#2f3a4a" });
  l.seat(TX, TZ + TL / 2 + 0.5, 0, 0.47, "chair");
  l.prop("chair", TX, TZ - TL / 2 - 0.5, { yaw: PI, c: "#5a2a2a" });
  l.seat(TX, TZ - TL / 2 - 0.5, PI, 0.47, "chair");
  l.prop("mtScreen", SCREEN.x, SCREEN.z, { yaw: FACE.south, y: SCREEN.y, w: SCREEN.w, h: SCREEN.h });
  l.point("screen", SCREEN.x, -D / 2 + 0.6, 7.5, "Stand-up screen");
  l.prop("sign", SCREEN.x, -D / 2 + 0.07, { y: 3.62, w: 3.2, h: 0.2, s: `${site.title} · max 12 hlö`, c: "#1d2a3a", c2: "#e6e3db", yaw: FACE.south });
  l.point("speakerphone", TX, TZ + 1.9, 1.6, "Poke the conference phone");
  l.prop("mtWhiteboard", -W / 2 + 0.05, -1.4, { yaw: FACE.west });
  l.point("whiteboard", -W / 2 + 0.8, -1.4, 1.2, "Read the whiteboard");
  l.prop("mtFlip", -W / 2 + 0.9, -D / 2 + 0.9, { yaw: -PI * 0.75 });
  l.solid(-W / 2 + 0.9, -D / 2 + 0.9, 0.7, 0.7);
  l.point("flipchart", -W / 2 + 1.5, -D / 2 + 1.5, 1.0, "Study the burndown chart");
  l.prop("mtCoffee", W / 2 - 0.32, 2.7, { yaw: FACE.east });
  l.solid(W / 2 - 0.32, 2.7, 0.6, 1.8);
  l.point("pulla", W / 2 - 1.1, 2.7, 1.1, "Coffee and pulla");
  l.prop("window", W / 2 - 0.05, -1.4, { yaw: FACE.east, w: 2.4, h: 1.35, y: 0.95, s: "view" });
  l.prop("plant", -W / 2 + 0.45, D / 2 - 0.45);
  l.solid(-W / 2 + 0.45, D / 2 - 0.45, 0.5, 0.5);
  l.prop("plant", W / 2 - 0.45, -D / 2 + 0.45);
  l.solid(W / 2 - 0.45, -D / 2 + 0.45, 0.5, 0.5);
  l.prop("mtCeiling", TX, TZ);
  l.light(TX, HGT - 0.3, TZ - 1.4, "#f4f8ff", 3.2, 11);
  l.light(TX, HGT - 0.3, TZ + 1.6, "#f4f8ff", 3.2, 11);
  l.light(W / 2 - 1.0, 2.0, 2.7, "#ffd9a0", 1.5, 5);
  return l.build(
    "hotel",
    inp.id,
    inp.name,
    `${site.title[0]}${site.title.slice(1).toLowerCase()}. Booked "daily, recurring, forever". E at the screen starts the meeting clock.`,
    seed,
    {
      hemi: { sky: "#f4f6ff", ground: "#4a4e56", i: 1.0 },
      background: "#0c1018",
      spawn: { x: doorX, z: D / 2 - 1.1, yaw: 0 },
      music: "none",
    },
  );
}

type PropFn = (c: Ctx, p: Prop) => void;

let screenCv: HTMLCanvasElement | null = null;
let screenDirty = true;
let screenTick: (() => void) | null = null;
function screenCanvas(): HTMLCanvasElement {
  if (!screenCv) {
    screenCv = document.createElement("canvas");
    screenCv.width = 1280;
    screenCv.height = 720;
  }
  return screenCv;
}

export const MEET_PROPS: Record<string, PropFn> = {
  mtTable(c, p) {
    const b = c.b;
    const w = p.w ?? 1.3,
      d = p.d ?? 5;
    b.box(p.x, 0.72, p.z, w, 0.05, d, "#d8d2c4");
    b.box(p.x, 0.715, p.z, w + 0.02, 0.012, d + 0.02, "#7a7f86");
    for (const s of [-1, 1]) b.box(p.x, 0, p.z + s * (d / 2 - 0.5), w - 0.3, 0.72, 0.08, "#5a5f66");
    b.box(p.x, 0.05, p.z, 0.08, 0.06, d - 1, "#5a5f66");
    const sx = p.x,
      sz = p.z + 1.9;
    b.cyl(sx, 0.745, sz, 0.17, 0.035, "#2a2d31", 3);
    b.cyl(sx, 0.78, sz, 0.05, 0.012, "#45494f", 8);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2 + 0.5;
      b.sphere(sx + Math.cos(a) * 0.09, 0.783, sz + Math.sin(a) * 0.09, 0.012, i === 0 ? "#40ff70" : "#ff4a3a", 4, "glow");
    }
    let cx = sx + 0.12,
      cz = sz;
    for (let i = 0; i < 26; i++) {
      const a = i * 1.9 + Math.sin(i * 0.7) * 2;
      const nx = cx + Math.cos(a) * 0.08 + 0.025,
        nz = cz + Math.sin(a) * 0.08;
      const mx = (cx + nx) / 2,
        mz = (cz + nz) / 2;
      b.boxC(mx, 0.752, mz, Math.hypot(nx - cx, nz - cz) + 0.01, 0.012, 0.012, "#1a1a1a", "solid", 0, -Math.atan2(nz - cz, nx - cx), 0);
      cx = nx;
      cz = nz;
    }
    b.box(p.x + w / 2 - 0.02, 0.1, cz, 0.012, 0.64, 0.012, "#1a1a1a");
    b.push(p.x - 0.35, 0.745, p.z - 1.2, H_PI);
    b.box(0, 0, 0, 0.34, 0.015, 0.24, "#9aa0a8");
    b.box(0, 0.015, 0.11, 0.34, 0.22, 0.012, "#9aa0a8", "solid", -0.25);
    b.pop();
    b.cyl(p.x + 0.4, 0.745, p.z - 0.3, 0.045, 0.1, "#f4f4f0", 8);
    b.cyl(p.x - 0.3, 0.745, p.z + 0.6, 0.045, 0.1, "#c0302a", 8);
    b.box(p.x + 0.2, 0.745, p.z + 0.9, 0.13, 0.02, 0.02, "#1d5fd6");
  },
  mtScreen(c, p) {
    const w = p.w ?? 2.8,
      h = p.h ?? 1.575,
      y = p.y ?? 1.8;
    c.b.push(p.x, y, p.z, p.yaw);
    c.b.box(0, -h / 2 - 0.05, 0.02, w + 0.1, h + 0.1, 0.06, "#121417");
    c.b.box(0, -h / 2 - 0.25, 0.05, 0.1, 0.2, 0.02, "#2a2d31");
    c.b.pop();
    const t = new THREE.CanvasTexture(screenCanvas());
    t.colorSpace = THREE.SRGBColorSpace;
    // the wall is read at a slant from across the room: mipmaps and anisotropy keep the shared text from shimmering and smearing
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 8;
    const [x, z] = wposP(p, 0, -0.015);
    plane(c, t, x, y, z, p.yaw ?? 0, w, h);
    screenDirty = true;
    c.anims.push(() => {
      screenTick?.();
      if (screenDirty) {
        t.needsUpdate = true;
        screenDirty = false;
      }
    });
  },
  mtWhiteboard(c, p) {
    const w = 2.4,
      h = 1.2,
      y = 0.95;
    c.b.push(p.x, y, p.z, p.yaw);
    c.b.box(0, -0.04, -0.02, w + 0.08, h + 0.08, 0.03, "#b8bcc2");
    c.b.box(0, -0.06, -0.08, w * 0.8, 0.03, 0.1, "#b8bcc2");
    c.b.box(-0.3, -0.03, -0.08, 0.12, 0.02, 0.02, "#c0302a");
    c.b.pop();
    const [x, z] = wposP(p, 0, -0.04);
    plane(
      c,
      textTex(512, 256, (g) => {
        g.fillStyle = "#fbfbf8";
        g.fillRect(0, 0, 512, 256);
        g.font = "bold 30px 'Comic Sans MS', 'Trebuchet MS', sans-serif";
        g.fillStyle = "#1d5fd6";
        g.fillText("Q1 GOALS", 24, 42);
        g.font = "22px 'Comic Sans MS', 'Trebuchet MS', sans-serif";
        g.fillStyle = "#222";
        g.fillText("1. Ski", 24, 80);
        g.fillText("2. Sauna", 24, 110);
        g.fillText('3. Ship it (what is "it"?)', 24, 140);
        g.fillText("4. Sync about syncing", 24, 170);
        g.fillStyle = "#c0302a";
        g.fillText("DO NOT ERASE!!!  (2019)", 24, 228);
        g.strokeStyle = "#2a8a3a";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(400, 110, 55, 0, PI * 2);
        g.moveTo(345, 110);
        g.lineTo(455, 110);
        g.moveTo(400, 55);
        g.lineTo(400, 165);
        g.stroke();
        g.fillStyle = "#2a8a3a";
        g.font = "18px 'Comic Sans MS', sans-serif";
        g.fillText("synergy", 365, 195);
      }),
      x,
      y + h / 2 - 0.04,
      z,
      p.yaw ?? 0,
      w,
      h,
    );
  },
  mtFlip(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    for (const s of [-1, 1]) b.box(s * 0.3, 0, 0.05, 0.04, 1.75, 0.04, "#6a6e74", "solid", -0.08);
    b.box(0, 0, 0.35, 0.04, 1.6, 0.04, "#6a6e74", "solid", 0.2);
    b.box(0, 0.85, 0.0, 0.72, 0.9, 0.02, "#f4f4f0");
    b.pop();
    const [x, z] = wposP(p, 0, -0.02);
    plane(
      c,
      textTex(256, 320, (g) => {
        g.fillStyle = "#f8f8f4";
        g.fillRect(0, 0, 256, 320);
        g.fillStyle = "#222";
        g.font = "bold 26px 'Comic Sans MS', 'Trebuchet MS', sans-serif";
        g.fillText("BURNDOWN", 50, 36);
        g.strokeStyle = "#222";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(30, 60);
        g.lineTo(30, 280);
        g.lineTo(240, 280);
        g.stroke();
        g.strokeStyle = "#9aa0a8";
        g.setLineDash([8, 6]);
        g.beginPath();
        g.moveTo(30, 90);
        g.lineTo(235, 278);
        g.stroke();
        g.setLineDash([]);
        g.strokeStyle = "#c0302a";
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(30, 200);
        const ys = [195, 185, 190, 160, 150, 120, 125, 90, 70, 52];
        ys.forEach((yy, i) => g.lineTo(52 + i * 20, yy));
        g.stroke();
        g.fillStyle = "#c0302a";
        g.font = "18px 'Comic Sans MS', sans-serif";
        g.fillText("we are here →", 60, 312);
        g.save();
        g.translate(20, 230);
        g.rotate(-H_PI);
        g.fillStyle = "#555";
        g.font = "14px sans-serif";
        g.fillText("work left", 0, 0);
        g.restore();
      }),
      x,
      1.3,
      z,
      p.yaw ?? 0,
      0.68,
      0.85,
    );
  },
  mtCoffee(c, p) {
    const b = c.b;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0, 1.8, 0.88, 0.58, "#e8e4da");
    b.box(0, 0.88, 0, 1.84, 0.04, 0.62, "#4a4e56");
    b.box(-0.55, 0.92, 0.05, 0.36, 0.42, 0.34, "#2a2d31");
    b.box(-0.55, 1.12, -0.13, 0.2, 0.08, 0.02, "#40ff70", "glow");
    b.cyl(-0.1, 0.92, 0.05, 0.07, 0.3, "#c0c4c8", 8);
    for (let i = 0; i < 4; i++) b.cyl(0.15 + (i % 2) * 0.11, 0.92 + Math.floor(i / 2) * 0.09, 0.12, 0.04, 0.09, "#f4f4f0", 7);
    b.cyl(0.55, 0.92, 0.0, 0.2, 0.015, "#f4f4f0", 12);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      b.sphere(0.55 + Math.cos(a) * 0.1, 0.96, Math.sin(a) * 0.1, 0.06, "#c8843a", 6, "solid", 0.6);
    }
    b.sphere(0.55, 0.99, 0, 0.06, "#d89a4a", 6, "solid", 0.6);
    b.pop();
    const [x, z] = wposP(p, 0, 0.27);
    plane(
      c,
      textTex(256, 72, (g) => {
        g.fillStyle = "#fff8d8";
        g.fillRect(0, 0, 256, 72);
        g.fillStyle = "#5a2a10";
        g.textAlign = "center";
        g.font = "bold 22px 'Trebuchet MS', sans-serif";
        g.fillText("PULLA: 1 per person", 128, 30);
        g.font = "16px 'Trebuchet MS', sans-serif";
        g.fillText("(this means you, Jari)", 128, 56);
      }),
      x,
      1.55,
      z,
      p.yaw ?? 0,
      0.7,
      0.2,
    );
  },
  mtCeiling(c, p) {
    for (const dz of [-1.4, 1.6]) {
      c.b.box(p.x, HGT - 0.06, p.z + dz, 1.2, 0.04, 0.6, "#ffffff", "glow");
      c.b.box(p.x, HGT - 0.08, p.z + dz, 1.26, 0.03, 0.66, "#c8ccd2");
    }
  },
};

function wposP(p: Prop, lx: number, lz: number): [number, number] {
  const yaw = p.yaw ?? 0;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
}

export interface StandupNet {
  selfId: number;
  readonly id: { nick: string };
  readonly client: { isOnline: boolean };
  readonly remotes: { map: Map<number, RemoteLike> };
  sendQuest(op: string, qid: string, data: (number | string)[]): boolean;
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
}

const MEET_POINTS = new Set<Point["kind"]>(["screen", "whiteboard", "flipchart", "speakerphone", "pulla"]);
const LINES: Partial<Record<Point["kind"], string[]>> = {
  whiteboard: [
    '"DO NOT ERASE", dated 2019. Nobody dares. It has outlived two reorganisations.',
    'Q1 goals: ski, sauna, ship it. Nobody knows what "it" is. Two of three on track.',
    'Someone drew a circle and wrote "synergy". It has been the strategy ever since.',
  ],
  flipchart: [
    'The burndown goes up. "It\'s a burn-UP chart," says the facilitator, confidently.',
    "Work left: more than yesterday. Velocity: impressive, in the wrong direction.",
    "The ideal line is dashed. So are everyone's hopes.",
  ],
  speakerphone: [
    'Beep. "You are the first participant in this meeting." You have been here for ten minutes.',
    "The cable is knotted in a way that would impress a sailor. Three green lights, one red. Nobody knows why.",
    '"Can you hear me now?" says the phone, to nobody. Then: "…kssshhhh…"',
    "You press mute. Or unmute. The phone isn't telling.",
  ],
  pulla: [
    "Coffee: hot, black, strong enough to stand a spoon in. Pulla: cardamom. Morale +10.",
    "There is one pulla left. Taking it is a career decision. You take it.",
    'The thermos says "tea". It is coffee. It is always coffee.',
  ],
};

const AMBER_MS = 15 * 60_000;
const AGENDA = [
  "1. Agree on the agenda",
  "2. Discuss whether this needs a meeting",
  "3. Pulla (non-negotiable)",
  "4. AOB: who took the last pulla",
  "5. Schedule a follow-up meeting",
];

interface Meeting {
  run: number;
  host: number;
  /** performance.now() ms the meeting started (from the elapsed time in the message) */
  t0: number;
  /** total ms once ended (0 = running) */
  done: number;
  seen: Map<number, string>;
}

export class Standup {
  private cur: Meeting | null = null;
  private lastIn = 0;
  private room = "";
  private pressT = 0;
  private replyT: { at: number; run: number } | null = null;
  private drawT = 0;
  private names = new Map<number, string>();
  private r = Math.random;

  constructor(private o: { net: StandupNet; getState: () => SimState; toast: (text: string, kind?: ToastKind) => void; choice: ChoiceWheel }) {
    const net = o.net;
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid === STANDUP_QID) return this.onMsg(id, nick, op, data);
      prev?.(id, nick, op, qid, data);
    };
    screenTick = () => this.tick();
    this.draw();
  }

  label(p: Point, _s: SimState): string | null {
    if (!MEET_POINTS.has(p.kind)) return null;
    if (p.kind === "speakerphone" && voiceApi.roomOpenMic) return `Open mic in this room: ${voiceApi.roomOpenMic.get() ? "on" : "off"}`;
    if (p.kind !== "screen") return p.label;
    const c = this.cur;
    if (!c || c.done) return "Start the meeting (board + clock)";
    return `End the meeting (running ${clock((performance.now() - c.t0) / 1000)})`;
  }

  use(p: Point, s: SimState): boolean {
    if (!MEET_POINTS.has(p.kind)) return false;
    if (p.kind === "speakerphone" && voiceApi.roomOpenMic) {
      const on = !voiceApi.roomOpenMic.get();
      if (on && !voiceApi.available?.()) return (this.o.toast("Voice chat is off or listen-only: turn it on in Sound & settings first.", "info"), true);
      voiceApi.roomOpenMic.set(on);
      this.o.toast(on ? "Open mic in this room: on. You're live while you're in here; T mutes." : "Open mic in this room: off. Hold T to talk.", "info");
      return true;
    }
    if (p.kind !== "screen") {
      const l = LINES[p.kind] ?? ["…"];
      this.o.toast(l[Math.floor(this.r() * l.length)], "info");
      return true;
    }
    if (!meetSite(s.interior?.id)) return true;
    const now = performance.now();
    if (now - this.pressT < 1500) return true;
    this.pressT = now;
    const c = this.cur;
    if (c && !c.done) {
      this.send("done", [c.host, c.run, Math.round(now - c.t0)]);
      return true;
    }
    const sh = voiceApi.screen;
    if (!sh?.canStart || sh.from !== 0) {
      this.open();
      return true;
    }
    // screen sharing is an option when starting the meeting
    this.o.choice.open({
      title: "Start the meeting",
      line: "Show a screen on the wall? Only people in this room see it; nothing is recorded.",
      choices: [
        { id: "mt:plain", label: "Start the meeting" },
        { id: "mt:share", label: "Start and share my screen" },
      ],
      onPick: (e) => {
        this.o.choice.close();
        if (!this.cur || this.cur.done) this.open();
        if (e.id === "mt:share") void sh.start();
      },
    });
    return true;
  }

  private open(): void {
    this.send("open", [this.self(), 1 + Math.floor(this.r() * 9_000_000), 0]);
  }

  private send(op: string, data: (number | string)[]): void {
    const net = this.o.net;
    if (net.client.isOnline && net.selfId) {
      if (!net.sendQuest(op, STANDUP_QID, data)) this.o.toast("One moment: the screen is still thinking.", "info");
      return;
    }
    this.onMsg(this.self(), net.id.nick, op, data);
  }

  private self(): number {
    return this.o.net.client.isOnline ? this.o.net.selfId : 0;
  }
  private inRoom(): boolean {
    return !!meetSite(this.o.getState().interior?.id);
  }
  private name(id: number): string {
    if (id === this.self()) return this.o.net.id.nick || "You";
    const r = this.o.net.remotes.map.get(id);
    if (r) this.names.set(id, r.nick);
    return r?.nick ?? this.names.get(id) ?? `Player ${id}`;
  }
  private present(): number[] {
    const me = this.self();
    const ids: number[] = [];
    const room = this.o.getState().interior?.id;
    for (const r of this.o.net.remotes.map.values()) if (r.id !== me && r.cur?.interior === room) ids.push(r.id);
    ids.sort((a, b) => a - b);
    return [me, ...ids];
  }

  private onMsg(from: number, _nick: string, op: string, data: unknown[]): void {
    if (!this.inRoom()) return;
    // another meeting room's clock is not ours
    // (a join is always answered: the sender's snapshot lags behind their message, so its room is not known yet)
    if (from !== this.self() && op !== "join") {
      const r = this.o.net.remotes.map.get(from);
      if (r && r.cur?.interior !== this.o.getState().interior?.id) return;
    }
    const now = performance.now();
    const c = this.cur;
    if (op === "join") {
      if (from !== this.self() && c && !c.done) this.replyT = { at: now + 200 + this.r() * 1300, run: c.run };
      return;
    }
    const n = (i: number) => (typeof data[i] === "number" ? (data[i] as number) : NaN);
    const host = n(0),
      run = n(1),
      ms = Math.max(0, n(2) || 0);
    if (!Number.isFinite(run)) return;
    if (op === "done") {
      if (!c || c.run !== run || c.done) return;
      c.done = Math.max(1, ms || now - c.t0);
      this.o.toast(`Meeting over: ${clock(c.done / 1000)}. Back to work. (The sauna counts as work.)`, "good");
      this.draw();
      return;
    }
    if (op === "prog") {
      if (this.replyT && this.replyT.run === run) this.replyT = null;
      if (c && !c.done) return;
    } else if (op !== "open") return;
    this.cur = { run, host: Number.isFinite(host) ? host : from, t0: now - ms, done: 0, seen: new Map() };
    if (op === "open") this.o.toast(`Meeting started by ${this.name(this.cur.host)}. Speak whenever you like; the clock is watching.`, "good");
    this.draw();
  }

  private tick(): void {
    const now = performance.now();
    const room = this.o.getState().interior?.id ?? "";
    const moved = room !== this.room;
    this.room = room;
    if (moved || now - this.lastIn > 1500) {
      if (moved) this.cur = null;
      if (this.cur && (this.cur.done || now - this.cur.t0 > 6 * 3_600_000)) this.cur = null;
      this.replyT = null;
      if (this.o.net.client.isOnline && this.o.net.selfId) this.o.net.sendQuest("join", STANDUP_QID, [0, 0]);
      this.draw();
    }
    this.lastIn = now;
    const c = this.cur;
    if (this.replyT && c && !c.done && c.run === this.replyT.run && now >= this.replyT.at) {
      this.replyT = null;
      this.o.net.sendQuest("prog", STANDUP_QID, [c.host, c.run, Math.round(now - c.t0)]);
    }
    if (now - this.drawT > 250) this.draw();
  }

  get debug(): { run: number; host: number; elapsed: number; done: number; present: number[] } | null {
    const c = this.cur;
    return c ? { run: c.run, host: c.host, elapsed: Math.round(performance.now() - c.t0), done: c.done, present: this.present() } : null;
  }

  private draw(): void {
    const now = performance.now();
    this.drawT = now;
    const cv = screenCanvas();
    const g = cv.getContext("2d")!;
    const shared = voiceApi.screen?.frame();
    if (shared) {
      // someone is presenting: their picture takes the wall at full texture size, fitted, with a thin caption (voice/screen.ts)
      const FW = cv.width,
        FH = cv.height,
        CAP = 40;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = "#05080d";
      g.fillRect(0, 0, FW, FH);
      const k = Math.min(FW / (shared.videoWidth || FW), (FH - CAP) / (shared.videoHeight || FH));
      const w = (shared.videoWidth || FW) * k,
        h = (shared.videoHeight || FH) * k;
      g.imageSmoothingQuality = "high";
      g.drawImage(shared, (FW - w) / 2, CAP + (FH - CAP - h) / 2, w, h);
      g.fillStyle = "#16304f";
      g.fillRect(0, 0, FW, CAP);
      g.textBaseline = "middle";
      g.textAlign = "left";
      g.fillStyle = "#ffe7a8";
      g.font = "bold 26px 'Trebuchet MS', sans-serif";
      g.fillText(voiceApi.screen!.presenting(), 16, CAP / 2 + 1);
      screenDirty = true;
      return;
    }
    // the clock face is laid out on a 768x432 sheet and scaled up to the texture
    const Wd = 768,
      Hd = 432;
    g.setTransform(cv.width / Wd, 0, 0, cv.height / Hd, 0, 0);
    const c = this.cur;
    const running = !!c && !c.done;
    const el = c ? c.done || now - c.t0 : 0;
    const amber = running && el >= AMBER_MS;
    g.fillStyle = "#0e1a2b";
    g.fillRect(0, 0, Wd, Hd);
    g.fillStyle = "#16304f";
    g.fillRect(0, 0, Wd, 56);
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillStyle = "#ffe7a8";
    g.font = "bold 30px 'Trebuchet MS', sans-serif";
    g.fillText(running ? "MEETING IN PROGRESS" : c ? "MEETING OVER" : (meetSite(this.o.getState().interior?.id) ?? MEET_SITES[0]).title, 22, 29);
    if (!c) {
      g.fillStyle = "#ffffff";
      g.font = "bold 28px 'Trebuchet MS', sans-serif";
      g.fillText("Today's agenda", 40, 96);
      g.font = "24px 'Trebuchet MS', sans-serif";
      g.fillStyle = "#cfe3ff";
      AGENDA.forEach((a, i) => g.fillText(a, 52, 140 + i * 38));
      g.textAlign = "center";
      g.fillStyle = "#9fb6d6";
      g.font = "22px 'Trebuchet MS', sans-serif";
      g.fillText("E at the screen: start the meeting", Wd / 2, Hd - 30);
      screenDirty = true;
      return;
    }
    g.textAlign = "center";
    g.fillStyle = amber ? "#ffb02e" : c.done ? "#cfe3ff" : "#ffffff";
    g.font = "bold 92px 'Trebuchet MS', sans-serif";
    g.fillText(clock(el / 1000), Wd * 0.72, 170);
    g.font = "22px 'Trebuchet MS', sans-serif";
    g.fillStyle = amber ? "#ffb02e" : "#9fb6d6";
    g.fillText(c.done ? "total" : amber ? "it's a daily…" : `started by ${this.name(c.host)}`, Wd * 0.72, 236);
    const ids = this.present();
    if (running) for (const id of ids) c.seen.set(id, this.name(id));
    const list = running ? ids.map((id) => this.name(id)) : [...c.seen.values()];
    const talking = running ? voiceApi.speaking?.() : undefined;
    g.textAlign = "left";
    g.fillStyle = "#ffe7a8";
    g.font = "bold 22px 'Trebuchet MS', sans-serif";
    g.fillText(running ? `In the room (${list.length})` : `Attended (${list.length})`, 24, 84);
    const rowH = Math.min(30, (Hd - 150) / Math.max(1, list.length));
    g.font = `${Math.round(rowH * 0.75)}px 'Trebuchet MS', sans-serif`;
    g.fillStyle = "#e8eef8";
    list.slice(0, 16).forEach((nm, i) => {
      g.fillStyle = talking?.has(ids[i]) ? "#ffd84a" : "#e8eef8";
      g.fillText(nm, 30, 116 + i * rowH, Wd * 0.42);
    });
    g.textAlign = "center";
    g.font = "20px 'Trebuchet MS', sans-serif";
    g.fillStyle = "#9fb6d6";
    g.fillText(running ? "E at the screen (anyone): end the meeting" : "Action items: 0. Pulla: gone. E: start a new one", Wd / 2, Hd - 26);
    screenDirty = true;
  }
}

function clock(s: number): string {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    ss = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
