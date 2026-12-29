import { prefs } from "./prefs";

export interface Sub {
  el: HTMLDivElement;
  key: string;
  prio: number;
  ttl: number;
  life: number;
  color: string;
  dying: boolean;
}

const MAX = 3;
const DRIVE_LOW_MINW = 240;
const DRIVE_SKY_MINW = 200;
const LOW_PLATES = ".tc.on .b, .tc.on .tc-e .tx, .tc.on .tc-stick, .hud-bl, .drv-panel, .hud-prompt, .q-tracker, .ph.show, .net-chat .ln:not(.gone)";
const TOP_PLATES = ".minimap, .hud-tl, .hud-tr, .drv-heat, .drv-police, .wanted, .so-line, .vc-chip, .net-chat-in, .toast, .nt-ban, .clock-plate, .ev-race";
const NAME_COLORS = ["#ff8a78", "#7fd3ff", "#ff9ec7", "#9be38a", "#ffb070", "#c79bff"];
const CSS = `
.subs{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);width:min(820px,70vw,calc(100vw - 2*max(env(safe-area-inset-left),env(safe-area-inset-right)) - 24px));display:flex;flex-direction:column;align-items:center;
 gap:3px;pointer-events:none;z-index:5;text-align:center}
.subs.off{display:none}
.sub-line{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;padding:3px 10px 4px;background:rgba(35,42,51,.68);border-radius:var(--r-sm);color:var(--paper,#ffffff);
 font:500 17px/1.3 var(--f-body,sans-serif);text-shadow:0 1px 2px rgba(0,0,0,.85);transition:opacity .25s;-webkit-font-smoothing:antialiased}
.sub-line b{font-weight:700}
.sub-line.old{opacity:.8}
.subs.cap2 .sub-line:nth-last-child(n+3){display:none}
html.touch .subs{transform:none}
html.touch .sub-line{font-size:15px;padding:1px 8px 2px}
html.phone .sub-line{font-size:14px}
html.touch .subs .sub-line:nth-last-child(n+3){display:none}
html.touch .subs .sub-line.waits,html.phone .drv-panel.captioned .drv-name{display:none}
.sub-cue{position:absolute;left:0;top:0;transform-origin:50% 100%;padding:0 5px 3px;background:var(--plate,rgba(35,42,51,.9));border-radius:var(--r-sm);
 font:700 14px/10px var(--f-body,sans-serif);transition:opacity .25s}
.chat-bubble{position:absolute;left:0;top:0;max-width:min(260px,42vw);box-sizing:border-box;transform-origin:50% 100%;padding:7px 10px 8px;
 background:var(--plate-solid,#171c21);border:1px solid var(--rule,rgba(255,255,255,.35));border-radius:5px;box-shadow:0 2px 8px rgba(0,0,0,.35);
 color:var(--paper,#ffffff);font:500 14px/1.3 var(--f-body,sans-serif);overflow-wrap:anywhere;text-align:left;transition:opacity .25s}
.chat-bubble:after{content:"";position:absolute;left:50%;bottom:-6px;width:10px;height:10px;background:var(--plate-solid,#171c21);
 border-right:1px solid var(--rule,rgba(255,255,255,.35));border-bottom:1px solid var(--rule,rgba(255,255,255,.35));transform:translateX(-50%) rotate(45deg)}
.chat-bubble b{font-weight:700;margin-right:4px}`;

export function speechLayer(): HTMLElement {
  return document.getElementById("app") ?? document.body;
}

let styled = false;
export function mountSpeechStyle(): void {
  if (styled) return;
  styled = true;
  const css = document.createElement("style");
  css.textContent = CSS;
  document.head.append(css);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

class Strip {
  private root: HTMLDivElement | null = null;
  private live: Sub[] = [];
  private recent = new Map<string, number>();
  private lastAmbient = -1e9;
  private lastSmall = -1e9;
  private ui: Element | null = null;
  private prompt: HTMLElement | null = null;
  private photo: HTMLElement | null = null;
  private placedAt = -1e9;
  private placedW = 0;
  private placedH = 0;
  private placedFor: Sub | null = null;
  private driving = false;
  private overCar = false;
  private phone: HTMLElement | null = null;
  private beside = false;
  private alone = false;
  private veiledAt = -1e9;
  private veiled = false;

  private mount(): HTMLDivElement {
    if (this.root) return this.root;
    mountSpeechStyle();
    this.root = document.createElement("div");
    this.root.className = "subs";
    speechLayer().append(this.root);
    return this.root;
  }

  colorFor(who: string): string {
    return NAME_COLORS[hash(who) % NAME_COLORS.length];
  }

  /** While a film plays only its own lines show (`offer` with `film`). */
  solo(on: boolean): void {
    this.alone = on;
    if (on) for (const s of [...this.live]) this.drop(s);
  }

  offer(text: string, who: string | undefined, prio: number, seconds: number, film = false): Sub | null {
    if (!film && (this.alone || prefs.subtitles === "off")) return null;
    const now = performance.now() / 1000;
    const key = (who ?? "") + "|" + text;
    const same = this.live.find((s) => s.key === key && !s.dying);
    if (same) {
      same.ttl = Math.max(same.ttl, Math.min(same.life, 2));
      return null;
    }
    if (prio < 2 && (this.recent.get(key) ?? -1e9) > now - 6) return null;
    const showing = this.live.filter((s) => !s.dying);
    if (prio === 0) {
      if (showing.length >= 2 || now - this.lastAmbient < 1.6) return null;
      this.lastAmbient = now;
    } else if (prio === 1) {
      if (now - this.lastSmall < 0.4) return null;
    }
    if (showing.length >= MAX) {
      // push out the oldest line of the lowest priority (never one that outranks the newcomer)
      let victim: Sub | null = null;
      for (const s of showing) if (s.prio <= prio && (!victim || s.prio < victim.prio)) victim = s;
      if (!victim) return null;
      victim.dying = true;
      victim.ttl = Math.min(victim.ttl, 0.25);
    }
    if (prio === 1) this.lastSmall = now;
    this.recent.set(key, now);
    if (this.recent.size > 64) for (const [k, t] of this.recent) if (t < now - 6) this.recent.delete(k);

    const root = this.mount();
    if (!this.live.length) {
      this.placedAt = -1e9;
      this.placedW = 0;
    }
    const el = document.createElement("div");
    el.className = "sub-line";
    const color = who ? this.colorFor(who) : "#ffffff";
    if (who) {
      const b = document.createElement("b");
      b.style.color = color;
      b.textContent = who;
      el.append(b, document.createTextNode(": "));
    }
    el.append(document.createTextNode(text));
    for (const s of this.live) s.el.classList.add("old");
    root.append(el);
    const ttl = Math.min(8, Math.max(seconds, Math.min(7, 2 + text.length * 0.06)));
    const sub: Sub = { el, key, prio, ttl, life: ttl, color, dying: false };
    this.live.push(sub);
    this.veiledAt = -1e9;
    if (this.driving) this.showOne();
    return sub;
  }

  recheck(): void {
    this.placedAt = -1e9;
    this.veiledAt = -1e9;
  }

  drop(s: Sub): void {
    s.el.remove();
    const i = this.live.indexOf(s);
    if (i >= 0) this.live.splice(i, 1);
    if (this.driving) this.showOne();
  }

  /** On a phone two captions reach up over the player's own vehicle, so only the newest of the most important ones shows. */
  private showOne(): Sub | null {
    let one: Sub | null = null;
    if (this.driving) for (const s of this.live) if (!one || s.prio >= one.prio) one = s;
    for (const s of this.live) s.el.classList.toggle("waits", !!one && s !== one);
    return one;
  }

  tick(): void {
    const root = this.root;
    if (!root) return;
    if (!this.ui || !this.ui.isConnected) this.ui = document.querySelector(".ui");
    if (!this.prompt || !this.prompt.isConnected) this.prompt = document.querySelector<HTMLElement>(".hud-prompt");
    if (!this.photo || !this.photo.isConnected) this.photo = document.querySelector<HTMLElement>(".ph-sf");
    root.classList.toggle("off", !!this.ui?.classList.contains("pregame") || !!this.photo?.classList.contains("show"));
    root.classList.toggle("cap2", !!this.prompt && this.prompt.style.display === "block");
    if (document.documentElement.classList.contains("touch")) {
      const now = performance.now();
      if (now - this.placedAt > 250) {
        this.placedAt = now;
        this.placeTouch(root);
      }
    } else this.placeBesidePhone(root);
    this.hideUnderWheel();
  }

  /** A caption half under a wheel reads as broken text: it shows whole or not at all. */
  private hideUnderWheel(): void {
    const html = document.documentElement.classList;
    const open = html.contains("choice-open") || html.contains("wheel-open");
    if (!open && !this.veiled) return;
    const now = performance.now();
    if (open && now - this.veiledAt < 250) return;
    this.veiledAt = now;
    const w = open ? document.querySelector<HTMLElement>(".rwheel.show")?.getBoundingClientRect() : null;
    this.veiled = false;
    for (const s of this.live) {
      let under = false;
      if (w?.width) {
        const l = s.el.getBoundingClientRect();
        const cx = (w.left + w.right) / 2,
          cy = (w.top + w.bottom) / 2;
        const dx = (Math.max(l.left, Math.min(cx, l.right)) - cx) / (w.width / 2),
          dy = (Math.max(l.top, Math.min(cy, l.bottom)) - cy) / (w.height / 2);
        under = dx * dx + dy * dy < 1;
      }
      s.el.style.visibility = under ? "hidden" : "";
      this.veiled ||= under;
    }
  }

  private placeBesidePhone(root: HTMLDivElement): void {
    if (!this.phone || !this.phone.isConnected) this.phone = document.querySelector<HTMLElement>(".ph");
    const up = !!this.phone?.classList.contains("show");
    if (!up && !this.beside) return;
    const now = performance.now();
    if (up && this.beside && now - this.placedAt < 250) return;
    this.placedAt = now;
    this.beside = up;
    const left = up ? this.phone!.getBoundingClientRect().left : 0;
    root.style.left = up ? `${Math.round(left / 2)}px` : "";
    root.style.maxWidth = up ? `${Math.round(left - 40)}px` : "";
  }

  private placeTouch(root: HTMLDivElement): void {
    const W = innerWidth,
      H = innerHeight;
    const MINW = Math.min(190, W * 0.28),
      PAD = 10;
    const drove = this.driving;
    this.driving = document.documentElement.classList.contains("phone") && !!document.querySelector('.tc.on[data-m="drive"]');
    const one = this.showOne();
    document.querySelector(".drv-panel")?.classList.toggle("captioned", !!one);
    const obs: DOMRect[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(this.driving ? `${LOW_PLATES}, ${TOP_PLATES}` : LOW_PLATES)) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || (!this.driving && r.bottom < H * 0.5)) continue;
      const css = getComputedStyle(el);
      if (css.visibility === "hidden" || (this.driving && Number(css.opacity) < 0.05)) continue;
      obs.push(r);
    }
    const covered = this.live.some((s) => {
      const l = s.el.getBoundingClientRect();
      return obs.some((r) => r.left < l.right && r.right > l.left && r.top < l.bottom && r.bottom > l.top);
    });
    const fresh = one !== null && one !== this.placedFor;
    this.placedFor = one;
    if (!covered && !fresh && !this.overCar && this.driving === drove && this.live.length && this.placedW === W && this.placedH === H) return;
    this.placedW = W;
    this.placedH = H;
    const band = Math.max(44, Math.min(110, root.offsetHeight || 0));
    const score = (g: [number, number]): number => g[1] - g[0] - Math.abs((g[0] + g[1]) / 2 - W / 2) * 0.8;
    const widest = (lo: number, hi: number, min: number): [number, number] | null => {
      const cuts = obs
        .filter((r) => r.bottom > lo && r.top < hi)
        .map((r) => [r.left - PAD, r.right + PAD] as const)
        .sort((p, q) => p[0] - q[0]);
      let best: [number, number] | null = null;
      let x = 8;
      const gaps: [number, number][] = [];
      for (const [a, b] of cuts) {
        if (a > x) gaps.push([x, a]);
        x = Math.max(x, b);
      }
      gaps.push([x, W - 8]);
      for (const g of gaps) if (g[1] - g[0] >= min && (!best || score(g) > score(best))) best = g;
      return best;
    };
    const put = (g: [number, number], top: string, bottom: string): void => {
      const w = Math.min(560, g[1] - g[0]);
      Object.assign(root.style, { left: `${((g[0] + g[1]) / 2 - w / 2).toFixed(0)}px`, width: `${w.toFixed(0)}px`, top, bottom });
    };
    const LOWEST = "calc(12px + env(safe-area-inset-bottom))";
    this.overCar = false;
    if (this.driving) {
      const low = widest(H - 12 - band, H - 12, DRIVE_LOW_MINW);
      if (low) return put(low, "", LOWEST);
      for (let top = 8; top <= H * 0.4; top += 7) {
        const high = widest(top, top + 24, DRIVE_SKY_MINW);
        if (!high) continue;
        put(high, `${top}px`, "auto");
        const end = top + root.offsetHeight;
        const whole = end <= H * 0.5 ? widest(top, end, DRIVE_SKY_MINW) : null;
        if (whole && whole[0] === high[0] && whole[1] === high[1]) return;
      }
      this.overCar = this.live.length > 0;
    }
    for (let bottom = 12; bottom <= H * 0.45; bottom += 14) {
      const best = widest(H - bottom - band, H - bottom, MINW);
      if (best) return put(best, "", bottom === 12 ? LOWEST : `${bottom}px`);
    }
    const w = Math.min(560, W * 0.6);
    Object.assign(root.style, { left: (W / 2 - w / 2).toFixed(0) + "px", width: w.toFixed(0) + "px", top: "", bottom: (H * 0.45).toFixed(0) + "px" });
  }
}

export const subtitles = new Strip();
