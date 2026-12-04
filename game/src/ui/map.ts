/** Trail map (M): 2D canvas from world.features. Wheel = zoom, drag = pan, click a dot = teleport (dev). */
import { DIFFICULTY_COLOR, type WorldFeatures, type WorldMeta } from "../types";
import { drawEventMarkers } from "../events/markers";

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

  constructor(parent: HTMLElement, private f: WorldFeatures, private meta: WorldMeta) {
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
        .join("") + `<span>— lifts</span><span>Wheel zoom · drag pan · click a dot to teleport · M / Esc close</span>`;
    card.append(this.canvas, legend);
    this.overlay.append(card);
    parent.append(this.overlay);

    this.layer = document.createElement("canvas");
    this.layer.width = this.layer.height = STATIC;
    this.drawStatic(null);
    // Aerial photo underneath, if it loads
    const img = new Image();
    img.onload = () => this.drawStatic(img);
    img.src = `/world/${meta.terrainTexture}`;

    this.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.span = Math.min(meta.size, Math.max(400, this.span * (e.deltaY > 0 ? 1.15 : 1 / 1.15)));
      this.redraw();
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
        this.drag.x = e.offsetX;
        this.drag.y = e.offsetY;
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

  private drawStatic(photo: HTMLImageElement | null): void {
    const c = this.layer.getContext("2d")!;
    c.fillStyle = "#1a2438";
    c.fillRect(0, 0, STATIC, STATIC);
    if (photo) {
      c.globalAlpha = 0.55;
      c.drawImage(photo, 0, 0, STATIC, STATIC);
      c.globalAlpha = 1;
      c.fillStyle = "rgba(10,16,30,0.35)";
      c.fillRect(0, 0, STATIC, STATIC);
    }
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
    c.strokeStyle = "rgba(230,230,240,0.35)";
    for (const r of this.f.roads) {
      c.lineWidth = r.kind === "main" ? 2 : 1;
      path(r.points, false);
      c.stroke();
    }
    c.fillStyle = "rgba(170,170,185,0.8)";
    for (const b of this.f.buildings) {
      path(b.points, true);
      c.fill();
    }
    for (const p of this.f.pistes) {
      if (p.type !== "downhill" && p.type !== "snow_park" && p.type !== "sled") continue;
      const col = DIFFICULTY_COLOR[p.difficulty];
      path(p.points, p.area);
      if (p.area) {
        c.fillStyle = col + "55";
        c.fill();
      } else {
        c.strokeStyle = col;
        c.lineWidth = 3;
        c.stroke();
      }
    }
    for (const l of this.f.lifts) {
      path(l.points, false);
      c.strokeStyle = "#000";
      c.lineWidth = 3.5;
      c.stroke();
      c.strokeStyle = "#fff";
      c.lineWidth = 1.5;
      c.setLineDash([6, 4]);
      c.stroke();
      c.setLineDash([]);
    }
    if (this.isOpen) this.redraw();
  }

  open(px: number, pz: number, yaw: number): void {
    this.size = Math.floor(Math.min(innerWidth, innerHeight) * 0.8);
    this.canvas.width = this.canvas.height = this.size;
    this.cx = px;
    this.cz = pz;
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

    const labels = this.span < 3200;
    c.font = "11px system-ui, sans-serif";
    for (const t of this.targets()) {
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

  private click(mx: number, my: number): void {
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
