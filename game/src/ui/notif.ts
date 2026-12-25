import type { SimState } from "../sim/types";
import { audio } from "../audio";
import { keyText } from "./keyLayout";
import { addSettingSelect } from "./audioSettings";
import { iconHtml } from "../player/phoneIcons";
import { enqueue, type NotifAlert, type NotifItem, pickBanner, takeBanner } from "./notifQueue";
import { compassWord } from "./alertDirection";
import { AlertHold } from "./alertHold";

export type NotifApp = "feed" | "scores" | "calls" | (string & {});
export interface NotifIn {
  app: NotifApp;
  key: string;
  text: string;
  many?: (n: number) => string;
  item?: number | string;
  icon?: string;
  prio?: number;
  drops?: string;
  alert?: NotifAlert;
}
type Item = NotifItem;
export type NotifMode = "on" | "badges" | "off";

export const BATCH_MS = 20_000;
export const BANNER_GAP_MS = 15_000;
export const BANNER_MS = 4_000;
export const ALERT_MS = 7_000;
export const MAX_WAIT_MS = 120_000;
export const GATHER_MS = 1_500;
export const LIST_MAX = 10;
export const COOLDOWN: Record<string, number> = {
  "feed.post": 45_000,
  "feed.like": 30_000,
  "feed.comment": 30_000,
  "feed.milestone": 0,
  scores: 60_000,
  calls: 0,
};

const APP_ICON: Record<string, string> = { feed: "selfie", scores: "scores", calls: "friends" };
APP_ICON.guide = "guide";
APP_ICON.maps = "maps";
const APP_TILE: Record<string, RegExp> = { feed: /Frostagram/i, scores: /Kunniataulu/i, calls: /WhatsSnow/i };
APP_TILE.guide = /Visit Sirkka/i;
APP_TILE.maps = /Moogle Maps/i;
const MODE_KEY = "levi.notif.mode";

const CSS = `
.nt-ban{position:relative;display:flex;align-items:center;gap:9px;margin-top:6px;width:max-content;max-width:min(340px,calc(100vw - 32px));min-height:44px;box-sizing:border-box;
  padding:7px 12px 7px 8px;border-radius:var(--r);background:var(--plate-solid);color:var(--paper);font:500 13.5px/1.25 var(--f-body);
  pointer-events:auto;cursor:pointer;transform:translateX(-12px);opacity:0;transition:transform .25s ease-out,opacity .25s;box-shadow:0 3px 10px #0005}
.nt-ban.show{transform:none;opacity:1}
.nt-ban .ic{width:28px;height:28px;flex:none}
.nt-ban .tx{display:flex;flex-direction:column;min-width:0}
.nt-ban .tx b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nt-ban .tx small{font:600 11px/1 var(--f-display);color:var(--muted);margin-top:3px}
.nt-ban kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid currentColor;border-radius:3px}
html.touch .nt-ban{position:fixed;top:max(8px,calc(var(--clock-b,0px) + 6px));left:50%;margin:0;transform:translate(-50%,-12px);z-index:71}
html.touch .nt-ban.show{transform:translate(-50%,0)}
.nt-ban.nt-alert{position:fixed;top:max(14px,calc(var(--clock-b,0px) + 6px));left:50%;margin:0;width:min(420px,calc(100vw - 24px));max-width:none;min-height:0;padding:10px 14px 10px 12px;gap:12px;border-left-width:5px;
  transform:translate(-50%,-14px);z-index:71}
.nt-ban.nt-alert.show{transform:translate(-50%,0)}
/* the smallest phones: between the map and the Menu button, and beside a running clock (.clock-plate in style.css) */
@media (max-width:620px){
html.phone .nt-ban{top:8px}
html.phone .nt-ban.nt-alert{left:calc(50% + 6px);width:calc(100vw - 220px)}
html.phone:has(.clock-plate.on:not(.off)) .nt-ban.nt-alert{left:calc(50% - 47px);width:calc(100vw - 326px)}
}
.nt-alert .ic{width:34px;height:34px}
.nt-alert .tx b{font:700 17px/1.15 var(--f-display);white-space:normal}
.nt-alert .tx span.ln{font:500 13.5px/1.3 var(--f-body);margin-top:3px;opacity:.92}
.nt-alert .tx small{margin-top:5px}
.nt-chip{display:flex;width:max-content;margin-top:6px;padding:4px 7px;border-radius:var(--r-sm);background:var(--plate-solid);color:var(--paper);font:600 12px/1 var(--f-display);align-items:center;gap:5px;pointer-events:none}
.nt-chip b{display:inline-block;min-width:14px;padding:2px 3px 1px;background:#e8452c;color:#fff;text-align:center}
.nt-chip kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid currentColor;border-radius:3px}
html.touch .nt-chip{display:none!important}
.nt-badge{position:absolute;top:-5px;left:-5px;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background:#e8452c;color:#fff;
  font:600 12px/18px var(--f-display);text-align:center;pointer-events:none;box-shadow:0 0 0 2px #1b2027;z-index:2}
.ph .ph-home .ph-app>.nt-badge{left:calc(50% - 37px);top:1px}
.ph .ph-home.many .ph-app>.nt-badge{left:calc(50% - 33px);top:-3px}
.nt-list{display:flex;flex-direction:column;gap:2px;margin:6px 6px 0;max-height:34%;overflow:auto;flex:none}
.nt-list h5{margin:0 0 2px;font:600 12px/1 var(--f-display);opacity:.7}
.nt-list button{all:unset;cursor:pointer;display:flex;gap:6px;align-items:center;font-size:12.5px;line-height:1.2;padding:3px 4px;background:rgba(28,36,24,.07)}
.nt-list button:hover,.nt-list button:focus-visible{background:rgba(28,36,24,.18)}
.nt-list .ic{width:18px;height:18px}
.nt-list button span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nt-list button small{opacity:.6;font-size:11px;white-space:nowrap}
`;

export interface NotifierOptions {
  hudRoot: HTMLElement;
  open: (app: NotifApp, item?: number | string) => void;
  phoneOpen: () => boolean;
  covered: () => boolean;
}

const isOver = (a?: NotifAlert): boolean => !!a && (a.over ? a.over() : !a.still());

let inst: Notifier | null = null;

export function notify(n: NotifIn): boolean {
  return inst ? inst.push(n) : false;
}

/** Takes an app's news back when it is settled without the phone. */
export function clearNews(app: NotifApp): void {
  inst?.clear(app);
}

export class Notifier {
  mode: NotifMode = loadMode();
  dnd: () => boolean = () => false;
  holdAlerts: () => boolean = () => false;
  private readonly hold = new AlertHold();
  readonly items: Item[] = [];
  private queue = new Map<string, Item>();
  private seq = 0;
  private lastBanner = -1e9;
  private lastKey = new Map<string, number>();
  private shown: { it: Item; until: number } | null = null;
  private ban: HTMLDivElement;
  private chip: HTMLDivElement;
  private t = 0;
  private listed = new Set<number>();
  readonly log: string[] = [];

  constructor(private o: NotifierOptions) {
    inst = this;
    if (!document.getElementById("notif-css")) {
      const st = document.createElement("style");
      st.id = "notif-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.ban = document.createElement("div");
    this.ban.className = "nt-ban";
    this.ban.setAttribute("role", "status");
    this.ban.addEventListener("mousedown", (e) => e.stopPropagation());
    this.ban.addEventListener("click", () => this.openShown());
    this.chip = document.createElement("div");
    this.chip.className = "nt-chip";
    this.chip.style.display = "none";
    addSettingSelect(
      "online",
      "Phone notifications",
      [
        ["on", "On"],
        ["badges", "Badges only"],
        ["off", "Off"],
      ],
      () => this.mode,
      (v) => {
        this.mode = v as NotifMode;
        try {
          localStorage.setItem(MODE_KEY, this.mode);
        } catch {}
        if (this.mode === "off") {
          this.clear();
          this.hold.clear();
        } else if (this.mode === "badges") this.queue.clear();
      },
    );
  }

  push(n: NotifIn): boolean {
    if (this.mode === "off" || !n || !n.text) return false;
    const now = Date.now();
    if (n.alert && (this.racing() || (!n.alert.own && this.holdAlerts()))) {
      this.hold.add(n.app, n.key, n.alert, () => this.push(n));
      return true;
    }
    const last = [...this.items].reverse().find((x) => x.key === n.key && now - x.t < BATCH_MS && !!n.many && !this.listed.has(x.id));
    if (last) {
      last.n++;
      last.t = now;
      last.item = n.item ?? last.item;
      last.text = n.many!(last.n);
    } else {
      this.items.push({
        id: ++this.seq,
        app: n.app,
        key: n.key,
        text: n.text,
        many: n.many,
        n: 1,
        item: n.item,
        icon: n.icon,
        prio: 0,
        alert: n.alert,
        t0: now,
        t: now,
      });
      if (this.items.length > LIST_MAX) this.items.splice(0, this.items.length - LIST_MAX);
    }
    if (this.mode === "on") enqueue(this.queue, n, now, ++this.seq);
    this.t = 1;
    return true;
  }

  unread(app?: NotifApp): number {
    let k = 0;
    for (const x of this.items) if (!app || x.app === app) k += x.n;
    return k;
  }

  newestItem(app: NotifApp): number | string | undefined {
    let newest: Item | undefined;
    for (const x of this.items) if (x.app === app && x.t >= (newest?.t ?? 0)) newest = x;
    return newest?.item;
  }

  clear(app?: NotifApp): void {
    this.hold.forgetTold(app);
    for (let i = this.items.length - 1; i >= 0; i--) if (!app || this.items[i].app === app) this.items.splice(i, 1);
    if (!app) this.queue.clear();
    else for (const [k, q] of this.queue) if (q.app === app) this.queue.delete(k);
    this.t = 1;
  }

  openKey(): boolean {
    if (!this.shown) return false;
    this.openShown();
    return true;
  }

  private openShown(): void {
    const s = this.shown;
    if (!s) return;
    this.hide();
    this.o.open(s.it.app, s.it.item);
  }

  /** The banner goes below a running clock and, on a touch screen, messages below the banner. */
  private stack(): void {
    const clock = document.querySelector(".clock-plate.on:not(.off)");
    this.ban.style.setProperty("--clock-b", `${clock?.getBoundingClientRect().bottom ?? 0}px`);
    if (document.documentElement.classList.contains("touch")) this.o.hudRoot.style.setProperty("--ban-b", `${this.ban.offsetTop + this.ban.offsetHeight}px`);
  }

  private hide(): void {
    this.shown = null;
    this.ban.classList.remove("show");
    setTimeout(() => {
      if (this.shown) return;
      this.ban.remove();
      this.o.hudRoot.style.removeProperty("--ban-b");
    }, 300);
  }

  fillHome(scr: HTMLElement): void {
    if (!this.items.length || this.mode === "off") return;
    const box = document.createElement("div");
    box.className = "nt-list";
    box.innerHTML = `<h5>Notifications</h5>`;
    for (const it of [...this.items].reverse()) {
      const b = document.createElement("button");
      b.innerHTML = `${iconHtml(it.icon ?? APP_ICON[it.app] ?? "selfie", "ic")}<span></span><small></small>`;
      b.querySelector("span")!.textContent = it.text;
      b.querySelector("small")!.textContent = ago(it.t);
      b.onclick = () => this.o.open(it.app, it.item);
      box.append(b);
    }
    const foot = scr.querySelector(".ph-foot");
    if (foot) foot.before(box);
    else scr.append(box);
    for (const it of this.items) this.listed.add(it.id);
  }

  seen(app: NotifApp): void {
    if (this.items.some((x) => x.app === app)) this.clear(app);
  }

  update(dt: number, s: SimState | null, playing: boolean): void {
    const now = Date.now();
    if (this.shown && (now >= this.shown.until || this.o.covered())) this.hide();
    if (this.shown && this.racing()) {
      this.holdBack(this.shown.it);
      this.hide();
    }
    if ((this.t += dt) < 0.25) return;
    this.t = 0;
    if (this.shown) this.stack();
    if (this.listed.size && !document.querySelector(".nt-list")) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        if (!this.listed.has(this.items[i].id)) continue;
        this.hold.forgetToldKey(this.items[i].key);
        this.items.splice(i, 1);
      }
      this.listed.clear();
    }
    if (this.racing())
      for (const [k, q] of this.queue) {
        if (this.holdBack(q)) this.queue.delete(k);
      }
    else if (playing) this.hold.release(now / 1000, this.holdAlerts());
    this.dropOver();
    this.badges(playing);
    if (this.mode !== "on" || !playing || !s) return;
    for (const [k, q] of this.queue) if (now - q.t0 > MAX_WAIT_MS) this.queue.delete(k);
    if (this.shown || !this.queue.size || this.dnd() || now - this.lastBanner < BANNER_GAP_MS || !this.calm(s)) return;
    const pick = pickBanner(this.queue, now, this.lastKey, cooldownOf, GATHER_MS);
    if (!pick) return;
    takeBanner(this.queue, pick);
    this.lastBanner = now;
    this.lastKey.set(pick.key, now);
    this.show(pick, now, s);
  }

  private dropOver(): void {
    for (let i = this.items.length - 1; i >= 0; i--) if (isOver(this.items[i].alert)) this.items.splice(i, 1);
    for (const [k, q] of this.queue) if (q.alert?.still() === false) this.queue.delete(k);
  }

  /** Keeps an alert that was on its way for after the race; it is on the phone's list already. */
  private holdBack(it: Item): boolean {
    if (it.alert) this.hold.add(it.app, it.key, it.alert, () => void enqueue(this.queue, it, Date.now(), ++this.seq), true);
    return !!it.alert;
  }

  private show(it: Item, now: number, s?: SimState): void {
    const touch = document.documentElement.classList.contains("touch");
    const alert = it.alert;
    this.ban.classList.toggle("nt-alert", !!alert);
    const area = it.app === "maps" && (!alert || alert.x !== undefined);
    const hint = touch
      ? it.app === "maps"
        ? area
          ? "Tap to see the search area"
          : "Tap to open the map"
        : "Tap to open"
      : `${it.app === "maps" ? "" : "Phone "}<kbd>${keyText("P")}</kbd> to ${it.app === "maps" ? (area ? "see the search area" : "open the map") : "see it"}`;
    const icon = iconHtml(it.icon ?? APP_ICON[it.app] ?? "selfie", "ic");
    if (alert) {
      this.ban.innerHTML = `${icon}<span class="tx"><b></b><span class="ln"></span><small>${hint}</small></span>`;
      this.ban.querySelector("b")!.textContent = alert.title;
      const way = s && alert.x !== undefined && alert.z !== undefined ? compassWord(alert.x - s.player.x, alert.z - s.player.z) : "";
      this.ban.querySelector(".ln")!.textContent = way ? `${it.text} · ${way}` : it.text;
    } else {
      this.ban.innerHTML = `${icon}<span class="tx"><b></b><small>${hint}</small></span>`;
      this.ban.querySelector("b")!.textContent = it.text;
    }
    // on touch it sits over the touch controls' top row (the menu button): any tap on it must open it
    const tl = this.o.hudRoot.querySelector(".hud-tl");
    (touch || alert ? document.body : (tl ?? this.o.hudRoot)).append(this.ban);
    this.stack();
    requestAnimationFrame(() => this.ban.classList.add("show"));
    this.shown = { it, until: now + (alert ? ALERT_MS : BANNER_MS) };
    this.log.push(alert ? `${alert.title}: ${it.text}` : it.text);
    if (alert) {
      for (const [i, pitch] of [0.55, 0.69, 0.92].entries()) audio.play("beep", null, { bus: "ui", gain: 0.26, pitch, delay: i * 0.13 });
    } else {
      audio.play("beep", null, { bus: "ui", gain: 0.22, pitch: 0.55 });
      audio.play("beep", null, { bus: "ui", gain: 0.18, pitch: 0.55, delay: 0.16 });
    }
  }

  /** On a touch screen a banner would lie over the score panel of a race or match. */
  private racing(): boolean {
    if (!this.o.hudRoot.classList.contains("racing")) return false;
    for (const p of this.o.hudRoot.querySelectorAll<HTMLElement>(".ev-race:not(.board)")) if (p.style.display !== "none") return true;
    return false;
  }

  private calm(s: SimState): boolean {
    if (this.racing() || this.o.phoneOpen() || s.blackout || this.o.covered()) return false;
    if (this.o.hudRoot.classList.contains("pregame")) return false;
    const p = s.player;
    if (p.airTime > 0.05 || p.liftDrop || p.clm) return false;
    if (p.mode === "drive" && Math.max(Math.abs(p.speed), Math.hypot(p.vx, p.vz)) > 6) return false;
    if (p.mode === "crashed") return false;
    const b = s.brawl;
    if (b && (b.heat > 0.5 || b.policeComing || b.downT > 0 || b.swing)) return false;
    if (
      [...document.querySelectorAll<HTMLElement>(".mg, .kar, .bg-hud, .so-line")].some((e) => e.offsetParent !== null && getComputedStyle(e).display !== "none")
    )
      return false;
    return true;
  }

  private badges(playing: boolean): void {
    const n = playing && this.mode !== "off" ? this.unread() : 0;
    const touch = document.documentElement.classList.contains("touch");
    const show = n > 0 && !touch && !this.o.phoneOpen();
    this.chip.style.display = show ? "" : "none";
    if (show) {
      const tl = this.o.hudRoot.querySelector(".hud-tl");
      if (tl && this.chip.parentElement !== tl) tl.append(this.chip);
      const html = `Phone <b>${n > 9 ? "9+" : n}</b> · <kbd>${keyText("P")}</kbd>`;
      if (this.chip.innerHTML !== html) this.chip.innerHTML = html;
    }
    const ph = document.querySelector<HTMLElement>(".tc-ph");
    if (ph) badge(ph, n);
    for (const t of document.querySelectorAll<HTMLElement>(".ph-home .ph-app")) {
      const name = t.querySelector("b")?.textContent ?? "";
      const app = Object.keys(APP_TILE).find((a) => APP_TILE[a].test(name));
      badge(t, app && this.mode !== "off" ? this.unread(app) : 0);
    }
  }
}

function badge(el: HTMLElement, n: number): void {
  let b = el.querySelector<HTMLElement>(":scope > .nt-badge");
  if (n <= 0) return void b?.remove();
  if (!b) {
    b = document.createElement("span");
    b.className = "nt-badge";
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    el.append(b);
  }
  const txt = n > 9 ? "9+" : String(n);
  if (b.textContent !== txt) b.textContent = txt;
}

function cooldownOf(key: string): number {
  return COOLDOWN[key] ?? COOLDOWN[key.split(".")[0]] ?? 30_000;
}

function loadMode(): NotifMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === "badges" || v === "off" ? v : "on";
  } catch {
    return "on";
  }
}

export function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
}
