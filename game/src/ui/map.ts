/**
 * Trail map (M): 2D canvas from world.features. Wheel = zoom, drag = pan, click a dot = teleport (dev).
 * Side panel: "Today in Levi" (filled by src/events via `schedule`) and the phone: taxi, meet-up ping, arrow target.
 */
import { DIFFICULTY_COLOR, type WorldFeatures, type WorldMeta } from "../types";
import { drawEventMarkers } from "../events/markers";
import { drawSkiPois } from "./skiPois"; // (skis) rental huts + SkiBuddy courier
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";

const STATIC = 2048;
export const VENUE_COLOR: Record<string, string> = {
  bar: "#ffb347",
  club: "#ff4fd8",
  restaurant: "#ffd76a",
  cafe: "#d9a066",
  hotel: "#7fd3ff",
  shop: "#c0c0c0",
  rental: "#7be0a0",
  sauna: "#ff7a3d",
};

interface Target {
  x: number;
  z: number;
  name: string;
}

export class TrailMap {
  private overlay: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** Pre-rendered world (photo, roads, pistes, lifts); shared with the HUD minimap. */
  readonly layer: HTMLCanvasElement;
  private size = 600;
  private cx = 0;
  private cz = 0;
  private span = 2500; // metres across the view
  private px = 0;
  private pz = 0;
  private pyaw = 0;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  isOpen = false;
  onTeleport: (x: number, z: number, name: string) => void = () => {};
  /** side-panel buttons (main.ts wires them) */
  onAction: (a: "taxi" | "ping" | "arrow") => void = () => {};
  /** other players to draw (main.ts wires it to the net remotes); `inside` = shown at their building's door */
  others: () => { nick: string; x: number; z: number; color: string; inside: boolean }[] = () => [];
  /** side panel slot for the "Today in Levi" schedule (src/events mirrors its panel here) */
  readonly schedule: HTMLDivElement;
  /** (guide) activity start points from Visit Sirkka (src/guide): small badges, the name on hover / tap */
  guidePois: () => { x: number; z: number; icon: string; name: string }[] = () => [];
  private poiHover = -1;

  constructor(
    parent: HTMLElement,
    private f: WorldFeatures,
    private meta: WorldMeta,
  ) {
    this.overlay = document.createElement("div");
    this.overlay.className = "overlay";
    const card = document.createElement("div");
    card.className = "card map";
    card.style.maxWidth = "none";
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d")!;
    const legend = document.createElement("div");
    legend.className = "legend";
    legend.innerHTML =
      (["novice", "easy", "intermediate", "advanced"] as const)
        .map((d) => `<span><span class="dot" style="background:${DIFFICULTY_COLOR[d]}"></span> ${d}</span>`)
        .join("") +
      `<span>— lifts</span>${XC_ENABLED ? `<span style="color:#7cc4ff">┄ latu (xc)</span>` : ""}<span>Scroll or + / − to zoom · drag to move · M to close</span>`; // (xc) latu legend
    const wrap = document.createElement("div");
    wrap.style.position = "relative";
    const zoomBox = document.createElement("div");
    zoomBox.className = "map-zoom";
    for (const [label, dir] of [
      ["+", -1],
      ["−", 1],
    ] as const) {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.zoomBy(dir > 0 ? 1.5 : 1 / 1.5);
      });
      zoomBox.append(b);
    }
    wrap.append(this.canvas, zoomBox);
    const main = document.createElement("div");
    main.append(wrap, legend);
    const side = document.createElement("div");
    side.className = "map-side";
    side.style.cssText = "width:270px;flex:none;display:flex;flex-direction:column;gap:4px;max-height:82vh;overflow:auto";
    for (const [a, label] of [
      ["taxi", "Call a taxi"],
      ["ping", '"Meet me here" ping'],
      ["arrow", "Point the arrow at the next happening"],
    ] as const) {
      const b = document.createElement("button");
      b.textContent = label;
      b.dataset.a = a;
      b.className = "map-btn";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onAction(a);
      });
      side.append(b);
    }
    this.schedule = document.createElement("div");
    this.schedule.className = "ev-panel ev-mirror";
    side.append(this.schedule);
    card.style.display = "flex";
    card.style.gap = "14px";
    card.append(main, side);
    this.overlay.append(card);
    parent.append(this.overlay);

    this.layer = document.createElement("canvas");
    this.layer.width = this.layer.height = STATIC;
    this.drawStatic();

    this.overlay.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (!this.isOpen || !e.deltaY) return;
        const r = this.canvas.getBoundingClientRect();
        const mx = ((e.clientX - r.left) / r.width) * this.size;
        const my = ((e.clientY - r.top) / r.height) * this.size;
        const f = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025))));
        this.zoomBy(f, mx, my);
      },
      { passive: false },
    );
    // + / − work on any keyboard layout (reads the typed character, not the key position)
    addEventListener("keydown", (e) => {
      if (!this.isOpen) return;
      if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") this.zoomBy(1 / 1.5);
      else if (e.key === "-" || e.code === "NumpadSubtract") this.zoomBy(1.5);
    });
    this.canvas.addEventListener("mousedown", (e) => (this.drag = { x: e.offsetX, y: e.offsetY, moved: false }));
    this.canvas.addEventListener("mousemove", (e) => {
      if (!this.drag) return;
      const dx = e.offsetX - this.drag.x;
      const dy = e.offsetY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      if (this.drag.moved) {
        const k = this.span / this.size;
        this.cx -= dx * k;
        this.cz -= dy * k;
        this.clampView();
        this.drag.x = e.offsetX;
        this.drag.y = e.offsetY;
        this.redraw();
      }
    });
    this.canvas.addEventListener("pointermove", (e) => {
      // (guide) hover names for the activity badges
      if (this.drag?.moved) return;
      const i = this.poiAt(e.offsetX, e.offsetY);
      if (i !== this.poiHover) {
        this.poiHover = i;
        this.canvas.style.cursor = i >= 0 ? "pointer" : "";
        this.redraw();
      }
    });
    this.canvas.addEventListener("mouseup", (e) => {
      if (this.drag && !this.drag.moved) this.click(e.offsetX, e.offsetY);
      this.drag = null;
    });
  }

  private toLayer(x: number, z: number): [number, number] {
    const h = this.meta.size / 2;
    return [((x + h) / this.meta.size) * STATIC, ((z + h) / this.meta.size) * STATIC];
  }

  /** Simple, readable base map: snow, lakes, roads, pistes, lifts. No photo, no buildings. */
  private drawStatic(): void {
    const c = this.layer.getContext("2d")!;
    c.fillStyle = "#26324a";
    c.fillRect(0, 0, STATIC, STATIC);
    const path = (pts: [number, number][], close: boolean) => {
      c.beginPath();
      pts.forEach((p, i) => {
        const [x, y] = this.toLayer(p[0], p[1]);
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      });
      if (close) c.closePath();
    };
    c.lineCap = c.lineJoin = "round";
    // frozen lakes: pale icy blue (also shows on the HUD minimap, which draws from this layer)
    c.fillStyle = "rgba(170,205,235,0.55)";
    c.strokeStyle = "rgba(215,235,255,0.7)";
    c.lineWidth = 1;
    for (const l of this.f.lakes ?? []) {
      path(l.outline, true);
      c.fill();
      c.stroke();
    }
    c.strokeStyle = "rgba(230,230,240,0.3)";
    for (const r of this.f.roads) {
      if (r.kind !== "main") continue;
      c.lineWidth = 2;
      path(r.points, false);
      c.stroke();
    }
    for (const p of this.f.pistes) {
      if (p.type !== "downhill" && p.type !== "snow_park" && p.type !== "sled") continue;
      const col = DIFFICULTY_COLOR[p.difficulty];
      path(p.points, p.area);
      if (p.area) {
        c.fillStyle = col + "40";
        c.fill();
      } else {
        c.strokeStyle = col;
        c.lineWidth = 4;
        c.stroke();
      }
    }
    // (xc) cross-country tracks (latu): dashed blue, lit sections brighter; kota + course start dots
    {
      const net = xcNet(this.f);
      if (XC_ENABLED) {
        c.setLineDash([5, 4]);
        for (const t of net.trails) {
          c.beginPath();
          for (let i = 0; i < t.xs.length; i += 2) {
            const [x, y] = this.toLayer(t.xs[i], t.zs[i]);
            if (i) c.lineTo(x, y);
            else c.moveTo(x, y);
          }
          const [ex, ey] = this.toLayer(t.xs[t.xs.length - 1], t.zs[t.zs.length - 1]);
          c.lineTo(ex, ey);
          c.strokeStyle = t.lit ? "#7cc4ff" : "#3a8ff0";
          c.lineWidth = t.lit ? 3 : 2.5;
          c.stroke();
        }
        c.setLineDash([]);
        const dot = (x: number, z: number, col: string) => {
          const [px, py] = this.toLayer(x, z);
          c.fillStyle = col;
          c.beginPath();
          c.arc(px, py, 3.5, 0, Math.PI * 2);
          c.fill();
        };
        if (net.course) dot(net.course.start.x, net.course.start.z, "#ff7a1a");
        if (net.kota) dot(net.kota.x, net.kota.z, "#c98a4b");
      } // (xc) XC_ENABLED
    }
    for (const l of this.f.lifts) {
      path(l.points, false);
      c.strokeStyle = "rgba(255,255,255,0.85)";
      c.lineWidth = 1.5;
      c.stroke();
    }
    if (this.isOpen) this.redraw();
  }

  open(px: number, pz: number, yaw: number): void {
    this.size = Math.max(280, Math.floor(Math.min(innerWidth - 330, innerHeight) * 0.8));
    this.canvas.width = this.canvas.height = this.size;
    this.cx = px;
    this.cz = pz;
    this.clampView();
    this.isOpen = true;
    this.overlay.classList.add("show");
    this.setPlayer(px, pz, yaw);
  }

  close(): void {
    this.isOpen = false;
    this.overlay.classList.remove("show");
  }

  setPlayer(px: number, pz: number, yaw: number): void {
    this.px = px;
    this.pz = pz;
    this.pyaw = yaw;
    this.redraw();
  }

  /** f > 1 zooms out. (mx, my) = canvas point that stays put; default centre. */
  private zoomBy(f: number, mx = this.size / 2, my = this.size / 2): void {
    const before = this.span;
    this.span = Math.min(this.meta.size, Math.max(300, this.span * f));
    const k0 = before / this.size;
    const k1 = this.span / this.size;
    this.cx += (mx - this.size / 2) * (k0 - k1);
    this.cz += (my - this.size / 2) * (k0 - k1);
    this.clampView();
    this.redraw();
  }

  /** Keep the view over the world (no empty margins when zoomed out). */
  private clampView(): void {
    const lim = Math.max(0, (this.meta.size - this.span) / 2);
    this.cx = Math.max(-lim, Math.min(lim, this.cx));
    this.cz = Math.max(-lim, Math.min(lim, this.cz));
  }

  private toScreen(x: number, z: number): [number, number] {
    const k = this.size / this.span;
    return [(x - this.cx) * k + this.size / 2, (z - this.cz) * k + this.size / 2];
  }

  private targets(): (Target & { color: string; spawn: boolean })[] {
    return [
      ...this.f.spawns.map((s) => ({ x: s.x, z: s.z, name: s.name, color: "#ffffff", spawn: true })),
      ...this.f.venues.map((v) => ({ x: v.door[0], z: v.door[1], name: v.name, color: VENUE_COLOR[v.kind] ?? "#fff", spawn: false })),
    ];
  }

  private redraw(): void {
    if (!this.isOpen) return;
    const c = this.ctx;
    const S = this.size;
    const k = STATIC / this.meta.size;
    const h = this.meta.size / 2;
    c.fillStyle = "#0b1424";
    c.fillRect(0, 0, S, S);
    c.imageSmoothingEnabled = true;
    const sx = (this.cx - this.span / 2 + h) * k;
    const sy = (this.cz - this.span / 2 + h) * k;
    c.drawImage(this.layer, sx, sy, this.span * k, this.span * k, 0, 0, S, S);

    const labels = this.span < 900; // venue names only when zoomed right in
    c.font = `700 14px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
    for (const t of this.targets()) {
      if (!t.spawn && this.span > 1600) continue; // zoomed out: just the main places
      const [x, y] = this.toScreen(t.x, t.z);
      if (x < -20 || y < -20 || x > S + 20 || y > S + 20) continue;
      c.fillStyle = t.color;
      c.strokeStyle = "#000";
      c.lineWidth = 1.5;
      c.beginPath();
      if (t.spawn) c.rect(x - 4, y - 4, 8, 8);
      else c.arc(x, y, 3.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      if (labels || t.spawn) {
        c.lineWidth = 3;
        c.strokeStyle = "rgba(0,0,0,0.8)";
        c.strokeText(t.name, x + 6, y + 4);
        c.fillStyle = "#fff";
        c.fillText(t.name, x + 6, y + 4);
      }
    }

    drawEventMarkers(c, (x, z) => this.toScreen(x, z), 1, labels, S, S); // happenings / pings (src/events)
    drawSkiPois(c, (x, z) => this.toScreen(x, z), 1, S, S, { labels: this.span < 1400, size: this.span > 2500 ? 4.5 : 6 }); // (skis)
    this.drawGuidePois(c, S); // (guide)

    // other players: a dot in their jacket colour with the nickname (faded when indoors)
    c.font = `700 13px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
    c.textAlign = "center";
    for (const o of this.others()) {
      const [ox, oy] = this.toScreen(o.x, o.z);
      if (ox < -20 || oy < -20 || ox > S + 20 || oy > S + 20) continue;
      c.globalAlpha = o.inside ? 0.6 : 1;
      c.fillStyle = o.color;
      c.strokeStyle = "#fff";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(ox, oy, 5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.lineWidth = 3;
      c.strokeStyle = "rgba(0,0,0,0.85)";
      c.strokeText(o.nick, ox, oy - 9);
      c.fillStyle = "#fff";
      c.fillText(o.nick, ox, oy - 9);
      c.globalAlpha = 1;
    }
    c.textAlign = "start";

    // Player arrow
    const [x, y] = this.toScreen(this.px, this.pz);
    c.save();
    c.translate(x, y);
    c.rotate(-this.pyaw);
    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(7, 8);
    c.lineTo(0, 4);
    c.lineTo(-7, 8);
    c.closePath();
    c.fillStyle = "#ff5a1f";
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.fill();
    c.stroke();
    c.restore();
  }

  /** (guide) index of the activity badge under a canvas point, -1 = none */
  private poiAt(mx: number, my: number): number {
    const ps = this.guidePois();
    let bi = -1,
      bd = 11;
    ps.forEach((p, i) => {
      const [x, y] = this.toScreen(p.x, p.z);
      const d = Math.hypot(x - mx, y - my);
      if (d < bd) (bd = d), (bi = i);
    });
    return bi;
  }

  /** (guide) dark rounded badges with the activity glyph; the hovered / tapped one gets its name */
  private drawGuidePois(c: CanvasRenderingContext2D, S: number): void {
    const ps = this.guidePois();
    if (!ps.length) return;
    const r = this.span > 2500 ? 7 : 9;
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    ps.forEach((p, i) => {
      const [x, y] = this.toScreen(p.x, p.z);
      if (x < -r || y < -r || x > S + r || y > S + r) return;
      c.fillStyle = i === this.poiHover ? "#8a3b2a" : "rgba(20,26,34,0.85)";
      c.strokeStyle = "#f2e6c0";
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(x - r, y - r, 2 * r, 2 * r, 3);
      c.fill();
      c.stroke();
      c.font = `${Math.round(r * 1.25)}px system-ui, sans-serif`;
      c.fillStyle = "#fff";
      c.fillText(p.icon, x, y + 1);
    });
    const h = ps[this.poiHover];
    if (h) {
      const [x, y] = this.toScreen(h.x, h.z);
      c.font = `700 14px "DIN Condensed", "Bahnschrift", "Arial Narrow", sans-serif`;
      c.textAlign = x > S - 160 ? "right" : "left";
      const tx = x > S - 160 ? x - r - 5 : x + r + 5;
      c.lineWidth = 3;
      c.strokeStyle = "rgba(0,0,0,0.85)";
      c.strokeText(h.name, tx, y);
      c.fillStyle = "#ffe9c8";
      c.fillText(h.name, tx, y);
    }
    c.restore();
  }

  private click(mx: number, my: number): void {
    const gi = this.poiAt(mx, my); // (guide) a tap on an activity badge shows its name (touch has no hover)
    if (gi >= 0) {
      this.poiHover = gi;
      this.redraw();
      return;
    }
    let best: Target | null = null;
    let bd = 14;
    for (const t of this.targets()) {
      const [x, y] = this.toScreen(t.x, t.z);
      const d = Math.hypot(x - mx, y - my);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    if (best) this.onTeleport(best.x, best.z, best.name);
  }
}
