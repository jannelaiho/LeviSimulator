/**
 * HUD minimap (bottom-right): north-up, centred on you, other online players as jacket-coloured dots.
 * Draws from the trail map's pre-rendered world layer (terrain photo + roads/pistes/lifts) at ~12 Hz.
 * Keys (own listener, ignored while typing): - / = zoom (show/hide in the settings panel). Settings persist in localStorage.
 */
import type { SimState } from "../sim";
import type { VenueData, World } from "../types";
import type { RemotePlayer } from "../net/remotes";
import { VENUE_COLOR } from "./map";
import { DIFFICULTY_COLOR, type Pt } from "../types";
import { drawEventMarkers } from "../events/markers";
import { POLICE_BLIPS } from "../npc/police";
import { BEAR_BLIPS } from "../npc/bear"; // (bear)
import { MOOSE_BLIPS } from "../npc/moose"; // (moose)
import { FOREST_POIS } from "../npc/forestLife"; // (forest)
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import { drawSkiPois, SKI_POI_RANGE } from "./skiPois"; // (skis) rental huts + SkiBuddy courier

const CSS = `
.minimap{position:absolute;right:16px;bottom:76px;width:180px;height:180px;padding:0;overflow:hidden;transition:opacity .3s;outline:2px solid var(--paper);outline-offset:-2px}
.minimap canvas{display:block;width:180px;height:180px}
.minimap.dim{opacity:.55}
.minimap-zoom{position:absolute;right:16px;bottom:262px;font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--paper);background:var(--plate);padding:5px 8px 3px;opacity:0;transition:opacity .4s}
.minimap-zoom.show{opacity:1}
`;
const SIZE = 180;
const SPANS = [120, 200, 350, 700, 1500]; // metres across the map
const DEFAULT_ZOOM = 1;
/** below this span roads / buildings / pistes are drawn as sharp vectors over the (blurry when zoomed) base layer */
const VECTOR_SPAN = 800;
const REDRAW = 1 / 12;
const STORE = "levisim.minimap.v3"; // v3: reset "off" left behind by the old K toggle (v2: closer zoom levels)
const TAU = Math.PI * 2;

interface Net {
  readonly remotes: { readonly map: Map<number, RemotePlayer> };
}
type DoorOf = (interiorId: string) => { x: number; z: number } | null;

export class Minimap {
  private root: HTMLDivElement;
  private zoomTag: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private px: number; // device pixels
  private dpr: number;
  private on = true;
  private zoom = DEFAULT_ZOOM;
  /** vector shapes with bounding boxes, for close zooms */
  private shapes: {
    kind: "bld" | "road" | "piste" | "lift" | "latu";
    pts: Pt[];
    w: number;
    col: string;
    fill: boolean;
    x0: number;
    z0: number;
    x1: number;
    z1: number;
  }[] = [];
  private allowed = false;
  private t = 0;
  private zoomT = 0;
  private venueById = new Map<string, VenueData>();
  private me = { x: 0, z: 0, yaw: 0, inside: false };
  /** the drive-pursuit poliisi car (sim), if any */
  private copCar: { x: number; z: number } | null = null;

  constructor(
    parent: HTMLElement,
    private world: World,
    private layer: HTMLCanvasElement,
    private net: Net,
    private doorOf: DoorOf,
  ) {
    if (!document.getElementById("minimap-css")) {
      const st = document.createElement("style");
      st.id = "minimap-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.root = document.createElement("div");
    this.root.className = "panel minimap";
    this.root.style.display = "none";
    this.canvas = document.createElement("canvas");
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.px = Math.round(SIZE * this.dpr);
    this.canvas.width = this.canvas.height = this.px;
    this.ctx = this.canvas.getContext("2d")!;
    this.root.append(this.canvas);
    this.zoomTag = document.createElement("div");
    this.zoomTag.className = "minimap-zoom";
    parent.append(this.root, this.zoomTag);
    for (const v of world.features.venues) this.venueById.set(v.id, v);
    this.buildShapes();

    try {
      const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as { on?: boolean; zoom?: number } | null;
      if (s) {
        this.on = s.on !== false;
        if (typeof s.zoom === "number" && s.zoom >= 0 && s.zoom < SPANS.length) this.zoom = s.zoom | 0;
      }
    } catch {
      /* ignore */
    }

    addEventListener("keydown", (e) => {
      if (!this.allowed || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable)) return;
      // (no K toggle any more: karaoke uses D F J K and kept switching the minimap off; the settings panel has the toggle)
      // read the typed character so it works on Finnish / Nordic layouts too
      if (e.key === "-" || e.code === "NumpadSubtract") this.setZoom(this.zoom + 1);
      else if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") this.setZoom(this.zoom - 1);
      else return;
      if (this.on) this.t = REDRAW; // redraw right away
      this.root.style.display = this.on ? "" : "none";
      try {
        localStorage.setItem(STORE, JSON.stringify({ on: this.on, zoom: this.zoom }));
      } catch {
        /* ignore */
      }
    });
  }

  get visible(): boolean {
    return this.on;
  }

  /** Settings-panel toggle (same as the K key). */
  setOn(on: boolean): void {
    this.on = on;
    if (on) this.t = REDRAW;
    this.root.style.display = on ? "" : "none";
    try {
      localStorage.setItem(STORE, JSON.stringify({ on: this.on, zoom: this.zoom }));
    } catch {
      /* ignore */
    }
  }

  private setZoom(z: number): void {
    this.zoom = Math.max(0, Math.min(SPANS.length - 1, z));
    if (!this.on) return;
    const span = SPANS[this.zoom];
    this.zoomTag.textContent = `Minimap ${span >= 1000 ? `${span / 1000} km` : `${span} m`} across`;
    this.zoomTag.classList.add("show");
    this.zoomT = 1.2;
  }

  /** Call every frame; `allowed` = in play and no full-screen overlay (title, intro, trail map). */
  update(dt: number, s: SimState, allowed: boolean): void {
    this.allowed = allowed;
    const show = allowed && this.on;
    if ((this.root.style.display !== "none") !== show) this.root.style.display = show ? "" : "none";
    if (this.zoomT > 0 && (this.zoomT -= dt) <= 0) this.zoomTag.classList.remove("show");
    if (!show) return;
    this.t += dt;
    if (this.t < REDRAW) return;
    this.t = 0;
    this.locate(s);
    this.root.classList.toggle("dim", this.me.inside);
    this.draw();
  }

  /** Where the local player is outdoors: vehicle, venue door when inside, else on foot. */
  private locate(s: SimState): void {
    const p = s.player;
    const me = this.me;
    me.x = p.x;
    me.z = p.z;
    me.yaw = p.yaw;
    me.inside = false;
    const d = s.drive;
    this.copCar = d && d.police ? { x: d.police.x, z: d.police.z } : null;
    if (d && d.current >= 0) {
      const v = d.vehicles.find((q) => q.id === d.current);
      if (v) {
        me.x = v.x;
        me.z = v.z;
        me.yaw = v.yaw;
      }
    }
    if (s.interior) {
      const door = this.door(s.interior.id);
      if (door) {
        me.x = door.x;
        me.z = door.z;
      }
      me.inside = true;
    } else if (p.mode === "inside") me.inside = true;
  }

  private door(id: string): { x: number; z: number } | null {
    const v = this.venueById.get(id) ?? this.venueById.get(id.split(":")[0]);
    if (v) return { x: v.door[0], z: v.door[1] };
    return this.doorOf(id) ?? this.doorOf(id.split(":")[0]);
  }

  private buildShapes(): void {
    const f = this.world.features;
    const add = (kind: "bld" | "road" | "piste" | "lift" | "latu", pts: Pt[], w: number, col: string, fill: boolean) => {
      if (pts.length < 2) return;
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      for (const [x, z] of pts) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
      }
      this.shapes.push({ kind, pts, w, col, fill, x0, z0, x1, z1 });
    };
    for (const p of f.pistes) {
      if (p.type !== "downhill" && p.type !== "snow_park" && p.type !== "sled") continue;
      add("piste", p.points, p.area ? 0 : 14, DIFFICULTY_COLOR[p.difficulty], p.area);
    }
    for (const r of f.roads) {
      if (r.kind === "track") continue;
      const col = r.kind === "main" ? "#c9d2e3" : r.kind === "path" ? "rgba(200,210,230,0.45)" : "#9aa6bd";
      add("road", r.points, Math.max(r.kind === "path" ? 1.5 : 4, r.width), col, false);
    }
    for (const b of f.buildings) add("bld", b.points, 0, b.venueId ? "#6d7fa6" : "#4a5878", true);
    for (const l of f.lifts) add("lift", l.points, 0, "rgba(255,255,255,0.85)", false);
    // (xc) cross-country tracks: dashed blue (lit sections brighter)
    for (const t of XC_ENABLED ? xcNet(f).trails : []) {
      // (xc) feature flag
      const pts: Pt[] = [];
      for (let i = 0; i < t.xs.length; i += 2) pts.push([t.xs[i], t.zs[i]]);
      pts.push([t.xs[t.xs.length - 1], t.zs[t.zs.length - 1]]);
      add("latu", pts, 0, t.lit ? "#7cc4ff" : "#3a8ff0", false);
    }
  }

  /** Sharp roads, pistes, buildings and lifts around the player (close zoom levels). */
  private drawVectors(c: CanvasRenderingContext2D, cx: number, cz: number, span: number, k: number, R: number): void {
    const half = span * 0.75;
    const dpr = this.dpr;
    c.lineCap = c.lineJoin = "round";
    for (const pass of ["piste", "latu", "road", "bld", "lift"] as const) {
      // (xc) latu
      for (const sh of this.shapes) {
        if (sh.kind !== pass || sh.x1 < cx - half || sh.x0 > cx + half || sh.z1 < cz - half || sh.z0 > cz + half) continue;
        c.beginPath();
        for (let i = 0; i < sh.pts.length; i++) {
          const x = (sh.pts[i][0] - cx) * k + R,
            y = (sh.pts[i][1] - cz) * k + R;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        if (sh.fill) {
          c.closePath();
          c.fillStyle = pass === "piste" ? sh.col + "40" : sh.col;
          c.fill();
          if (pass === "bld") {
            c.strokeStyle = "rgba(10,16,30,0.8)";
            c.lineWidth = dpr;
            c.stroke();
          }
        } else {
          c.strokeStyle = sh.col;
          c.lineWidth = pass === "lift" ? 1.5 * dpr : Math.max(pass === "piste" ? 3 * dpr : 1.5 * dpr, sh.w * k);
          if (pass === "piste") c.globalAlpha = 0.75;
          if (pass === "latu") {
            // (xc) dashed blue, a little thinner than pistes
            c.lineWidth = 2.2 * dpr;
            c.setLineDash([5 * dpr, 4 * dpr]);
          }
          c.stroke();
          if (pass === "latu") c.setLineDash([]); // (xc)
          c.globalAlpha = 1;
        }
      }
    }
  }

  private draw(): void {
    const c = this.ctx;
    const S = this.px;
    const R = S / 2;
    const span = SPANS[this.zoom];
    const k = S / span; // device px per metre
    const { x: cx, z: cz } = this.me;
    const meta = this.world.meta;
    const lk = this.layer.width / meta.size;
    const h = meta.size / 2;
    const dpr = this.dpr;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    c.save();
    c.beginPath();
    c.rect(0, 0, S, S); // square sign plate (the frame is CSS)
    c.clip();
    c.fillStyle = "#0b1424";
    c.fillRect(0, 0, S, S);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.layer, (cx - span / 2 + h) * lk, (cz - span / 2 + h) * lk, span * lk, span * lk, 0, 0, S, S);

    if (span <= VECTOR_SPAN) this.drawVectors(c, cx, cz, span, k, R);

    // venues (closest zoom only, keeps it simple)
    if (span <= 350) {
      const r = (span <= 500 ? 2.2 : 1.6) * dpr;
      c.strokeStyle = "rgba(0,0,0,0.7)";
      c.lineWidth = dpr;
      for (const v of this.world.features.venues) {
        const x = (v.door[0] - cx) * k + R;
        const y = (v.door[1] - cz) * k + R;
        if (x < -4 || y < -4 || x > S + 4 || y > S + 4) continue;
        c.fillStyle = VENUE_COLOR[v.kind] ?? "#fff";
        c.beginPath();
        c.arc(x, y, r, 0, TAU);
        c.fill();
        c.stroke();
      }
    }

    drawEventMarkers(c, (x, z) => [(x - cx) * k + R, (z - cz) * k + R], dpr, false, S, S); // happenings / pings (src/events)
    drawSkiPois(c, (x, z) => [(x - cx) * k + R, (z - cz) * k + R], dpr, S, S, { range: SKI_POI_RANGE, mx: cx, mz: cz, size: 4.5 }); // (skis)

    // other players
    c.font = `600 ${Math.round(11 * dpr)}px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
    c.textAlign = "center";
    c.lineJoin = "round";
    const rim = R - 6 * dpr;
    for (const rp of this.net.remotes.map.values()) {
      const cur = rp.cur;
      if (!cur) continue;
      let wx = cur.x;
      let wz = cur.z;
      if (cur.interior) {
        const d = this.door(cur.interior);
        if (!d) continue;
        wx = d.x;
        wz = d.z;
      }
      let x = (wx - cx) * k;
      let y = (wz - cz) * k;
      const dist = Math.hypot(x, y);
      const edge = dist > rim;
      if (edge) {
        x *= rim / dist;
        y *= rim / dist;
      }
      x += R;
      y += R;
      const inside = !!cur.interior || cur.mode === "inside";
      c.globalAlpha = edge || inside ? 0.6 : 1;
      c.fillStyle = `#${rp.look.jacket.getHexString()}`;
      c.strokeStyle = "#fff";
      c.lineWidth = 1.5 * dpr;
      c.beginPath();
      c.arc(x, y, (edge ? 3 : 4) * dpr, 0, TAU);
      c.fill();
      c.stroke();
      if (!edge) {
        const ty = y - 7 * dpr;
        c.lineWidth = 3 * dpr;
        c.strokeStyle = "rgba(0,0,0,0.85)";
        c.strokeText(rp.nick, x, ty);
        c.fillStyle = "#fff";
        c.fillText(rp.nick, x, ty);
      }
      c.globalAlpha = 1;
    }

    // poliisi: flashing blue / red dots (src/npc/police.ts, sim drive pursuit)
    const flash = Math.floor(performance.now() / 250) % 2 === 0;
    const cop = (wx: number, wz: number, car: boolean) => {
      let x = (wx - cx) * k;
      let y = (wz - cz) * k;
      const dist = Math.hypot(x, y);
      if (dist > rim) {
        x *= rim / dist;
        y *= rim / dist;
      }
      c.fillStyle = car === flash ? "#2a5cff" : "#ff2b2b";
      c.strokeStyle = "#fff";
      c.lineWidth = dpr;
      c.beginPath();
      c.arc(x + R, y + R, (car ? 4 : 2.6) * dpr, 0, TAU);
      c.fill();
      c.stroke();
    };
    for (const b of POLICE_BLIPS) cop(b.x, b.z, b.car);
    // (forest) laavu / campfire: a small orange tent mark while near (src/npc/forestLife.ts)
    for (const b of FOREST_POIS) {
      const x = (b.x - cx) * k + R,
        y = (b.z - cz) * k + R;
      c.fillStyle = "#e8742a";
      c.strokeStyle = "#fff";
      c.lineWidth = dpr;
      c.beginPath();
      c.moveTo(x, y - 5 * dpr);
      c.lineTo(x + 4.5 * dpr, y + 3.5 * dpr);
      c.lineTo(x - 4.5 * dpr, y + 3.5 * dpr);
      c.closePath();
      c.fill();
      c.stroke();
    }
    if (this.copCar) cop(this.copCar.x, this.copCar.z, true);
    // (bear) a small brown dot while a bear is close and in view (src/npc/bear.ts)
    for (let i = 0; i < BEAR_BLIPS.length + MOOSE_BLIPS.length; i++) {
      // (moose) moose: a darker dot
      const b = i < BEAR_BLIPS.length ? BEAR_BLIPS[i] : MOOSE_BLIPS[i - BEAR_BLIPS.length];
      c.fillStyle = i < BEAR_BLIPS.length ? "#6b4a2e" : "#3a2a1c";
      c.strokeStyle = "#fff";
      c.lineWidth = dpr;
      c.beginPath();
      c.arc((b.x - cx) * k + R, (b.z - cz) * k + R, 3.2 * dpr, 0, TAU);
      c.fill();
      c.stroke();
    }

    // me: heading arrow (forward = (-sin yaw, -cos yaw) -> screen angle -yaw from north)
    c.translate(R, R);
    c.rotate(-this.me.yaw);
    c.scale(dpr, dpr);
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(5.5, 6);
    c.lineTo(0, 3);
    c.lineTo(-5.5, 6);
    c.closePath();
    c.fillStyle = "#ff5a1f";
    c.strokeStyle = "#fff";
    c.lineWidth = 1.6;
    c.fill();
    c.stroke();
    c.restore();

    // north marker: a small yellow tab on the top edge
    c.fillStyle = "#ffc400";
    c.fillRect(R - 8 * dpr, 0, 16 * dpr, 16 * dpr);
    c.font = `700 ${Math.round(14 * dpr)}px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#11161c";
    c.fillText("N", R, 9 * dpr);
    c.textBaseline = "alphabetic";
  }
}
