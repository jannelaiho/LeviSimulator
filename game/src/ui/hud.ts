import { calmMotion } from "../comfort/motion";
import { CountTo } from "./countTo";
import { keyText, withKeyLayout } from "./keyLayout";
import { clockString, type SimState, type Toast } from "../sim";
import { showWarning } from "./hudQuiet";
import { interestBar } from "./policeInterest";
import { DIFFICULTY_COLOR, type PisteData } from "../types";
import { pisteNumberAndName } from "../world/pisteLabel";
import { promptHtml, promptText } from "./promptHtml";
import { setHTML, setText } from "./setHtml";
import { promptSpot, toastSpot, widthBeside } from "./promptSpot";
import { stripEmoji } from "./theme";
import { onTouch } from "./touchTexts";
import { PHONE, TOUCH } from "./device";
import { backAt, isBeat, joinAt, nextAt, takeTurn } from "./toastQueue";
import { sledSim } from "../sledhill/simHook";
import { sceneTaken } from "../cutscene/holdSkip";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  parent?.append(e);
  return e;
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
  private promptOff = 0;
  private lockHint: HTMLDivElement;
  private toasts: HTMLDivElement;
  private heat: HTMLDivElement;
  private hint: HTMLDivElement;
  private bl: HTMLDivElement;
  private intoxBar: HTMLDivElement;
  private shownAt = 0;
  private lockSince = 0;

  constructor(parent: HTMLElement) {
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
    this.heat = el("div", "bar hud-heat", tl);
    const hl = el("div", "", this.heat, "Poliisi interest");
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
    this.hint = el("div", "panel hud-hint", this.root, "");
    withKeyLayout(() => (this.hint.textContent = keyText("H help · M map")));
    this.bl = bl;
    this.intoxBar = this.bars.intox.fill.parentElement!.parentElement as HTMLDivElement;
    this.intoxBar.style.display = "none";
    this.toasts = el("div", "toasts", this.root);
  }

  private purse = new CountTo();
  private lastMoney = NaN;
  private moneyUntil = 0;
  private runTop = 0;
  update(s: SimState, piste: PisteData | null, prompt: string, showLockHint: boolean): void {
    const st = s.stats;
    const p = s.player;
    if (this.root.classList.contains("pregame")) this.root.classList.remove("pregame");
    setHTML(this.clock, clockString(s));
    const set = (k: string, v: number, label: string) => {
      this.bars[k].fill.style.width = `${Math.round(v)}%`;
      setText(this.bars[k].label, label);
    };
    this.intoxBar.style.display = st.intox >= 5 || st.hangover > 10 ? "" : "none";
    const tier = st.intox < 10 ? "sober" : st.intox < 30 ? "tipsy" : st.intox < 55 ? "merry" : st.intox < 75 ? "drunk" : "legendary";
    set("intox", st.intox, `Intoxication ${Math.round(st.intox)} · ${tier}${st.hangover > 10 ? " · hungover" : ""}`);
    const br = s.brawl;
    const heat = br ? br.heat : 0;
    if (interestBar(s)) {
      showWarning(this.heat, true);
      set("heat", heat, `Poliisi interest ${Math.round(heat)}${br?.policeComing ? " · on the way" : ""}`);
    } else showWarning(this.heat, false);
    const euros = Math.floor(st.money);
    const nowM = performance.now();
    if (euros !== this.lastMoney) {
      this.lastMoney = euros;
      this.moneyUntil = nowM + 4500;
    }
    this.money.parentElement!.classList.toggle("idle", nowM > this.moneyUntil);
    setText(this.money, `€${this.purse.value(euros, nowM, calmMotion())}`);
    const pt = s.party && s.party.day === Math.floor(s.time / 1440) + 1 ? s.party.today : 0;
    setText(this.fun, pt ? `${pt} drink${pt === 1 ? "" : "s"} today` : "");
    this.fun.style.display = "none";
    this.items.style.display = "none";

    setText(
      this.mode,
      (p.butt && p.mode === "ski" ? (sledSim.label ?? "Butt-sliding") : MODE_LABEL[p.mode]) +
        (p.mode === "lift" && (p.fastForward || p.hurriedFor !== undefined) ? " ▶▶" : ""),
    );
    if (p.mode === "ski" && !p.butt) this.runTop = Math.max(this.runTop, p.speed * 3.6);
    else if (p.mode !== "crashed") this.runTop = 0;
    if (p.mode === "ski" || p.mode === "lift" || p.mode === "crashed") {
      const top = this.runTop >= 25 && p.mode !== "lift" && this.runTop - p.speed * 3.6 >= 3 ? ` · top ${Math.round(this.runTop)}` : "";
      setHTML(this.speed, `${Math.round(p.speed * 3.6)}<small> km/h${top}</small>`);
    } else setHTML(this.speed, "");
    if (p.mode === "ski" || p.mode === "crashed") {
      if (piste) {
        if (piste !== this.namedPiste) {
          this.namedPiste = piste;
          this.pisteHtml = `<span class="dot" data-run="${piste.difficulty}" style="background:${DIFFICULTY_COLOR[piste.difficulty]}"></span>${escapeHtml(pisteNumberAndName(piste))}`;
        }
        setHTML(this.piste, this.pisteHtml);
      } else setHTML(this.piste, `<span class="dot" style="background:#fff"></span>Off-piste`);
    } else setHTML(this.piste, "");
    this.bl.style.display = p.mode === "ski" || p.mode === "crashed" ? "" : "none";

    this.placeToasts();
    if (this.chatOpen) prompt = "";
    if (prompt) {
      setHTML(this.prompt, promptHtml(prompt, !TOUCH));
      this.prompt.style.display = "block";
      this.prompt.style.opacity = "1";
      this.promptOff = 0;
    } else if (this.prompt.style.display === "block") {
      const t = performance.now();
      if (!this.promptOff) (this.promptOff = t), (this.prompt.style.opacity = "0");
      else if (t - this.promptOff > 380) {
        this.prompt.style.display = "none";
        setHTML(this.prompt, "");
        this.promptOff = 0;
      }
    }
    this.hideEcho();
    const now = performance.now();
    if (!this.shownAt) this.shownAt = now;
    if (!showLockHint) this.lockSince = 0;
    else if (!this.lockSince) this.lockSince = now;
    this.lockHint.style.display = showLockHint && now - this.lockSince < 5000 ? "block" : "none";
    this.hint.style.display = now - this.shownAt < 15000 ? "" : "none";
  }

  private queue: Toast[] = [];
  private placeT = 0;
  private namedPiste: PisteData | null = null;
  private pisteHtml = "";
  private placeToasts(): void {
    const now = performance.now();
    const wheel = choiceUp();
    if (now - this.placeT < 200 && wheel === this.placedWheel) return;
    this.placeT = now;
    this.placedWheel = wheel;
    const touch = document.documentElement.classList.contains("touch");
    const chat = document.querySelector<HTMLElement>(".net-chat");
    const chatUp =
      !!chat && chat.offsetParent !== null && [...chat.children].some((c) => (c as HTMLElement).offsetHeight > 0 && getComputedStyle(c).opacity !== "0");
    const chatRight = chatUp ? chat.getBoundingClientRect().right : 0;
    const ph = document.querySelector<HTMLElement>(touch ? ".ph.show,.vc-pip.show" : ".ph.show");
    const pr = ph ? ph.getBoundingClientRect() : null;
    if (!touch) {
      const vis = (e: HTMLElement | null) => !!e && e.offsetParent !== null && getComputedStyle(e).display !== "none";
      const gapTo = (e: HTMLElement) => innerHeight - e.getBoundingClientRect().top;
      const subs = document.querySelector<HTMLElement>(".subs");
      const subH = subs && !subs.classList.contains("off") && subs.childElementCount ? gapTo(subs) : 0;
      const slot = document.querySelector<HTMLElement>(".hud-equip")?.getBoundingClientRect();
      const beside = !!pr && pr.width > 0;
      const spot = promptSpot({
        most: beside ? pr.left - 40 : Math.min(880, innerWidth - 460),
        height: innerHeight,
        centre: beside ? pr.left / 2 : innerWidth / 2,
        bottom: Math.max(84, Math.round(subH + 6)),
        chat: beside ? 0 : chatRight,
        slot: slot?.width ? slot : null,
      });
      const pb = spot.bottom;
      const pmw = `${spot.width}px`;
      if (this.prompt.style.maxWidth !== pmw) this.prompt.style.maxWidth = pmw;
      const pbs = pb === 84 ? "" : `${pb}px`;
      if (this.prompt.style.bottom !== pbs) this.prompt.style.bottom = pbs;
      let tb = Math.max(128, pb + 44);
      if (this.prompt.style.display === "block") tb = Math.max(tb, Math.round(gapTo(this.prompt) + 6));
      const so = document.querySelector<HTMLElement>(".so-line");
      const most = Math.min(INVITE_MOST_W, innerWidth * 0.9);
      const soWidth = slot?.width ? `${widthBeside(most, innerWidth / 2, slot.left)}px` : "";
      if (so && so.style.maxWidth !== soWidth) so.style.maxWidth = soWidth;
      if (vis(so)) tb = Math.max(tb, Math.round(gapTo(so!) + 6));
      const below = this.prompt.style.display === "block" ? this.prompt.getBoundingClientRect().bottom : 0;
      const tts = wheel ? `${Math.round(below + 6)}px` : "";
      const tbs = wheel ? "auto" : tb === 128 ? "" : `${tb}px`;
      if (this.toasts.style.bottom !== tbs) this.toasts.style.bottom = tbs;
      if (this.toasts.style.top !== tts) this.toasts.style.top = tts;
    }
    if (PHONE) {
      this.holdForSong(!!document.querySelector(".kar.show"));
      const panel = (document.querySelector(".bg-hud.show,.mg.show") ?? document.querySelector(".shotski-mg"))?.getBoundingClientRect();
      const spot = toastSpot(panel?.width ? panel : null, innerWidth);
      if (this.toasts.style.width !== spot.width) this.toasts.style.width = spot.width;
      const top = spot.top && `max(${spot.top}, var(--ban-b, 0px) + 6px)`;
      if (this.toasts.style.top !== top) this.toasts.style.top = top;
    }
    let w = "";
    if (chatUp) {
      const free = innerWidth - 2 * (chatRight + 12);
      w = `${Math.round(Math.max(320, Math.min(560, free)))}px`;
    }
    const map = touch || pr?.width ? null : document.querySelector<HTMLElement>(".minimap")?.getBoundingClientRect();
    if (map?.width) {
      const want = w ? parseFloat(w) : Math.min(520, innerWidth * 0.64);
      const free = widthBeside(want, innerWidth / 2, map.left);
      if (free < want) w = `${free}px`;
    }
    let left = "",
      right = "",
      pleft = "";
    const wal = this.money.parentElement!;
    const wr = !touch && pr && pr.width && pr.top < wal.offsetTop + wal.offsetHeight ? `${Math.round(innerWidth - pr.left + 12)}px` : "";
    if (wal.style.right !== wr) wal.style.right = wr;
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
    if (wheel && this.cur?.t.after) this.holdCur();
    this.holdUnread();
    this.pump();
    const ci = document.querySelector<HTMLElement>(".net-chat-in");
    this.chatOpen = !!ci && ci.offsetParent !== null && getComputedStyle(ci).display !== "none";
  }
  private echoCur: Hud["cur"] = null;
  private echoLine: string | undefined;
  private echoWheel = false;
  /** an open wheel already says a shop's answer on its own line, so the same message is not shown twice */
  private hideEcho(): void {
    const wheel = choiceUp();
    const line = (this.prompt as HTMLElement & { _h?: string })._h;
    if (this.cur === this.echoCur && line === this.echoLine && wheel === this.echoWheel) return;
    this.echoCur = this.cur;
    this.echoLine = line;
    this.echoWheel = wheel;
    this.cur?.e.classList.toggle("echo", wheel && this.prompt.textContent === promptText(onTouch(this.cur.t.text), !TOUCH));
  }
  chatOpen = false;
  private placedWheel = false;
  private cur: { e: HTMLDivElement; t: Toast; at: number; outT: number } | null = null;

  private held: Toast[] | null = null;
  private covered = false;
  private singing = false;

  holdToasts(on: boolean): void {
    this.covered = on;
    this.hold(on || this.singing);
  }

  /** On a phone the song and its score board fill the middle, so messages wait until both are gone. */
  holdForSong(on: boolean): void {
    if (on === this.singing) return;
    this.singing = on;
    if (on) this.holdCur();
    this.hold(on || this.covered);
  }

  private hold(on: boolean): void {
    const waiting = this.held ?? [];
    this.held = on ? waiting : null;
    if (on) return;
    for (const t of waiting) if (!isBeat(t) && !this.repeats(t)) this.queue.splice(joinAt(this.queue, t), 0, t);
    this.pump();
  }

  toast(t: Toast): void {
    if (this.held) return void this.held.push(t);
    this.place(t);
  }

  private repeats(t: Toast): boolean {
    if (t.series) this.queue = this.queue.filter((q) => q.series !== t.series);
    const text = stripEmoji(t.text);
    return (!!this.cur && stripEmoji(this.cur.t.text) === text) || this.queue.some((q) => stripEmoji(q.text) === text);
  }

  private wait(t: Toast): void {
    const calm = t.kind === "bad" && !t.after ? this.queue.findIndex((q) => q.kind !== "bad") : -1;
    this.queue.splice(calm < 0 ? joinAt(this.queue, t) : calm, 0, t);
  }

  private place(t: Toast): void {
    if (this.repeats(t)) return;
    if (t.after && !this.cur && lesserWait()) return void this.queue.push(t);
    if (cardUp() && !isBeat(t)) return this.wait(t);
    if (this.cur && isBeat(t)) {
      if (isBeat(this.cur.t)) this.hideCur(0);
      else this.holdCur();
      return this.show(t);
    }
    if (this.cur && t.kind === "bad" && !t.after) {
      this.hideCur(0);
      return this.show(t);
    }
    if (this.cur) {
      this.queue.splice(joinAt(this.queue, t), 0, t);
      if (t.after) return;
      const c = this.cur.t,
        read = c.life ? 4500 : 1800 + c.text.length * 25;
      this.hideCur(Math.max(0, this.cur.at + read - performance.now()));
      return;
    }
    const next = t.kind === "bad" || isBeat(t) || !this.queue.length ? t : takeTurn(this.queue, t, lesserWait());
    if (next) this.show(next);
  }

  private show(t: Toast): void {
    const e = el("div", `panel toast ${t.kind}`, this.toasts);
    e.textContent = keyText(stripEmoji(t.text));
    if (t.html) e.innerHTML = keyText(t.html);
    e.title = e.textContent ?? "";
    const life = t.life ?? Math.min(PHONE ? 9000 : 5500, 2500 + t.text.length * 25);
    this.cur = { e, t, at: performance.now(), outT: 0 };
    this.hideCur(life);
  }

  private pump(): void {
    if (this.cur || this.held || cardUp()) return;
    const i = nextAt(this.queue, lesserWait());
    if (i >= 0) this.show(this.queue.splice(i, 1)[0]);
  }

  private holdUnread(): void {
    if (this.cur && !isBeat(this.cur.t) && performance.now() - this.cur.at < UNREAD_MS && cardUp()) this.holdCur();
  }

  private holdCur(): void {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    c.e.remove();
    this.queue.splice(c.t.after ? backAt(this.queue) : 0, 0, c.t);
  }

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
      }, 200);
    }, ms);
  }
}

/** a message a card or a film covers sooner than this comes back when it has gone */
const UNREAD_MS = 1500;
const INVITE_MOST_W = 780;
const choiceUp = (): boolean => document.documentElement.classList.contains("choice-open");
const cardUp = (): boolean => sceneTaken() || !!document.querySelector(".pop-card.show");
const lesserWait = (): boolean => choiceUp() || document.documentElement.classList.contains("drive-moving") || !!document.querySelector(".ph.show");

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
