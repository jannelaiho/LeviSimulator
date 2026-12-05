/** Heads-up display: clock, stats, speed, piste, prompt, toast feed. */
import { SKIFUN_ENABLED } from "../sim/skifunFlag"; // (skifun)
import { clockString, type SimState, type Toast } from "../sim";
import { DIFFICULTY_COLOR, type PisteData } from "../types";
import { stripEmoji } from "./theme";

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
    for (const [k, label, color] of [
      ["intox", "Intoxication", "var(--drunk)"],
    ] as const) {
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

    setText(this.mode, (p.butt && p.mode === "ski" ? "Butt-sliding" : MODE_LABEL[p.mode]) + (p.mode === "lift" && p.fastForward ? " ▶▶" : ""));
    // (skifun) top speed of this run (since you last got off a lift / took the skis off), shown once it's a real run
    if (SKIFUN_ENABLED && p.mode === "ski" && !p.butt) this.runTop = Math.max(this.runTop, p.speed * 3.6);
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

    if (prompt) {
      // keycap + hidden ":" (the text still reads "E: Enter" for tests / screen readers)
      setHTML(this.prompt, promptHtml(prompt));
      this.prompt.style.display = "block";
    } else this.prompt.style.display = "none";
    // "click to grab the mouse": a few seconds, then it gets out of the way (keyboard-only works fine)
    const now = performance.now();
    if (!this.shownAt) this.shownAt = now;
    if (!showLockHint) this.lockSince = 0;
    else if (!this.lockSince) this.lockSince = now;
    this.lockHint.style.display = showLockHint && now - this.lockSince < 5000 ? "block" : "none";
    this.hint.style.display = now - this.shownAt < 15000 ? "" : "none"; // (minhud) was 60 s
  }

  toast(t: Toast): void {
    const e = el("div", `panel toast ${t.kind}`, this.toasts);
    e.textContent = stripEmoji(t.text);
    // fewer, shorter messages: the same text twice in a row only shows once, max 3 on screen
    const last = this.toasts.children[this.toasts.children.length - 2] as HTMLElement | undefined;
    if (last && last.textContent === e.textContent && !last.classList.contains("out")) return void e.remove();
    while (this.toasts.children.length > 2) this.toasts.firstElementChild!.remove(); // (minhud) was 3
    e.title = e.textContent ?? ""; // long ones are clamped to two lines (style.css); the full text stays in the DOM
    const life = Math.min(5500, 2500 + t.text.length * 25);
    setTimeout(() => e.classList.add("out"), life);
    setTimeout(() => e.remove(), life + 700);
  }
}

/** Key names get a keycap; any other <b> (e.g. "POLIISI!") is just bold. */
const KEY_RE = /^(Hold )?([A-Z0-9]|Space|Shift|Esc|Enter|Tab|Backspace|Click|LMB|RMB|[←→↑↓]|[A-Z] ?\/ ?[A-Z])$/;
function promptHtml(p: string): string {
  return stripEmoji(p)
    .replace(/<b>([^<]*)<\/b>/g, (m, t: string) => (KEY_RE.test(t) ? m : `<strong>${t}</strong>`))
    .replace(/<\/b>:/g, '</b><i class="kc-sep">:</i>'); // hidden ":" keeps the text "E: Enter"
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
