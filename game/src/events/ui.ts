import { keyText } from "../ui/keyLayout";
import * as THREE from "three";
import { escapeHtml } from "../ui/hud";
import { stripEmoji } from "../ui/theme";
import { clearSpot, type Spot } from "../ui/clearSpot";
import { PlateBoxes } from "../ui/plateBoxes";
import { mmToClock, weekdayName, type Happening } from "./schedule";
import { onTouch } from "../ui/touchTexts";

const CSS = `
.ev-panel{position:absolute;z-index:5;left:16px;top:150px;width:300px;max-height:56vh;overflow:auto;font:400 12.5px/1.35 var(--f-body);padding:10px 12px;display:none}
.ev-panel.show{display:block;pointer-events:auto}
.ev-panel h3{margin:0 0 8px;padding-top:2px;font:600 18px/1 var(--f-display);color:var(--paper)}
.ev-panel .ev-x{position:sticky;top:0;float:right;display:flex;align-items:center;gap:6px;height:32px;margin:-6px -6px 0 8px;padding:0 6px;border:0;border-radius:var(--r-sm);
  background:var(--plate-solid);color:var(--paper);font:400 22px/1 var(--f-body);cursor:pointer;pointer-events:auto}
.ev-panel .ev-x:is(:hover,:focus-visible){background:var(--sign);color:var(--ink);outline:none}
html.touch .ev-panel .ev-x{min-width:44px;height:44px;justify-content:center}
html.touch .ev-panel .ev-x kbd{display:none}
html.phone .ev-panel .ev-x::after{content:"";position:absolute;inset:-4px -6px -20px -18px}
.ev-panel .row{display:flex;gap:8px;padding:4px 0;border-top:1px solid var(--rule);color:var(--muted)}
.ev-panel .row .t{width:74px;flex:none;font:600 14px/17px var(--f-display);font-variant-numeric:tabular-nums}
html:not(.touch) .ev-panel .row .t{width:max-content;min-width:88px;white-space:nowrap}
.ev-panel .row small{color:var(--muted);font-size:11.5px}
.ev-panel .row.now{color:var(--paper);font-weight:600}
.ev-panel .row.now .t{color:var(--sign)}
.ev-panel .row.past{opacity:.45;text-decoration:line-through}
.ev-panel:not(.ev-mirror) .row.past{display:none}
.ev-panel .row.tgt{background:rgba(255,196,0,.14)}
.ev-panel .foot{margin-top:6px;color:var(--muted);font-size:11.5px}
.ev-panel.ev-mirror{position:static;z-index:auto;display:block;width:auto;max-height:none;padding:10px 0 0;background:none}
.ev-race{line-height:1.4}
.ev-race>div:first-child{font:600 20px/1.1 var(--f-display)!important;padding:3px 0 4px}
.ev-race b{color:var(--sign)}
.ev-arrow{position:absolute;left:0;top:0;pointer-events:none;font:600 15px/1 var(--f-display);color:var(--paper);white-space:nowrap;display:none;z-index:4}
.ev-arrow .tag{display:inline-block;padding:5px 8px 3px;background:var(--plate);border-radius:var(--r-sm)}
.ev-arrow .tag::before{content:"";display:inline-block;width:8px;height:8px;margin:0 7px 2px 0;background:var(--sign)}
.ev-arrow.ping .tag::before{background:#3fd8ff}
.ev-arrow.hotspot .tag::before{background:#ff5ad8}
.ev-arrow.quest .tag::before{background:var(--good)}
.ev-arrow .arr{display:inline-block;width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:16px solid var(--sign);margin-right:6px;vertical-align:middle}
.ev-arrow.ping .arr{border-bottom-color:#3fd8ff}
.ev-arrow.hotspot .arr{border-bottom-color:#ff5ad8}
.ev-arrow.quest .arr{border-bottom-color:var(--good)}
`;

export interface ArrowTarget {
  key: string;
  x: number;
  y: number;
  z: number;
  label: string;
  kind: "event" | "ping" | "hotspot" | "quest";
}

const MEASURE_MS = 250;

export class EventsUi {
  readonly panel: HTMLDivElement;
  private body: HTMLDivElement;
  private arrow: HTMLDivElement;
  private arr: HTMLSpanElement;
  private tag: HTMLSpanElement;
  private html = "";
  private v = new THREE.Vector3();
  private plates = new PlateBoxes();
  private spot: Spot = { x: 0, y: 0 };
  private lastSpot: Spot = { x: 0, y: 0 };
  private shown = false;
  private size = { w: 160, h: 0, parentW: 0, parentH: 0 };
  private measuredAt = -Infinity;
  open = false;
  mirror: HTMLElement | null = null;

  constructor(private parent: HTMLElement) {
    if (!document.getElementById("ev-css")) {
      const st = document.createElement("style");
      st.id = "ev-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.panel = document.createElement("div");
    this.panel.className = "panel ev-panel";
    const x = document.createElement("button");
    x.type = "button";
    x.className = "ev-x";
    x.setAttribute("aria-label", "Close today's list");
    x.innerHTML = "<kbd>Esc</kbd>×";
    x.addEventListener("click", () => {
      x.blur();
      this.close();
    });
    this.body = document.createElement("div");
    this.panel.append(x, this.body);
    this.arrow = document.createElement("div");
    this.arrow.className = "ev-arrow";
    this.arr = document.createElement("span");
    this.arr.className = "arr";
    this.tag = document.createElement("span");
    this.tag.className = "tag";
    this.arrow.append(this.arr, this.tag);
    parent.append(this.panel, this.arrow);
  }

  toggle(): void {
    this.open = !this.open;
    this.panel.classList.toggle("show", this.open);
  }

  close(): boolean {
    if (!this.open) return false;
    this.toggle();
    return true;
  }

  setVisible(on: boolean): void {
    this.panel.style.visibility = on ? "" : "hidden";
    if (!on) this.arrow.style.display = "none";
  }

  renderPanel(day: number, now: number, plan: Happening[], forecast: string, extra: string[], targetKey: string | null, wday = day): void {
    if (!this.open && !this.mirror) return;
    const rows = plan
      .filter((h) => !h.surprise || now >= h.start)
      .map((h) => {
        const cls = now >= h.end ? "past" : now >= h.start ? "now" : "";
        return `<div class="row ${cls}${targetKey === h.id ? " tgt" : ""}"><span class="t">${mmToClock(h.start)}–${mmToClock(h.end)}</span><span>${escapeHtml(stripEmoji(h.title))} <small>${escapeHtml(h.place)}</small>${cls === "now" ? " · NOW" : ""}</span></div>`;
      })
      .join("");
    const html = keyText(
      onTouch(
        `<h3>Today in Levi · ${weekdayName(wday)}, Day ${day}</h3>${rows}${extra.map((e) => `<div class="foot">${escapeHtml(e)}</div>`).join("")}<div class="foot">${escapeHtml(forecast)}</div><div class="foot">E at a happening: join in · M: map, arrow target, "meet here" ping</div>`,
      ),
    );
    if (html !== this.html) {
      this.html = html;
      this.body.innerHTML = html;
    }
    if (this.mirror && this.mirror.innerHTML !== html) this.mirror.innerHTML = html;
  }

  /** Reading a size lays the whole page out, so it is read when the marker changes, and now and then for a late font or a turned phone. */
  private measure(): void {
    const now = performance.now();
    if (now - this.measuredAt < MEASURE_MS) return;
    this.measuredAt = now;
    this.size.w = this.arrow.offsetWidth || 160;
    this.size.h = this.arrow.offsetHeight;
    this.size.parentW = this.parent.clientWidth;
    this.size.parentH = this.parent.clientHeight;
  }

  updateArrow(t: ArrowTarget | null, camera: THREE.Camera, px: number, pz: number, alpha = 1): void {
    this.arrow.style.opacity = alpha >= 0.99 ? "" : alpha.toFixed(2);
    if (!t) {
      this.arrow.style.display = "none";
      this.shown = false;
      return;
    }
    const d = Math.hypot(t.x - px, t.z - pz);
    const dist = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
    const txt = `${stripEmoji(t.label)} · ${dist}`;
    const kind = `ev-arrow ${t.kind}`;
    if (this.tag.textContent !== txt || this.arrow.className !== kind || this.arrow.style.display !== "block") {
      this.tag.textContent = txt;
      this.arrow.className = kind;
      this.arrow.style.display = "block";
      this.measuredAt = -Infinity;
    }
    const W = innerWidth,
      H = innerHeight;
    const v = this.v.set(t.x, t.y + 6, t.z).project(camera);
    const behind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * W,
      sy = (-v.y * 0.5 + 0.5) * H;
    if (behind) {
      sx = W - sx;
      sy = H - sy;
    }
    const m = 60;
    const onScreen = !behind && sx > m && sx < W - m && sy > m && sy < H - m;
    let ang = 0;
    if (!onScreen) {
      const cx = W / 2,
        cy = H / 2;
      let dx = sx - cx,
        dy = sy - cy;
      if (behind && Math.abs(dy) < 1) dy = 1;
      const k = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - m) / Math.max(1e-3, Math.abs(dy)));
      dx *= k;
      dy *= k;
      sx = cx + dx;
      sy = cy + dy;
      ang = Math.atan2(dy, dx) + Math.PI / 2;
    }
    const arr = onScreen ? "none" : "inline-block";
    if (this.arr.style.display !== arr) {
      this.arr.style.display = arr;
      this.measuredAt = -Infinity;
    }
    this.arr.style.transform = `rotate(${ang.toFixed(2)}rad)`;
    this.measure();
    const { w, h } = this.size;
    const spot = this.spot;
    spot.x = Math.max(6, Math.min(W - w - 6, sx - w / 2));
    spot.y = sy - 12;
    this.plates.update(this.parent);
    if (this.plates.boxes.n) {
      const maxX = this.size.parentW - w - 6;
      const maxY = this.size.parentH - h - 6;
      spot.x = Math.max(6, Math.min(maxX, spot.x - this.plates.left));
      spot.y -= this.plates.top;
      clearSpot(spot, w, h, this.plates.boxes, maxX, maxY, this.shown ? this.lastSpot : null);
      this.lastSpot.x = spot.x;
      this.lastSpot.y = spot.y;
      this.shown = true;
    }
    this.arrow.style.transform = `translate(${spot.x.toFixed(0)}px, ${spot.y.toFixed(0)}px)`;
  }
}
