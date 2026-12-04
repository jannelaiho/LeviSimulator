/** HUD for happenings: the "Today in Levi" panel (J) and the edge arrow pointing at the target. */
import * as THREE from "three";
import { escapeHtml } from "../ui/hud";
import { mmToClock, weekdayName, type Happening } from "./schedule";

const CSS = `
.ev-panel{position:absolute;left:14px;top:150px;width:300px;max-height:56vh;overflow:auto;font-size:12px;line-height:1.35;padding:10px 12px;display:none}
.ev-panel.show{display:block}
.ev-panel h3{margin:0 0 6px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#ffd76a}
.ev-panel .row{display:flex;gap:6px;padding:2px 0;opacity:.85}
.ev-panel .row .t{width:78px;flex:none;color:#9fb3d8;font-variant-numeric:tabular-nums}
.ev-panel .row.now{opacity:1;color:#fff;font-weight:600}
.ev-panel .row.now .t{color:#7dff9a}
.ev-panel .row.past{opacity:.4;text-decoration:line-through}
.ev-panel .row.tgt{background:rgba(255,210,26,.12);border-radius:4px}
.ev-panel .foot{margin-top:6px;color:#9fb3d8;font-size:11px}
.ev-panel.ev-mirror{position:static;display:block;width:auto;max-height:none;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04)}
.ev-arrow{position:absolute;left:0;top:0;pointer-events:none;font:600 12px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;white-space:nowrap;display:none;z-index:4}
.ev-arrow .tag{display:inline-block;padding:3px 8px;border-radius:10px;background:rgba(10,16,30,.7);border:1px solid rgba(255,210,26,.6)}
.ev-arrow.ping .tag{border-color:rgba(63,216,255,.8)}
.ev-arrow.hotspot .tag{border-color:rgba(255,90,216,.8)}
.ev-arrow .arr{display:inline-block;width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:16px solid #ffd21a;filter:drop-shadow(0 1px 2px #000);margin-right:6px;vertical-align:middle}
.ev-arrow.ping .arr{border-bottom-color:#3fd8ff}
.ev-arrow.hotspot .arr{border-bottom-color:#ff5ad8}
.ev-arrow.quest .tag{border-color:rgba(125,255,106,.85)}
.ev-arrow.quest .arr{border-bottom-color:#7dff6a}
`;

export interface ArrowTarget {
  key: string;
  x: number;
  y: number;
  z: number;
  label: string;
  kind: "event" | "ping" | "hotspot" | "quest";
}

export class EventsUi {
  readonly panel: HTMLDivElement;
  private arrow: HTMLDivElement;
  private arr: HTMLSpanElement;
  private tag: HTMLSpanElement;
  private html = "";
  private v = new THREE.Vector3();
  open = false;
  /** extra element showing the same schedule (the trail map's side panel), rendered even when the HUD panel is closed */
  mirror: HTMLElement | null = null;

  constructor(parent: HTMLElement) {
    if (!document.getElementById("ev-css")) {
      const st = document.createElement("style");
      st.id = "ev-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.panel = document.createElement("div");
    this.panel.className = "panel ev-panel";
    this.arrow = document.createElement("div");
    this.arrow.className = "ev-arrow";
    this.arr = document.createElement("span");
    this.arr.className = "arr";
    this.tag = document.createElement("span");
    this.tag.className = "tag";
    this.arrow.append(this.arr, this.tag);
    parent.append(this.panel, this.arrow);
    try {
      this.open = localStorage.getItem("levisim.events.panel") === "1";
    } catch {
      /* ignore */
    }
    this.panel.classList.toggle("show", this.open);
  }

  toggle(): void {
    this.open = !this.open;
    this.panel.classList.toggle("show", this.open);
    try {
      localStorage.setItem("levisim.events.panel", this.open ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  setVisible(on: boolean): void {
    this.panel.style.visibility = on ? "" : "hidden";
    if (!on) this.arrow.style.display = "none";
  }

  renderPanel(day: number, now: number, plan: Happening[], forecast: string, extra: string[], targetKey: string | null): void {
    if (!this.open && !this.mirror) return;
    const rows = plan
      .filter((h) => !h.surprise || now >= h.start)
      .map((h) => {
        const cls = now >= h.end ? "past" : now >= h.start ? "now" : "";
        return `<div class="row ${cls}${targetKey === h.id ? " tgt" : ""}"><span class="t">${mmToClock(h.start)}–${mmToClock(h.end)}</span><span>${h.icon} ${escapeHtml(h.title)} <small>${escapeHtml(h.place)}</small>${cls === "now" ? " · NOW" : ""}</span></div>`;
      })
      .join("");
    const html = `<h3>📣 Today in Levi · ${weekdayName(day)}, Day ${day}</h3>${rows}${extra.map((e) => `<div class="foot">${escapeHtml(e)}</div>`).join("")}<div class="foot">${escapeHtml(forecast)}</div><div class="foot">E at a happening: join in · M: map, arrow target, "meet here" ping</div>`;
    if (html !== this.html) {
      this.html = html;
      this.panel.innerHTML = html;
    }
    if (this.mirror && this.mirror.innerHTML !== html) this.mirror.innerHTML = html;
  }

  /** Point at a target: label over it when on screen, arrow at the screen edge when not. */
  updateArrow(t: ArrowTarget | null, camera: THREE.Camera, px: number, pz: number): void {
    if (!t) {
      this.arrow.style.display = "none";
      return;
    }
    const d = Math.hypot(t.x - px, t.z - pz);
    const dist = d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
    const txt = `${t.label} · ${dist}`;
    if (this.tag.textContent !== txt) this.tag.textContent = txt;
    this.arrow.className = `ev-arrow ${t.kind}`;
    this.arrow.style.display = "block";
    const W = innerWidth, H = innerHeight;
    const v = this.v.set(t.x, t.y + 6, t.z).project(camera);
    const behind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    if (behind) {
      sx = W - sx;
      sy = H - sy;
    }
    const m = 60;
    const onScreen = !behind && sx > m && sx < W - m && sy > m && sy < H - m;
    let ang = 0;
    if (!onScreen) {
      const cx = W / 2, cy = H / 2;
      let dx = sx - cx, dy = sy - cy;
      if (behind && Math.abs(dy) < 1) dy = 1;
      const k = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - m) / Math.max(1e-3, Math.abs(dy)));
      dx *= k;
      dy *= k;
      sx = cx + dx;
      sy = cy + dy;
      ang = Math.atan2(dy, dx) + Math.PI / 2;
    }
    this.arr.style.display = onScreen ? "none" : "inline-block";
    this.arr.style.transform = `rotate(${ang.toFixed(2)}rad)`;
    const w = this.arrow.offsetWidth || 160;
    const left = Math.max(6, Math.min(W - w - 6, sx - w / 2));
    this.arrow.style.transform = `translate(${left.toFixed(0)}px, ${(sy - 12).toFixed(0)}px)`;
  }
}
