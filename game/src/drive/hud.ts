import { Readable } from "../ui/countTo";
import { keyText, withKeyLayout } from "../ui/keyLayout";
import type { SimState } from "../sim";
import { driveOf, currentVehicle, licenceBanned, VEHICLE_SPECS, visibilityLoss } from "../sim/vehicle";
import { reopens } from "../sim/rep";
import { day } from "../sim/state";
import { carTraits } from "../sim/snowCar";
import { setHTML, setText } from "../ui/setHtml";
import { interestStars } from "../ui/policeInterest";

const CSS = `
.drv-panel{position:absolute;left:16px;bottom:16px;min-width:190px;padding:10px 14px 12px;text-align:left;display:none}
.drv-controls{position:absolute;right:16px;top:32%;transform:translateY(-50%);padding:9px 11px;color:var(--paper);background:rgba(35,42,51,.48);border:1px solid rgba(255,255,255,.16);border-radius:6px;opacity:.68;pointer-events:none;display:none;font:500 12px/1.6 var(--f-body)}
.drv-control-title{font:600 11px/1.2 var(--f-display);color:var(--muted);margin-bottom:5px}
.drv-control-row{display:flex;align-items:center;gap:7px;white-space:nowrap}
.drv-control-row kbd{min-width:27px;padding:1px 4px 0;box-sizing:border-box;text-align:center;background:rgba(255,255,255,.12);border-radius:3px;color:var(--paper);font:600 11px/1.5 var(--f-display)}
html.touch .drv-controls{display:none!important}
html.phone .drv-panel{min-width:0}
html.phone .drv-panel.still:not(:has(.drv-name.show)),html.phone .drv-panel.forward .drv-gear,html.phone .drv-panel.whole .drv-dmg{display:none!important}
.drv-speed{font:300 36px/1 var(--f-display);font-variant-numeric:tabular-nums;padding-top:4px}
.drv-speed small{font:600 14px var(--f-display);color:var(--muted);margin-left:4px}
.drv-name{font:600 12px/1 var(--f-display);color:var(--muted);margin-top:6px}
.drv-gear{display:inline-block;margin-right:10px;padding:5px 6px 0;min-width:26px;box-sizing:border-box;text-align:center;background:var(--sign);color:var(--ink);font:600 26px/1 var(--f-display);vertical-align:6px}
.drv-dmg{height:4px;background:var(--rule);margin-top:8px;overflow:hidden}
.drv-dmg>div{height:100%;background:var(--bad)}
.drv-tag{font:600 13px/1 var(--f-display);margin-top:6px;color:var(--sign)}
.drv-heat{position:absolute;left:264px;top:16px;padding:7px 10px 5px;font:600 15px/1 var(--f-display);color:var(--paper);display:none}
html:not(.touch) .drv-heat{left:328px}
.drv-police{position:absolute;left:50%;top:78px;transform:translateX(-50%);padding:9px 18px 6px;font:600 26px/1 var(--f-display);display:none;animation:drvflash .5s steps(2,jump-none) infinite}
@keyframes drvflash{0%{background:#1f4fd8;color:#fff}100%{background:#e0202c;color:#fff}}
.drv-fade{position:fixed;inset:0;background:#000;opacity:0;visibility:hidden;pointer-events:none;z-index:50;transition:none}
.drv-ring{position:absolute;left:50%;bottom:132px;transform:translateX(-50%);display:none;text-align:center;font:600 14px/1 var(--f-display);color:var(--paper);text-shadow:var(--outline)}
.drv-ring svg{display:block;margin:0 auto 4px}
.drv-vig{position:fixed;inset:0;pointer-events:none;opacity:0;visibility:hidden}
.drv-screen{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none}
`;

export class DriveHud {
  private panel: HTMLDivElement;
  private controls: HTMLDivElement;
  private speed: HTMLDivElement;
  private name: HTMLDivElement;
  private dmg: HTMLDivElement;
  private tag: HTMLDivElement;
  private heat: HTMLDivElement;
  private police: HTMLDivElement;
  private fade: HTMLDivElement;
  private last = "";
  private ring!: HTMLDivElement;
  private ringArc!: SVGCircleElement;
  private ringLabel!: HTMLSpanElement;
  private vig!: HTMLDivElement;
  screen!: HTMLCanvasElement;
  private sctx!: CanvasRenderingContext2D;
  private snowTex: HTMLCanvasElement | null = null;
  private frostTex: HTMLCanvasElement | null = null;
  private frostLayer: HTMLCanvasElement | null = null;
  private controlFlags = -1;

  constructor(root: HTMLElement) {
    if (!document.getElementById("drive-css")) {
      const st = document.createElement("style");
      st.id = "drive-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    const mk = (cls: string, parent: HTMLElement = root) => {
      const e = document.createElement("div");
      e.className = cls;
      parent.append(e);
      return e;
    };
    this.panel = mk("panel drv-panel");
    this.controls = mk("drv-controls");
    this.controls.setAttribute("aria-label", "In-car controls");
    this.speed = mk("drv-speed", this.panel);
    this.name = mk("drv-name", this.panel);
    const d = mk("drv-dmg", this.panel);
    this.dmg = mk("", d);
    this.tag = mk("drv-tag", this.panel);
    this.heat = mk("panel drv-heat");
    this.police = mk("panel drv-police");
    this.police.textContent = "POLIISI — PULL OVER";
    this.fade = document.createElement("div");
    this.fade.className = "drv-fade screen-fade";
    document.body.append(this.fade);
    this.ring = mk("drv-ring");
    this.ring.innerHTML = `<svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="26" fill="#232a33e6" stroke="#ffffff2e" stroke-width="6"/><circle class="arc" cx="32" cy="32" r="26" fill="none" stroke="#a6d0ec" stroke-width="6" stroke-linecap="butt" transform="rotate(-90 32 32)" stroke-dasharray="163.4" stroke-dashoffset="163.4"/></svg><span></span>`;
    this.ringArc = this.ring.querySelector(".arc")!;
    this.ringLabel = this.ring.querySelector("span")!;
    this.vig = document.createElement("div");
    this.vig.className = "drv-vig";
    this.vig.style.background = "radial-gradient(ellipse at center, rgba(240,246,255,0.15) 25%, rgba(240,246,255,0.92) 78%)";
    this.screen = document.createElement("canvas");
    this.screen.className = "drv-screen";
    this.screen.width = 640;
    this.screen.height = 360;
    this.sctx = this.screen.getContext("2d")!;
    root.parentElement?.insertBefore(this.vig, root);
    root.parentElement?.insertBefore(this.screen, root);
    withKeyLayout(() => (this.controlFlags = -1));
  }

  setBrush(progress: number | null, label = ""): void {
    if (progress === null) {
      if (this.ring.style.display !== "none") this.ring.style.display = "none";
      return;
    }
    this.ring.style.display = "block";
    this.ringArc.setAttribute("stroke-dashoffset", (163.4 * (1 - Math.max(0, Math.min(1, progress)))).toFixed(1));
    if (this.ringLabel.textContent !== label) this.ringLabel.textContent = label;
  }

  private banKey = -1;
  private banLine = "";
  private banText(s: SimState, until: number): string {
    const key = until + day(s);
    if (key !== this.banKey) {
      this.banKey = key;
      this.banLine = `No licence until ${reopens(s, until)}`;
    }
    return this.banLine;
  }

  private wiperPhase = 0;
  private lastT = 0;
  private setVig(o: string): void {
    this.vig.style.opacity = o;
    this.vig.style.visibility = o === "0" ? "hidden" : "visible";
  }
  setVisibility(active: boolean, hood: boolean, screen: number, frost: number, time: number, turbo = 0, onGlass = false): void {
    this.wiperPhase += Math.max(0, Math.min(0.1, time - this.lastT)) * (3.2 + 7 * turbo);
    this.lastT = time;
    if (!active || (screen < 0.03 && frost < 0.03)) {
      this.setVig("0");
      this.screen.style.display = "none";
      return;
    }
    if (!hood) {
      this.screen.style.display = "none";
      this.setVig(Math.min(0.95, Math.max(screen, frost * 0.8)).toFixed(2));
      return;
    }
    this.setVig("0");
    this.screen.style.display = onGlass ? "none" : "block";
    const g = this.sctx;
    const W = 640,
      H = 360;
    g.clearRect(0, 0, W, H);
    if (screen > 0.03) {
      g.globalAlpha = Math.min(1, 0.55 + screen * 0.45);
      g.drawImage(this.snow(), 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "destination-out";
      const r = H * (0.3 + 0.5 * (1 - screen));
      for (const px of [W * 0.3, W * 0.68]) {
        g.beginPath();
        g.moveTo(px, H + 10);
        g.arc(px, H + 10, r, Math.PI * 1.08, Math.PI * 1.92);
        g.closePath();
        g.fill();
      }
      g.globalCompositeOperation = "source-over";
      const a = Math.PI * (1.12 + 0.38 * (0.5 + 0.5 * Math.sin(this.wiperPhase)));
      g.strokeStyle = "#111";
      g.lineWidth = 5;
      for (const px of [W * 0.3, W * 0.68]) {
        g.beginPath();
        g.moveTo(px, H + 10);
        g.lineTo(px + Math.cos(a) * r, H + 10 + Math.sin(a) * r);
        g.stroke();
      }
    }
    if (frost > 0.03) {
      const fc = (this.frostLayer ??= document.createElement("canvas"));
      fc.width = W;
      fc.height = H;
      const f = fc.getContext("2d")!;
      f.drawImage(this.frost(), 0, 0);
      f.globalCompositeOperation = "destination-out";
      const k = 1 - frost;
      f.beginPath();
      f.ellipse(W / 2, H, W * (0.1 + 0.5 * k), H * (0.1 + 0.8 * k), 0, Math.PI, Math.PI * 2);
      f.fill();
      g.globalAlpha = Math.min(0.92, frost);
      g.drawImage(fc, 0, 0);
      g.globalAlpha = 1;
    }
  }

  private snow(): HTMLCanvasElement {
    if (this.snowTex) return this.snowTex;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(236,242,250,0.93)";
    g.fillRect(0, 0, 640, 360);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * 640,
        y = Math.random() * 360,
        r = 2 + Math.random() * 14;
      g.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.6)" : "rgba(190,205,225,0.35)";
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return (this.snowTex = c);
  }

  private frost(): HTMLCanvasElement {
    if (this.frostTex) return this.frostTex;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(200,225,245,0.75)";
    g.fillRect(0, 0, 640, 360);
    g.strokeStyle = "rgba(255,255,255,0.55)";
    for (let i = 0; i < 260; i++) {
      let x = Math.random() * 640,
        y = Math.random() * 360,
        a = Math.random() * Math.PI * 2;
      g.lineWidth = 0.5 + Math.random() * 1.5;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        a += (Math.random() - 0.5) * 1.2;
        x += Math.cos(a) * 9;
        y += Math.sin(a) * 9;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    return (this.frostTex = c);
  }

  setFade(v: number): void {
    const s = v <= 0.001 ? "0" : v.toFixed(2);
    if (this.fade.style.opacity !== s) {
      this.fade.style.opacity = s;
      this.fade.style.visibility = s === "0" ? "hidden" : "visible";
    }
  }

  private look(still: boolean, forward: boolean, whole: boolean): void {
    this.panel.classList.toggle("still", still);
    this.panel.classList.toggle("forward", forward);
    this.panel.classList.toggle("whole", whole);
  }

  private kmh = new Readable();
  private nameFor = -1;
  private nameUntil = 0;
  update(s: SimState): void {
    const d = driveOf(s);
    const v = s.player.mode === "drive" ? currentVehicle(s) : null;
    // the name plate (which car, whose taxi) only shows for a few seconds after you get in
    {
      const cur = s.player.mode === "drive" ? (v ? v.id : -2) : -1;
      const now = performance.now();
      if (cur !== this.nameFor) {
        this.nameFor = cur;
        this.nameUntil = cur === -1 ? 0 : now + 4500;
      }
      this.name.classList.toggle("show", now < this.nameUntil);
    }
    let key = "";
    if (v) {
      const kmh = this.kmh.value(Math.round(Math.abs(v.speed) * 3.6), performance.now());
      const gear = v.speed < -0.3 ? "R" : kmh === 0 ? "N" : "D";
      const tags: string[] = [];
      if (v.damage >= 100) tags.push("WRECKED");
      else if (v.damage >= 50) tags.push("Engine smoking");
      if (v.stuckT > 1.5) tags.push("Stuck in snow");
      if (s.stats.intox > 15 && VEHICLE_SPECS[v.kind].licence) tags.push("Rattijuoppo!");
      key = `${kmh}|${gear}|${v.name}|${Math.round(Math.min(100, v.damage))}|${tags.join(",")}`;
      if (key !== this.last) {
        setHTML(this.speed, `<span class="drv-gear">${gear}</span>${kmh}<small>km/h</small>`);
        const tr = carTraits(v);
        setText(this.name, tr ? `${v.name} · ${tr.tag}` : v.name);
        this.dmg.style.width = `${Math.min(100, v.damage)}%`;
        setText(this.tag, tags.join(" · "));
        this.look(kmh === 0 && !tags.length, gear !== "R", v.damage < 1);
      }
      this.panel.style.display = "block";
    } else if (s.player.mode === "drive" && d.ride) {
      const kmh = this.kmh.value(Math.round(Math.abs(d.ride.speed) * 3.6), performance.now());
      key = `ride|${kmh}|${d.ride.nick}|${d.ride.kind}|${d.ride.seat}`;
      if (key !== this.last) {
        setHTML(this.speed, `${kmh}<small>km/h</small>`);
        setText(this.name, `Passenger · ${d.ride.nick} drives`);
        this.dmg.style.width = "0%";
        const behind = d.ride.kind === "snowmobile";
        setText(this.tag, behind ? "On the back" : d.ride.seat === 1 ? "Front seat" : "Back seat");
        this.look(kmh === 0, true, true);
      }
      this.panel.style.display = "block";
    } else if (s.player.mode === "drive" && d.taxi?.phase === "riding") {
      key = "taxi";
      if (key !== this.last) {
        setHTML(this.speed, `Taxi`);
        setText(this.name, `→ ${d.taxi.dest.name}`);
        this.dmg.style.width = "0%";
        setText(this.tag, `€${d.taxi.fee}`);
        this.look(false, true, true);
      }
      this.panel.style.display = "block";
    } else this.panel.style.display = "none";
    this.last = key;

    let controlFlags = 0;
    if (v && !document.documentElement.classList.contains("touch")) {
      controlFlags = 1;
      if (VEHICLE_SPECS[v.kind].enclosed) controlFlags |= 2 | 8;
      if (visibilityLoss(v) > 0.05) controlFlags |= 4;
    }
    if (controlFlags !== this.controlFlags) {
      this.controlFlags = controlFlags;
      this.controls.style.display = controlFlags & 1 ? "block" : "none";
      if (controlFlags & 1) {
        const rows = [
          `<div class="drv-control-row"><kbd>W/S</kbd><span>Drive / reverse</span></div>`,
          `<div class="drv-control-row"><kbd>A/D</kbd><span>Steer</span></div>`,
          `<div class="drv-control-row"><kbd>Space</kbd><span>Handbrake</span></div>`,
          `<div class="drv-control-row"><kbd>Q</kbd><span>${controlFlags & 4 ? "Horn / hold: wipers" : "Horn"}</span></div>`,
          `<div class="drv-control-row"><kbd>E</kbd><span>Get out</span></div>`,
        ];
        if (controlFlags & 2) rows.push(`<div class="drv-control-row"><kbd>K</kbd><span>Radio: low / loud / off</span></div>`);
        if (controlFlags & 8) rows.push(`<div class="drv-control-row"><kbd>V</kbd><span>Hood view</span></div>`);
        this.controls.innerHTML = keyText(`<div class="drv-control-title">Controls</div>${rows.join("")}`);
      }
    }

    const stars = interestStars(s);
    const ban = !!v && VEHICLE_SPECS[v.kind].licence && licenceBanned(s);
    if (stars > 0 || ban || d.chaser) {
      this.heat.style.display = "block";
      const parts: string[] = [];
      if (stars > 0) parts.push(`Poliisi interest ${"★".repeat(stars)}${"☆".repeat(5 - stars)}`);
      if (ban) parts.push(this.banText(s, d.licenceUntil!));
      if (d.chaser) parts.push("Ski owner chasing you!");
      const t = parts.join(" · ");
      if (this.heat.textContent !== t) this.heat.textContent = t;
    } else this.heat.style.display = "none";

    this.police.style.display = d.police && d.police.phase === "chase" ? "block" : "none";
    let f = 0;
    const t = d.taxi;
    if (t && t.phase === "riding" && !t.arrive) f = t.t < 1 ? 0 : t.t < 2 ? t.t - 1 : t.t < 3 ? 3 - t.t : 0;
    this.setFade(f);
  }
}
