/** Heads-up display: clock, stats, speed, piste, prompt, toast feed. */
import { clockString, day, type SimState, type Toast } from "../sim";
import { DIFFICULTY_COLOR, type PisteData } from "../types";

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

  constructor(parent: HTMLElement) {
    this.root = el("div", "ui", parent);
    const tl = el("div", "panel hud-tl", this.root);
    this.clock = el("div", "hud-clock", tl);
    for (const [k, label, color] of [
      ["energy", "Energy", "linear-gradient(90deg,#f6d365,#fda085)"],
      ["warmth", "Warmth", "linear-gradient(90deg,#4facfe,#ff8a5c)"],
      ["intox", "Intoxication", "linear-gradient(90deg,#a18cd1,#fbc2eb)"],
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
    hf.style.background = "linear-gradient(90deg,#ffb347,#ff3b3b)";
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
    el("div", "panel hud-hint", this.root, "H help · M map");
    this.toasts = el("div", "toasts", this.root);
  }

  update(s: SimState, piste: PisteData | null, prompt: string, showLockHint: boolean): void {
    const st = s.stats;
    const p = s.player;
    setHTML(this.clock, `${clockString(s)}<small>Day ${day(s)} · December</small>`);
    const set = (k: string, v: number, label: string) => {
      this.bars[k].fill.style.width = `${Math.round(v)}%`;
      setText(this.bars[k].label, label);
    };
    set("energy", st.energy, `Energy ${Math.round(st.energy)}`);
    set("warmth", st.warmth, `Warmth ${Math.round(st.warmth)}${st.warmth < 20 ? " — freezing!" : ""}`);
    const tier = st.intox < 10 ? "sober" : st.intox < 30 ? "tipsy" : st.intox < 55 ? "merry" : st.intox < 75 ? "drunk" : "legendary";
    set("intox", st.intox, `Intoxication ${Math.round(st.intox)} · ${tier}${st.hangover > 10 ? " · hungover" : ""}`);
    const br = s.brawl;
    const heat = br ? br.heat : 0;
    if (heat > 0.5 || (br && br.policeComing)) {
      this.heat.style.display = "";
      set("heat", heat, `Heat ${Math.round(heat)}${br?.policeComing ? " · POLIISI COMING" : heat > 45 ? " · people are calling" : ""} · Dignity ${Math.round(br?.dignity ?? 100)}`);
    } else if (this.heat.style.display !== "none") this.heat.style.display = "none";
    setText(this.money, `€${Math.round(st.money)}`);
    setText(this.fun, `Fun ★ ${Math.floor(st.fun)}`);
    setHTML(this.items, `<span class="${st.hasSkis ? "on" : ""}">Skis</span><span class="${st.hasLiftPass ? "on" : ""}">Lift pass</span>`);

    setText(this.mode, MODE_LABEL[p.mode] + (p.mode === "lift" && p.fastForward ? " ▶▶" : ""));
    if (p.mode === "ski" || p.mode === "lift" || p.mode === "crashed") {
      setHTML(this.speed, `${Math.round(p.speed * 3.6)}<small> km/h</small>`);
    } else setHTML(this.speed, "");
    if (p.mode === "ski" || p.mode === "crashed") {
      if (piste) {
        const name = piste.name || "Unnamed piste";
        setHTML(this.piste, `<span class="dot" style="background:${DIFFICULTY_COLOR[piste.difficulty]}"></span>${escapeHtml(name)}`);
      } else setHTML(this.piste, `<span class="dot" style="background:#fff"></span>Off-piste`);
    } else setHTML(this.piste, "");

    if (prompt) {
      setHTML(this.prompt, prompt);
      this.prompt.style.display = "block";
    } else this.prompt.style.display = "none";
    this.lockHint.style.display = showLockHint ? "block" : "none";
  }

  toast(t: Toast): void {
    const e = el("div", `panel toast ${t.kind}`, this.toasts);
    e.textContent = t.text;
    while (this.toasts.children.length > 5) this.toasts.firstElementChild!.remove();
    const life = 4500 + t.text.length * 40;
    setTimeout(() => e.classList.add("out"), life);
    setTimeout(() => e.remove(), life + 700);
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
