/** Heads-up display: clock, stats, speed, piste, prompt, toast feed. */
import { clockString, type SimState, type Toast } from "../sim";
import { DIFFICULTY_COLOR, type PisteData } from "../types";
import { stripEmoji } from "./theme";
import { backAt, joinAt, nextAt } from "./toastQueue";
import { sledSim } from "../sledhill/simHook"; // (sled) "Tobogganing" / "Tubing"

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent?.append(e);
  return e;
}

/** Only touch the DOM when the value changed. */
function setText(e: HTMLElement, v: string): void {
  if (e.textContent !== v) e.textContent = v;
}
function setHTML(e: HTMLElement, v: string): void {
  if ((e as HTMLElement & { _h?: string })._h !== v) {
    e.innerHTML = v;
    (e as HTMLElement & { _h?: string })._h = v;
  }
}

const MODE_LABEL: Record<string, string> = {
  walk: "On foot",
  ski: "Skiing",
  lift: "On the lift",
  inside: "Inside",
  crashed: "Yard sale",
  drive: "Driving",
};

export class Hud {
  readonly root: HTMLDivElement;
  private clock: HTMLDivElement;
  private bars: Record<string, { fill: HTMLDivElement; label: HTMLDivElement }> = {};
  private money: HTMLDivElement;
  private fun: HTMLDivElement;
  private items: HTMLDivElement;
  private mode: HTMLDivElement;
  private speed: HTMLDivElement;
  private piste: HTMLDivElement;
  private prompt: HTMLDivElement;
  /** (prompt2) when the prompt started fading out (0 = not fading) */
  private promptOff = 0;
  private lockHint: HTMLDivElement;
  private toasts: HTMLDivElement;
  private heat: HTMLDivElement;
  // clean HUD: these only show when they say something
  private hint: HTMLDivElement;
  private bl: HTMLDivElement;
  private intoxBar: HTMLDivElement;
  private shownAt = 0;
  private lockSince = 0;

  constructor(parent: HTMLElement) {
    // "pregame": the title screen sits on this root too; the HUD plates stay hidden until the first update()
    this.root = el("div", "ui pregame", parent);
    const tl = el("div", "panel hud-tl", this.root);
    this.clock = el("div", "hud-clock", tl);
    for (const [k, label, color] of [["intox", "Intoxication", "var(--drunk)"]] as const) {
      const b = el("div", "bar", tl);
      const lab = el("div", "", b, label);
      const tr = el("div", "track", b);
      const fill = el("div", "fill", tr);
      fill.style.background = color;
      this.bars[k] = { fill, label: lab };
    }
    // brawl heat: only shown while the poliisi might care
    this.heat = el("div", "bar hud-heat", tl);
    const hl = el("div", "", this.heat, "Heat");
    const ht = el("div", "track", this.heat);
    const hf = el("div", "fill", ht);
    hf.style.background = "var(--bad)";
    this.bars.heat = { fill: hf, label: hl };
    this.heat.style.display = "none";
    const tr = el("div", "panel hud-tr", this.root);
    this.money = el("div", "hud-money", tr);
    this.fun = el("div", "hud-fun", tr);
    this.items = el("div", "hud-items", tr);
    const bl = el("div", "panel hud-bl", this.root);
    this.mode = el("div", "hud-mode", bl);
    this.speed = el("div", "hud-speed", bl);
    this.piste = el("div", "hud-piste", bl);
    this.prompt = el("div", "panel hud-prompt", this.root);
    this.lockHint = el("div", "panel hud-lock", this.root, "Click to grab the mouse");
    this.hint = el("div", "panel hud-hint", this.root, "H help · M map");
    this.bl = bl;
    this.intoxBar = this.bars.intox.fill.parentElement!.parentElement as HTMLDivElement;
    this.intoxBar.style.display = "none";
    this.toasts = el("div", "toasts", this.root);
  }

  private lastMoney = NaN; // (minhud)
  private moneyUntil = 0;
  private runTop = 0; // (skifun)
  update(s: SimState, piste: PisteData | null, prompt: string, showLockHint: boolean): void {
    const st = s.stats;
    const p = s.player;
    if (this.root.classList.contains("pregame")) this.root.classList.remove("pregame");
    setHTML(this.clock, clockString(s)); // (minhud) time only; the day is on the map (M)
    const set = (k: string, v: number, label: string) => {
      this.bars[k].fill.style.width = `${Math.round(v)}%`;
      setText(this.bars[k].label, label);
    };
    this.intoxBar.style.display = st.intox >= 5 || st.hangover > 10 ? "" : "none";
    const tier = st.intox < 10 ? "sober" : st.intox < 30 ? "tipsy" : st.intox < 55 ? "merry" : st.intox < 75 ? "drunk" : "legendary";
    set("intox", st.intox, `Intoxication ${Math.round(st.intox)} · ${tier}${st.hangover > 10 ? " · hungover" : ""}`);
    const br = s.brawl;
    const heat = br ? br.heat : 0;
    if (heat > 0.5 || (br && br.policeComing)) {
      this.heat.style.display = "";
      set("heat", heat, `Heat ${Math.round(heat)}${br?.policeComing ? " · police on the way" : ""}`);
    } else if (this.heat.style.display !== "none") this.heat.style.display = "none";
    // (minhud) the wallet plate shows for a few seconds when the amount changes, and at the start of a session
    const euros = Math.round(st.money);
    const nowM = performance.now();
    if (euros !== this.lastMoney) {
      this.lastMoney = euros;
      this.moneyUntil = nowM + 4500;
    }
    this.money.parentElement!.classList.toggle("idle", nowM > this.moneyUntil);
    setText(this.money, `€${euros}`);
    const pt = s.party && s.party.day === Math.floor(s.time / 1440) + 1 ? s.party.today : 0; // party tracker (sim/party.ts)
    setText(this.fun, pt ? `${pt} drink${pt === 1 ? "" : "s"} today` : "");
    this.fun.style.display = "none"; // (minhud) the drinks counter is not HUD material (the intoxication bar says enough)
    this.items.style.display = "none"; // skis / lift pass badges: you can see your skis

    setText(
      this.mode,
      (p.butt && p.mode === "ski" ? (sledSim.label ?? "Butt-sliding") : MODE_LABEL[p.mode]) /* (sled) */ + (p.mode === "lift" && p.fastForward ? " ▶▶" : ""),
    );
    // top speed of this run (since you last got off a lift / took the skis off), shown once it's a real run
    if (p.mode === "ski" && !p.butt) this.runTop = Math.max(this.runTop, p.speed * 3.6);
    else if (p.mode !== "crashed") this.runTop = 0;
    if (p.mode === "ski" || p.mode === "lift" || p.mode === "crashed") {
      const top = this.runTop >= 25 && p.mode !== "lift" && this.runTop - p.speed * 3.6 >= 3 ? ` · top ${Math.round(this.runTop)}` : "";
      setHTML(this.speed, `${Math.round(p.speed * 3.6)}<small> km/h${top}</small>`);
    } else setHTML(this.speed, "");
    if (p.mode === "ski" || p.mode === "crashed") {
      if (piste) {
        const name = piste.name || "Unnamed piste";
        setHTML(this.piste, `<span class="dot" style="background:${DIFFICULTY_COLOR[piste.difficulty]}"></span>${escapeHtml(name)}`);
      } else setHTML(this.piste, `<span class="dot" style="background:#fff"></span>Off-piste`);
    } else setHTML(this.piste, "");
    this.bl.style.display = p.mode === "ski" || p.mode === "crashed" ? "" : "none"; // nothing to say on foot (minhud: or on a lift)

    this.placeToasts(); // (fix3)
    if (this.chatOpen) prompt = ""; // (fix3) typing a chat line: keys go to the chat, the prompt would sit on its input
    if (prompt) {
      // keycap + hidden ":" (the text still reads "E: Enter" for tests / screen readers)
      setHTML(this.prompt, promptHtml(prompt));
      this.prompt.style.display = "block";
      this.prompt.style.opacity = "1";
      this.promptOff = 0;
    } else if (this.prompt.style.display === "block") {
      // (prompt2) fade out (standing controls going quiet), then out of the layout
      const t = performance.now();
      if (!this.promptOff) (this.promptOff = t), (this.prompt.style.opacity = "0");
      else if (t - this.promptOff > 380) (this.prompt.style.display = "none"), (this.promptOff = 0);
    }
    // "click to grab the mouse": a few seconds, then it gets out of the way (keyboard-only works fine)
    const now = performance.now();
    if (!this.shownAt) this.shownAt = now;
    if (!showLockHint) this.lockSince = 0;
    else if (!this.lockSince) this.lockSince = now;
    this.lockHint.style.display = showLockHint && now - this.lockSince < 5000 ? "block" : "none";
    this.hint.style.display = now - this.shownAt < 15000 ? "" : "none"; // (minhud) was 60 s
  }

  /**
   * (fix3) Toasts read like subtitles: one at a time, bottom centre above the prompt (style.css). Rules:
   *   - nothing showing: it shows now. Something showing: it waits in line (FIFO; "after" ones behind the rest)
   *     and the one on screen is cut to its reading time (1.8 s + 25 ms a character), so a line never builds up.
   *   - urgent ("bad": police, damage, fines, errors) pre-empts: the one showing fades out at once.
   *   - the same text as the one showing or waiting is dropped.
   */
  private queue: Toast[] = [];
  private placeT = 0;
  /** (fix3) the toast slot steps over the social line, and narrows while chat lines sit at the bottom left */
  private placeToasts(): void {
    const now = performance.now();
    const wheel = choiceUp();
    if (now - this.placeT < 200 && wheel === this.placedWheel) return;
    this.placeT = now;
    this.placedWheel = wheel;
    const touch = document.documentElement.classList.contains("touch");
    if (!touch) {
      // bottom up: subtitles keep the base; the prompt keeps its slot (84 px) unless wrapped subtitles reach it; the
      // toast sits over the prompt (or its empty slot) and over the social line when that shows
      const vis = (e: HTMLElement | null) => !!e && e.offsetParent !== null && getComputedStyle(e).display !== "none";
      const gapTo = (e: HTMLElement) => innerHeight - e.getBoundingClientRect().top; // px from the bottom edge to its top
      const subs = document.querySelector<HTMLElement>(".subs");
      const subH = subs && !subs.classList.contains("off") && subs.childElementCount ? gapTo(subs) : 0;
      const pb = Math.max(84, Math.round(subH + 6));
      const pbs = pb === 84 ? "" : `${pb}px`;
      if (this.prompt.style.bottom !== pbs) this.prompt.style.bottom = pbs;
      let tb = Math.max(128, pb + 44);
      if (this.prompt.style.display === "block") tb = Math.max(tb, Math.round(gapTo(this.prompt) + 6));
      const so = document.querySelector<HTMLElement>(".so-line");
      if (vis(so)) tb = Math.max(tb, Math.round(gapTo(so!) + 6));
      // a choice wheel is open: the speaker's line hangs below the wheel (choiceWheel.ts), and the toast below that
      const below = this.prompt.style.display === "block" ? this.prompt.getBoundingClientRect().bottom : 0;
      const tts = wheel ? `${Math.round(below + 6)}px` : "";
      const tbs = wheel ? "auto" : tb === 128 ? "" : `${tb}px`;
      if (this.toasts.style.bottom !== tbs) this.toasts.style.bottom = tbs;
      if (this.toasts.style.top !== tts) this.toasts.style.top = tts;
    }
    let w = "";
    const chat = document.querySelector<HTMLElement>(".net-chat");
    if (chat && chat.offsetParent !== null && [...chat.children].some((c) => (c as HTMLElement).offsetHeight > 0 && getComputedStyle(c).opacity !== "0")) {
      const r = chat.getBoundingClientRect();
      const free = innerWidth - 2 * (r.right + 12);
      w = `${Math.round(Math.max(320, Math.min(560, free)))}px`;
    }
    // the phone open (right side): the stack centres in the room left of it (touch: the toasts hang left of it)
    const ph = document.querySelector<HTMLElement>(".ph.show");
    const pr = ph ? ph.getBoundingClientRect() : null;
    let left = "",
      right = "",
      pleft = "";
    if (pr && pr.width) {
      if (touch) right = `${Math.round(innerWidth - pr.left + 10)}px`;
      else {
        left = pleft = `${Math.round(pr.left / 2)}px`;
        w = `${Math.round(Math.max(280, Math.min(560, pr.left - 40)))}px`;
      }
    }
    if (this.toasts.style.getPropertyValue("--toast-w") !== w) this.toasts.style.setProperty("--toast-w", w || null);
    if (this.toasts.style.left !== left) this.toasts.style.left = left;
    if (this.toasts.style.right !== right) this.toasts.style.right = right;
    if (this.prompt.style.left !== pleft) this.prompt.style.left = pleft;
    const pmw =
      !touch && (w || pleft) ? `${Math.round(pleft ? pr!.left - 40 : Math.max(320, innerWidth - 2 * (chat!.getBoundingClientRect().right + 12)))}px` : ""; // beside chat lines / the phone
    if (this.prompt.style.maxWidth !== pmw) this.prompt.style.maxWidth = pmw;
    // a lesser line on screen when a choice wheel opens waits for it to close
    if (wheel && this.cur?.t.after) this.holdCur();
    // the pump for lesser lines held while the phone or a choice wheel was open (the fade timer in hideCur pumps the rest)
    this.pump();
    const ci = document.querySelector<HTMLElement>(".net-chat-in");
    this.chatOpen = !!ci && ci.offsetParent !== null && getComputedStyle(ci).display !== "none";
  }
  private chatOpen = false;
  private placedWheel = false;
  private cur: { e: HTMLDivElement; t: Toast; at: number; outT: number } | null = null;

  toast(t: Toast): void {
    const text = stripEmoji(t.text);
    if ((this.cur && this.cur.e.textContent === text) || this.queue.some((q) => stripEmoji(q.text) === text)) return;
    // the phone or a choice wheel is open: a lesser line (a standing tip, the pack how-to) waits until it closes
    if (t.after && !this.cur && lesserWait()) return void this.queue.push(t);
    if (this.cur && t.kind === "bad" && !t.after) {
      this.hideCur(0);
      return this.show(t);
    }
    if (this.cur) {
      // a lesser line just waits its turn; an ordinary one goes ahead of the lesser ones
      this.queue.splice(joinAt(this.queue, t), 0, t);
      if (t.after) return;
      // others waiting: the one on screen stays only as long as it takes to read
      const c = this.cur.t,
        read = c.life ? 4500 : 1800 + c.text.length * 25;
      this.hideCur(Math.max(0, this.cur.at + read - performance.now()));
      return;
    }
    this.show(t);
  }

  private show(t: Toast): void {
    const e = el("div", `panel toast ${t.kind}`, this.toasts);
    e.textContent = stripEmoji(t.text);
    if (t.html) e.innerHTML = t.html; // trusted markup (keycaps); the text stays the dedupe key
    if (t.tap) {
      // an offer: click / tap it (44 px on touch)
      const tap = t.tap;
      e.classList.add("act");
      e.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.hideCur(0);
        tap();
      });
      e.addEventListener(
        "touchend",
        (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          this.hideCur(0);
          tap();
        },
        { passive: false },
      );
    }
    e.title = e.textContent ?? ""; // long ones are clamped to two lines (style.css); the full text stays in the DOM
    const life = t.life ?? Math.min(5500, 2500 + t.text.length * 25); // life: a longer one-off (the first card pack)
    this.cur = { e, t, at: performance.now(), outT: 0 };
    this.hideCur(life);
  }

  /** the next line, if none is on screen: lesser lines wait while the phone or a choice wheel is open, ordinary ones
   *  pass them */
  private pump(): void {
    if (this.cur) return;
    const i = nextAt(this.queue, lesserWait());
    if (i >= 0) this.show(this.queue.splice(i, 1)[0]);
  }

  /** the lesser line on screen goes back ahead of the other lesser lines, to be read in full once the choice wheel
   *  closes (ordinary lines keep passing it) */
  private holdCur(): void {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    c.e.remove();
    this.queue.splice(backAt(this.queue), 0, c.t);
  }

  /** the toast on screen fades out in `ms` (never later than already planned); the next one follows the fade */
  private hideCur(ms: number): void {
    const c = this.cur;
    if (!c) return;
    const due = performance.now() + ms;
    if (c.outT && due >= c.outT) return;
    c.outT = due;
    window.clearTimeout((c.e as { _t?: number })._t);
    (c.e as { _t?: number })._t = window.setTimeout(() => {
      c.e.classList.add("out");
      if (this.cur === c) this.cur = null;
      window.setTimeout(() => c.e.remove(), 450);
      window.setTimeout(() => {
        this.pump();
      }, 200); // the next one after the fade
    }, ms);
  }
}

const choiceUp = (): boolean => document.documentElement.classList.contains("choice-open");
/** the phone or a choice wheel covers the middle of the screen: lesser lines wait */
const lesserWait = (): boolean => choiceUp() || !!document.querySelector(".ph.show");

/** Key names get a keycap; any other <b> (e.g. "POLIISI!") is just bold. */
const KEY_RE = /^(Hold )?([A-Z0-9]|Space|Shift|Esc|Enter|Tab|Backspace|Click|LMB|RMB|[←→↑↓]|[A-Z] ?\/ ?[A-Z])$/;
function promptHtml(p: string): string {
  const html = stripEmoji(p)
    .replace(/<b>([^<]*)<\/b>/g, (m, t: string) => (KEY_RE.test(t) ? m : `<strong>${t}</strong>`))
    .replace(/<\/b>:/g, '</b><i class="kc-sep">:</i>'); // hidden ":" keeps the text "E: Enter"
  return html
    .split(" · ")
    .map((part, i) => `<span class="prompt-part">${i ? '<i class="prompt-sep"> · </i>' : ""}${part}</span>`)
    .join("");
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
