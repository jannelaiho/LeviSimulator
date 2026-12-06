/**
 * (notif) Phone notifications: activity in the phone's apps (Frostagram posts / likes, Kunniataulu records, and
 * whatever else calls notify()) as a short phone-push banner, a badge, and a list on the phone's home screen.
 *
 *   notify({ app, key, text, ... })   any module; returns false when notifications are Off (the caller may then
 *                                     fall back to its old toast)
 *
 * Restraint (the numbers are below):
 *   - arrivals with the same key while one is waiting (or within BATCH_MS of the last of its kind) merge into one
 *     line: "3 new photos on Frostagram"
 *   - at most one banner every BANNER_GAP_MS, a per-key cooldown on top; a banner waits for a calm moment (not in
 *     the intro, a minigame, a bar fight, a blackout, driving fast or in the air, nor with the phone already out) and
 *     is dropped after MAX_WAIT_MS (the badge and the list entry stay)
 *   - nothing about your own actions: the sources only notify about other people
 * Shown: the banner (top-left under the clock; top-centre on touch, tappable), a soft double buzz on the UI bus, a
 * count on a small "Phone" chip under the clock (desktop) or on the touch phone button, a count on the app's tile,
 * and a list of the latest LIST_MAX on the phone's home screen (cleared once seen). While the banner shows, O (or a
 * tap on it) opens the phone at that app and item.
 * Setting: "Phone notifications" On / Badges only / Off (Sound & settings, localStorage levi.notif.mode).
 * The phone's Do-not-disturb (WhatsSnow → Calls, src/voice/calls.ts) turns banners into badges once wired: dnd().
 */
import type { SimState } from "../sim/types";
import { audio } from "../audio";
import { addSettingSelect } from "./audioSettings";
import { iconHtml } from "../player/phoneIcons";

export type NotifApp = "feed" | "scores" | "cards" | "calls" | (string & {});
export interface NotifIn {
  app: NotifApp;
  /** batching / cooldown key, e.g. "feed.post" */
  key: string;
  /** one line, e.g. "Kalle posted a photo" */
  text: string;
  /** the line for n merged arrivals, e.g. (n) => `${n} new photos on Frostagram` */
  many?: (n: number) => string;
  /** what to open: a post id, a board id … (the newest of a batch wins) */
  item?: number | string;
  /** icon id of src/player/phoneIcons.ts (default: the app's) */
  icon?: string;
}
interface Item {
  id: number;
  app: NotifApp;
  key: string;
  text: string;
  many?: (n: number) => string;
  n: number;
  item?: number | string;
  icon?: string;
  /** first / last arrival (ms) */
  t0: number;
  t: number;
}
export type NotifMode = "on" | "badges" | "off";

export const BATCH_MS = 20_000;
export const BANNER_GAP_MS = 15_000;
export const BANNER_MS = 4_000;
export const MAX_WAIT_MS = 120_000;
/** short gather before a banner shows, so a burst becomes one line */
export const GATHER_MS = 1_500;
export const LIST_MAX = 10;
/** per-key banner cooldowns (ms); the prefix before the first "." also matches */
export const COOLDOWN: Record<string, number> = { "feed.post": 45_000, "feed.like": 30_000, "feed.milestone": 0, scores: 60_000, cards: 4 * 60_000, calls: 0 };

const APP_ICON: Record<string, string> = { feed: "selfie", scores: "scores", cards: "cards", calls: "friends" };
APP_ICON.guide = "guide"; // (guide) Visit Sirkka suggestions (src/guide)
/** tile names on the phone's home screen */
const APP_TILE: Record<string, RegExp> = { feed: /Frostagram/i, scores: /Kunniataulu/i, cards: /Bufo Album/i, calls: /WhatsSnow/i };
APP_TILE.guide = /Visit Sirkka/i; // (guide)
const MODE_KEY = "levi.notif.mode";

const CSS = `
.nt-ban{position:relative;display:flex;align-items:center;gap:9px;margin-top:6px;width:max-content;max-width:min(340px,calc(100vw - 32px));min-height:44px;box-sizing:border-box;
  padding:7px 12px 7px 8px;background:var(--plate-solid);color:var(--paper);border-left:4px solid var(--sign);font:500 13.5px/1.25 var(--f-body);
  pointer-events:auto;cursor:pointer;transform:translateX(-12px);opacity:0;transition:transform .25s ease-out,opacity .25s;box-shadow:0 3px 10px #0005}
.nt-ban.show{transform:none;opacity:1}
.nt-ban .ic{width:28px;height:28px;flex:none}
.nt-ban .tx{display:flex;flex-direction:column;min-width:0}
.nt-ban .tx b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nt-ban .tx small{font:700 11px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-top:3px}
.nt-ban kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid currentColor;border-radius:3px}
html.touch .nt-ban{position:fixed;top:8px;left:50%;margin:0;transform:translate(-50%,-12px);z-index:71}
html.touch .nt-ban.show{transform:translate(-50%,0)}
.nt-chip{display:flex;width:max-content;margin-top:6px;padding:4px 7px 3px;background:var(--plate-solid);color:var(--paper);font:700 12px/1 var(--f-display);
  letter-spacing:.04em;text-transform:uppercase;align-items:center;gap:5px;pointer-events:none}
.nt-chip b{display:inline-block;min-width:14px;padding:2px 3px 1px;background:#e8452c;color:#fff;text-align:center}
.nt-chip b.pk{background:var(--sign);color:var(--ink)}
.nt-chip.cn-pulse{animation:cnPulse 1.6s ease-in-out 1;transform-origin:left center}
.nt-chip kbd{font:700 11px/1 var(--f-body);padding:1px 4px;border:1.5px solid currentColor;border-radius:3px}
html.touch .nt-chip{display:none!important}
.nt-badge{position:absolute;top:-5px;left:-5px;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background:#e8452c;color:#fff;
  font:700 12px/18px var(--f-display);text-align:center;pointer-events:none;box-shadow:0 0 0 2px #1b2027;z-index:2}
.ph .ph-home .ph-app>.nt-badge{left:calc(50% - 37px);top:1px}
.ph .ph-home.many .ph-app>.nt-badge{left:calc(50% - 33px);top:-3px}
.nt-list{display:flex;flex-direction:column;gap:2px;margin:6px 6px 0;max-height:34%;overflow:auto;flex:none}
.nt-list h5{margin:0 0 2px;font:700 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;opacity:.7}
.nt-list button{all:unset;cursor:pointer;display:flex;gap:6px;align-items:center;font-size:12.5px;line-height:1.2;padding:3px 4px;background:rgba(28,36,24,.07)}
.nt-list button:hover,.nt-list button:focus-visible{background:rgba(28,36,24,.18)}
.nt-list .ic{width:18px;height:18px}
.nt-list button span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nt-list button small{opacity:.6;font-size:11px;white-space:nowrap}
`;

export interface NotifierOptions {
  hudRoot: HTMLElement;
  /** open the phone at an app (and item) */
  open: (app: NotifApp, item?: number | string) => void;
  phoneOpen: () => boolean;
}

let inst: Notifier | null = null;

/** (cards) the unopened-pack count for the one chip under the clock; true = shown there (the nudge hides its own chip) */
export function setPacks(n: number, pulse = false): boolean {
  if (!inst || inst.mode === "off") return false;
  inst.packs = n;
  inst.packPulse = pulse;
  return true;
}

/** Raise a phone notification. False = notifications are Off (or not mounted yet): the caller may toast instead. */
export function notify(n: NotifIn): boolean {
  return inst ? inst.push(n) : false;
}

export class Notifier {
  mode: NotifMode = loadMode();
  /** the phone's Do-not-disturb (src/voice/calls.ts): banners become badges */
  dnd: () => boolean = () => false;
  /** unread, newest last (the list on the phone's home screen) */
  readonly items: Item[] = [];
  /** waiting for a banner, by key */
  private queue = new Map<string, Item>();
  private seq = 0;
  private lastBanner = -1e9;
  private lastKey = new Map<string, number>();
  private shown: { it: Item; until: number } | null = null;
  private ban: HTMLDivElement;
  private chip: HTMLDivElement;
  private t = 0;
  /** items shown in the home screen's list (dropped once that list is gone) */
  private listed = new Set<number>();
  /** unopened bufo packs (src/cards/nudge.ts setPacks), shown on the same chip */
  packs = 0;
  packPulse = false;
  /** tests: banners shown */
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
        } catch {
          /* private mode */
        }
        if (this.mode === "off") this.clear();
        else if (this.mode === "badges") this.queue.clear();
      },
    );
  }

  /** a new arrival */
  push(n: NotifIn): boolean {
    if (this.mode === "off" || !n || !n.text) return false;
    const now = Date.now();
    // the list: merge into an unread line of the same key from the last BATCH_MS
    const last = [...this.items].reverse().find((x) => x.key === n.key && now - x.t < BATCH_MS && !!n.many && !this.listed.has(x.id));
    if (last) {
      last.n++;
      last.t = now;
      last.item = n.item ?? last.item;
      last.text = n.many!(last.n);
    } else {
      this.items.push({ id: ++this.seq, app: n.app, key: n.key, text: n.text, many: n.many, n: 1, item: n.item, icon: n.icon, t0: now, t: now });
      if (this.items.length > LIST_MAX) this.items.splice(0, this.items.length - LIST_MAX);
    }
    // the banner queue: merge into a waiting one of the same key
    if (this.mode === "on") {
      const q = this.queue.get(n.key);
      if (q) {
        q.n++;
        q.t = now;
        q.item = n.item ?? q.item;
        q.text = q.many ? q.many(q.n) : n.text;
      } else this.queue.set(n.key, { id: ++this.seq, app: n.app, key: n.key, text: n.text, many: n.many, n: 1, item: n.item, icon: n.icon, t0: now, t: now });
    }
    this.t = 1; // redraw badges now
    return true;
  }

  unread(app?: NotifApp): number {
    let k = 0;
    for (const x of this.items) if (!app || x.app === app) k += x.n;
    return k;
  }

  clear(app?: NotifApp): void {
    for (let i = this.items.length - 1; i >= 0; i--) if (!app || this.items[i].app === app) this.items.splice(i, 1);
    if (!app) this.queue.clear();
    else for (const [k, q] of this.queue) if (q.app === app) this.queue.delete(k);
    this.t = 1;
  }

  /** O while a banner shows: open the phone there. True = handled. */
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

  private hide(): void {
    this.shown = null;
    this.ban.classList.remove("show");
    setTimeout(() => !this.shown && this.ban.remove(), 300);
  }

  /** the home screen's list (phone.ts calls this after drawing the tiles); what it shows counts as seen */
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
    // seen: gone once the home screen is left (the tiles keep their badges while it shows)
    for (const it of this.items) this.listed.add(it.id);
  }

  /** opening an app counts its notifications as seen */
  seen(app: NotifApp): void {
    if (this.items.some((x) => x.app === app)) this.clear(app);
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, s: SimState | null, playing: boolean): void {
    const now = Date.now();
    if (this.shown && now >= this.shown.until) this.hide();
    if ((this.t += dt) < 0.25) return;
    this.t = 0;
    if (this.listed.size && !document.querySelector(".nt-list")) {
      for (let i = this.items.length - 1; i >= 0; i--) if (this.listed.has(this.items[i].id)) this.items.splice(i, 1);
      this.listed.clear();
    }
    this.badges(playing);
    if (this.mode !== "on" || !playing || !s) return;
    for (const [k, q] of this.queue) if (now - q.t0 > MAX_WAIT_MS) this.queue.delete(k); // too old for a banner; the list keeps it
    if (this.shown || !this.queue.size || this.dnd() || now - this.lastBanner < BANNER_GAP_MS || !this.calm(s)) return;
    // the oldest one that is ready (gathered, past its cooldown)
    let pick: Item | null = null;
    for (const q of this.queue.values()) {
      if (now - q.t < GATHER_MS && now - q.t0 < 3 * GATHER_MS) continue;
      if (now - (this.lastKey.get(q.key) ?? -1e9) < cooldownOf(q.key)) continue;
      if (!pick || q.t0 < pick.t0) pick = q;
    }
    if (!pick) return;
    this.queue.delete(pick.key);
    this.lastBanner = now;
    this.lastKey.set(pick.key, now);
    this.show(pick, now);
  }

  private show(it: Item, now: number): void {
    const touch = document.documentElement.classList.contains("touch");
    this.ban.innerHTML = `${iconHtml(it.icon ?? APP_ICON[it.app] ?? "selfie", "ic")}<span class="tx"><b></b><small>${touch ? "Tap to open" : "Phone <kbd>O</kbd> to see it"}</small></span>`;
    this.ban.querySelector("b")!.textContent = it.text;
    // on touch it sits over the touch controls' top row (the menu button): any tap on it must open it
    const tl = this.o.hudRoot.querySelector(".hud-tl");
    (touch ? document.body : (tl ?? this.o.hudRoot)).append(this.ban);
    requestAnimationFrame(() => this.ban.classList.add("show"));
    this.shown = { it, until: now + BANNER_MS };
    this.log.push(it.text);
    audio.play("beep", null, { bus: "ui", gain: 0.22, pitch: 0.55 });
    audio.play("beep", null, { bus: "ui", gain: 0.18, pitch: 0.55, delay: 0.16 });
  }

  /** calm enough for a banner */
  private calm(s: SimState): boolean {
    if (this.o.phoneOpen() || s.blackout) return false;
    if (document.documentElement.classList.contains("choice-open")) return false; // the banner would sit on the top slot
    if (this.o.hudRoot.classList.contains("pregame")) return false;
    const p = s.player;
    if (p.airTime > 0.05 || p.liftDrop || p.clm) return false;
    if (p.mode === "drive" && Math.max(Math.abs(p.speed), Math.hypot(p.vx, p.vz)) > 6) return false; // driving fast
    if (p.mode === "crashed") return false;
    const b = s.brawl;
    if (b && (b.heat > 0.5 || b.policeComing || b.downT > 0 || b.swing)) return false;
    if ([...document.querySelectorAll<HTMLElement>(".mg, .so-line")].some((e) => e.offsetParent !== null && getComputedStyle(e).display !== "none"))
      return false;
    return true;
  }

  /** the count on the chip (desktop) / touch phone button and on the apps' tiles */
  private badges(playing: boolean): void {
    const n = playing && this.mode !== "off" ? this.unread() - this.unread("cards") : 0; // packs have their own count (and badge on the Bufo Album tile)
    const pk = playing && this.mode !== "off" ? this.packs : 0;
    const touch = document.documentElement.classList.contains("touch");
    const show = (n > 0 || pk > 0) && !touch && (pk > 0 || !this.o.phoneOpen());
    this.chip.style.display = show ? "" : "none";
    if (show) {
      const tl = this.o.hudRoot.querySelector(".hud-tl");
      if (tl && this.chip.parentElement !== tl) tl.append(this.chip);
      const html =
        [n > 0 ? `Phone <b>${n > 9 ? "9+" : n}</b>` : "", pk > 0 ? `Packs <b class="pk">${pk}</b>` : ""].filter(Boolean).join(" · ") + ` · <kbd>O</kbd>`;
      if (this.chip.innerHTML !== html) this.chip.innerHTML = html;
      this.chip.classList.toggle("cn-pulse", this.packPulse); // the pack nudge's pulse (its keyframes: src/cards/nudge.ts)
    }
    const ph = document.querySelector<HTMLElement>(".tc-ph");
    if (ph) badge(ph, n); // (the touch phone button keeps the pack count of src/cards/nudge.ts at its other corner)
    for (const t of document.querySelectorAll<HTMLElement>(".ph-home .ph-app")) {
      const name = t.querySelector("b")?.textContent ?? "";
      const app = Object.keys(APP_TILE).find((a) => APP_TILE[a].test(name));
      badge(t, app && app !== "cards" && this.mode !== "off" ? this.unread(app) : 0); // Bufo Album: the nudge's own pack badge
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

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
}
