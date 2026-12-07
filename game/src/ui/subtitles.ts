/**
 * (subtitles) GTA-style subtitle strip at the bottom centre of the screen. Every speech line in the game still
 * goes through `Bubbles.say()` (src/npc/talk.ts); Bubbles does the hearing-range check and the tiny "…" cue over
 * the speaker, and offers the line here. This module decides what is shown (dedupe, ambient rate limit, at
 * most 3 lines, newest at the bottom) and owns the DOM strip. Timing (ttl / fade) is driven by the owning
 * Bubbles instance's update(dt), so lines freeze while the game is paused.
 *
 * Priorities: 0 = ambient crowd chatter (dropped while 2+ lines show, ≥ 1.6 s apart), 1 = small / incidental
 * lines (police shouts, bar fight, honks), 2 = named / directed lines (talk-to, chat, minigame hosts, singer).
 */

export interface Sub {
  el: HTMLDivElement;
  key: string;
  prio: number;
  ttl: number;
  life: number;
  /** speaker colour (the cue over the head uses it too) */
  color: string;
  /** being pushed out by a newer line (fades quickly, no longer counts as showing) */
  dying: boolean;
}

const MAX = 3;
/** per-speaker name colours: signal yellow first (the theme accent), then a few that read on snow and night */
const NAME_COLORS = ["#ffc400", "#7fd3ff", "#ff9ec7", "#9be38a", "#ffb070", "#c79bff"];
const CSS = `
.subs{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);width:min(820px,70vw);display:flex;flex-direction:column;align-items:center;
 gap:3px;pointer-events:none;z-index:5;text-align:center}
.subs.off{display:none}
.sub-line{max-width:100%;box-sizing:border-box;padding:2px 10px 3px;background:rgba(17,22,28,.5);color:var(--paper,#f4f1e8);
 font:500 17px/1.3 var(--f-body,sans-serif);text-shadow:0 1px 2px rgba(0,0,0,.85);transition:opacity .25s;-webkit-font-smoothing:antialiased}
.sub-line b{font-weight:700}
.sub-line.old{opacity:.8}
.subs.cap2 .sub-line:nth-last-child(n+3){display:none}
html.touch .subs{transform:none}
html.touch .sub-line{font-size:15px;padding:1px 8px 2px}
html.phone .sub-line{font-size:14px}
html.touch .subs .sub-line:nth-last-child(n+3){display:none}
.sub-cue{position:absolute;left:0;top:0;transform-origin:50% 100%;padding:0 5px 3px;background:var(--plate,rgba(17,22,28,.9));border-radius:2px;
 font:700 14px/10px var(--f-body,sans-serif);letter-spacing:1px;transition:opacity .25s}
.chat-bubble{position:absolute;left:0;top:0;max-width:min(260px,42vw);box-sizing:border-box;transform-origin:50% 100%;padding:7px 10px 8px;
 background:var(--plate-solid,#171c21);border:1px solid var(--rule,rgba(244,241,232,.35));border-radius:5px;box-shadow:0 2px 8px rgba(0,0,0,.35);
 color:var(--paper,#f4f1e8);font:500 14px/1.3 var(--f-body,sans-serif);overflow-wrap:anywhere;text-align:left;transition:opacity .25s}
.chat-bubble:after{content:"";position:absolute;left:50%;bottom:-6px;width:10px;height:10px;background:var(--plate-solid,#171c21);
 border-right:1px solid var(--rule,rgba(244,241,232,.35));border-bottom:1px solid var(--rule,rgba(244,241,232,.35));transform:translateX(-50%) rotate(45deg)}
.chat-bubble b{font-weight:700;margin-right:4px}`;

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
  /** touch layout: last placement time (ms) */
  private placedAt = -1e9;

  private mount(): HTMLDivElement {
    if (this.root) return this.root;
    const css = document.createElement("style");
    css.textContent = CSS;
    document.head.append(css);
    this.root = document.createElement("div");
    this.root.className = "subs";
    document.body.append(this.root);
    return this.root;
  }

  /** Colour for a speaker name (stable per name). */
  colorFor(who: string): string {
    return NAME_COLORS[hash(who) % NAME_COLORS.length];
  }

  /** Offer a line; returns the shown line, or null when it was dropped (duplicate / rate limit / full). */
  offer(text: string, who: string | undefined, prio: number, seconds: number): Sub | null {
    const now = performance.now() / 1000;
    const key = (who ?? "") + "|" + text;
    const same = this.live.find((s) => s.key === key && !s.dying);
    if (same) {
      // repeat of a line still on screen: just keep it up a bit longer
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
    const el = document.createElement("div");
    el.className = "sub-line";
    const color = who ? this.colorFor(who) : "#f4f1e8";
    if (who) {
      const b = document.createElement("b");
      b.style.color = color;
      b.textContent = who;
      el.append(b, document.createTextNode(": "));
    }
    el.append(document.createTextNode(text));
    for (const s of this.live) s.el.classList.add("old");
    root.append(el);
    // GTA-ish reading time: 2 s + 60 ms per character, capped (a caller's longer duration wins)
    const ttl = Math.min(8, Math.max(seconds, Math.min(7, 2 + text.length * 0.06)));
    const sub: Sub = { el, key, prio, ttl, life: ttl, color, dying: false };
    this.live.push(sub);
    return sub;
  }

  drop(s: Sub): void {
    s.el.remove();
    const i = this.live.indexOf(s);
    if (i >= 0) this.live.splice(i, 1);
  }

  /** Per frame (cheap): hide on the title screen; keep to 2 lines while the interaction prompt shows. */
  tick(): void {
    const root = this.root;
    if (!root) return;
    if (!this.ui || !this.ui.isConnected) this.ui = document.querySelector(".ui");
    if (!this.prompt || !this.prompt.isConnected) this.prompt = document.querySelector<HTMLElement>(".hud-prompt");
    if (!this.photo || !this.photo.isConnected) this.photo = document.querySelector<HTMLElement>(".ph-sf");
    // hidden on the title screen and in photo mode (the viewfinder has its own bottom bar)
    root.classList.toggle("off", !!this.ui?.classList.contains("pregame") || !!this.photo?.classList.contains("show"));
    root.classList.toggle("cap2", !!this.prompt && this.prompt.style.display === "block");
    if (document.documentElement.classList.contains("touch")) {
      const now = performance.now();
      if (now - this.placedAt > 250) {
        this.placedAt = now;
        this.placeTouch(root);
      }
    }
  }

  /**
   * Touch screens: the bottom edge is full of controls (joystick, HIT / JUMP, E / Q, speed plate) whose spots
   * change with the mode. Measure them and put the strip in the widest free gap along the bottom edge
   * (between the stick and the buttons); if no gap is wide enough, sit just above the controls instead.
   * The interaction prompt (centred) counts as an obstacle too, so subtitles never cover it.
   */
  private placeTouch(root: HTMLDivElement): void {
    const W = innerWidth,
      H = innerHeight;
    const MINW = 190,
      PAD = 10;
    const obs: DOMRect[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".tc.on .b, .tc.on .tc-stick, .hud-bl, .drv-panel, .hud-prompt, .q-tracker, .ev-arrow")) {
      const r = el.getBoundingClientRect();
      // (only the bottom half matters: the top button row is not in the way)
      if (r.width < 1 || r.height < 1 || r.bottom < H * 0.5 || getComputedStyle(el).visibility === "hidden") continue;
      obs.push(r);
    }
    // the strip's own height (2 lines, maybe wrapped), at least two short lines
    const band = Math.max(44, Math.min(110, root.offsetHeight || 0));
    const score = (g: [number, number]): number => g[1] - g[0] - Math.abs((g[0] + g[1]) / 2 - W / 2) * 0.8;
    // lowest bottom offset with a wide enough free gap (between the stick and the buttons, under or over the prompt)
    for (let bottom = 12; bottom <= H * 0.45; bottom += 14) {
      const lo = H - bottom - band,
        hi = H - bottom;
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
      for (const g of gaps) if (g[1] - g[0] >= MINW && (!best || score(g) > score(best))) best = g;
      if (!best) continue;
      const w = Math.min(560, best[1] - best[0]);
      const st = root.style;
      st.left = ((best[0] + best[1]) / 2 - w / 2).toFixed(0) + "px";
      st.width = w.toFixed(0) + "px";
      st.bottom = bottom === 12 ? "calc(12px + env(safe-area-inset-bottom))" : bottom + "px";
      return;
    }
    // nothing free in the lower half (tiny screen): centred, just under the middle
    const w = Math.min(560, W * 0.6);
    Object.assign(root.style, { left: (W / 2 - w / 2).toFixed(0) + "px", width: w.toFixed(0) + "px", bottom: (H * 0.45).toFixed(0) + "px" });
  }
}

/** The one subtitle strip (shared by the outdoor, interior and shotski Bubbles). */
export const subtitles = new Strip();
