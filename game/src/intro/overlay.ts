// DOM overlay for the intro: captions, credits, title cards, flashes, fades and the skip hint.
// Items are declarative (start/end in intro seconds); CSS animations get a negative delay on mount so
// that seeking (debug page) shows the right animation phase.

const CSS = /* css */ `
.lsi-root{position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:9000;overflow:hidden;
  font-family:Impact,"Haettenschweiler","Arial Narrow Bold","Arial Black",sans-serif;-webkit-font-smoothing:antialiased}
.lsi-root *{box-sizing:border-box}
.lsi-fade{position:absolute;inset:0;background:#000;opacity:0}
.lsi-flash{position:absolute;inset:0;background:#fff;opacity:0}
.lsi-ink{color:#ffd400;-webkit-text-stroke:.07em #000;paint-order:stroke fill;
  text-shadow:.06em .06em 0 #000,.11em .11em 0 #ff2d7a}
.lsi-hint{position:absolute;right:2.2vw;bottom:2.2vh;font:700 13px/1 "Arial Black",Arial,sans-serif;letter-spacing:.12em;
  color:#fff;background:rgba(0,0,0,.55);padding:8px 12px;border:2px solid #fff;transform:skewX(-10deg);opacity:.85;
  animation:lsi-pulse 1.6s ease-in-out infinite}
.lsi-hint b{color:#ffd400}
@keyframes lsi-pulse{50%{opacity:.45}}

.lsi-place{position:absolute;left:6vw;top:34vh;color:#fff;font-family:"Arial Black",Arial,sans-serif;text-transform:uppercase}
.lsi-place .l1{font-size:clamp(20px,3.4vw,54px);letter-spacing:.04em;font-family:Impact,"Arial Black",sans-serif}
.lsi-place .l2{font-size:clamp(14px,2vw,30px);color:#7fe3ff;margin-top:.4em;letter-spacing:.2em}
.lsi-place .l3{font-size:clamp(11px,1.1vw,17px);color:#ffd400;margin-top:1.1em;letter-spacing:.08em;font-family:Arial,sans-serif;font-weight:700}
.lsi-place span{opacity:0;animation:lsi-type .01s linear forwards}
@keyframes lsi-type{to{opacity:1}}

.lsi-cap{position:absolute;font-size:clamp(48px,10vw,170px);line-height:.9;letter-spacing:.01em;white-space:nowrap;
  transform-origin:50% 60%;animation:lsi-slam .32s cubic-bezier(.2,1.6,.4,1) both}
@keyframes lsi-slam{0%{transform:translate(-50%,-50%) scale(3.4) rotate(-18deg);opacity:0}
  55%{opacity:1}100%{transform:translate(-50%,-50%) scale(1) rotate(var(--rot,-6deg));opacity:1}}
.lsi-cap.out{animation:lsi-out .18s ease-in both}
@keyframes lsi-out{to{transform:translate(-50%,-50%) scale(.2) rotate(20deg);opacity:0}}

.lsi-credit{position:absolute;transform:translate(-50%,-50%) skewX(-12deg) rotate(-4deg);text-align:left;
  animation:lsi-slide .35s cubic-bezier(.2,1.4,.4,1) both}
.lsi-credit .role{font:italic 900 clamp(12px,1.4vw,22px)/1 "Arial Black",Arial,sans-serif;color:#fff;letter-spacing:.12em;
  text-transform:uppercase;text-shadow:2px 2px 0 #000}
.lsi-credit .name{font-size:clamp(26px,3.6vw,62px);line-height:1;margin-top:.12em;text-transform:uppercase}
@keyframes lsi-slide{0%{transform:translate(-160%,-50%) skewX(-30deg) rotate(-4deg);opacity:0}
  100%{transform:translate(-50%,-50%) skewX(-12deg) rotate(-4deg);opacity:1}}

.lsi-card{position:absolute;left:5vw;bottom:12vh;transform:rotate(-5deg);transform-origin:0 100%}
.lsi-card .starring{font:italic 900 clamp(14px,1.6vw,26px)/1 "Arial Black",Arial,sans-serif;color:#fff;letter-spacing:.3em;
  text-shadow:3px 3px 0 #000;margin-left:.3em;animation:lsi-slide2 .3s .05s both}
.lsi-card .name{font-size:clamp(56px,11vw,190px);line-height:.88;white-space:nowrap}
.lsi-card .name span{display:inline-block;animation:lsi-letter .3s cubic-bezier(.2,1.8,.4,1) both}
.lsi-card .sub{display:inline-block;margin-top:.5em;background:#fff;color:#111;padding:.25em .6em;
  font:900 clamp(14px,2vw,32px)/1 "Arial Black",Arial,sans-serif;transform:rotate(2deg) skewX(-8deg);
  box-shadow:6px 6px 0 #000;border:3px solid #000;animation:lsi-slide2 .3s both}
.lsi-card .tag{position:absolute;right:-1.5em;top:-1.6em;background:#ff2d7a;color:#fff;padding:.3em .55em;
  font:900 clamp(11px,1.1vw,18px)/1 "Arial Black",Arial,sans-serif;transform:rotate(12deg);border:3px solid #000;
  box-shadow:4px 4px 0 #000;animation:lsi-letter .3s both}
@keyframes lsi-letter{0%{transform:translateY(-120%) scale(2) rotate(var(--r,0deg));opacity:0}
  100%{transform:translateY(0) scale(1) rotate(var(--r,0deg));opacity:1}}
@keyframes lsi-slide2{0%{transform:translateX(-60vw) rotate(2deg) skewX(-8deg);opacity:0}100%{opacity:1}}

.lsi-title{position:absolute;left:56%;top:38%;transform:translate(-50%,-50%);text-align:center;white-space:nowrap}
.lsi-title .t1,.lsi-title .t2{display:block;line-height:.86;animation:lsi-big .4s cubic-bezier(.2,1.6,.4,1) both}
.lsi-title .t1{font-size:clamp(70px,15vw,260px);transform:rotate(-4deg)}
.lsi-title .t2{font-size:clamp(40px,8.4vw,150px);color:#fff;text-shadow:.06em .06em 0 #000,.11em .11em 0 #18c8ff;
  transform:rotate(-4deg) skewX(-10deg)}
.lsi-title .sub{display:inline-block;margin-top:1.1em;font:italic 900 clamp(14px,1.9vw,30px)/1 "Arial Black",Arial,sans-serif;
  color:#fff;letter-spacing:.06em;background:#000;padding:.4em .8em;transform:rotate(-2deg);
  border-left:.4em solid #ffd400;animation:lsi-slide2 .35s both}
@keyframes lsi-big{0%{transform:scale(4) rotate(-20deg);opacity:0}100%{opacity:1}}

.lsi-pow{position:absolute;transform:translate(-50%,-50%) rotate(var(--rot,-8deg));padding:1.1em 1.5em;
  font-size:clamp(22px,3.6vw,60px);line-height:1;white-space:nowrap;background:var(--bg,#fff15a);
  clip-path:polygon(50% 0,61% 22%,85% 6%,78% 33%,100% 40%,80% 55%,96% 80%,70% 72%,62% 100%,48% 78%,30% 98%,28% 72%,2% 82%,18% 56%,0 38%,24% 32%,14% 6%,38% 22%);
  animation:lsi-pop .22s cubic-bezier(.2,1.8,.4,1) both}
.lsi-pow span{display:block;color:#fff;-webkit-text-stroke:.08em #000;paint-order:stroke fill;text-shadow:.06em .06em 0 #000}
@keyframes lsi-pop{0%{transform:translate(-50%,-50%) scale(.1) rotate(30deg)}100%{transform:translate(-50%,-50%) scale(1) rotate(var(--rot,-8deg))}}
.lsi-count{position:absolute;font-size:clamp(34px,6vw,100px);line-height:1;white-space:nowrap;
  animation:lsi-pop .2s cubic-bezier(.2,1.8,.4,1) both}
.lsi-lids::before,.lsi-lids::after{content:"";position:absolute;left:0;right:0;height:0;background:#000;
  animation:lsi-blink var(--dur,.6s) ease-in both}
.lsi-lids{position:absolute;inset:0}
.lsi-lids::before{top:0}.lsi-lids::after{bottom:0}
@keyframes lsi-blink{0%{height:0}25%{height:38%}35%{height:12%}60%{height:44%}70%{height:30%}100%{height:51%}}
`;

export interface OverlayItem {
  start: number;
  end: number;
  build(): HTMLElement;
  el?: HTMLElement;
  outAt?: number; // add .out class this many seconds before end
}

function animate(el: HTMLElement, sinceStart: number): void {
  // shift every animation so that it is already `sinceStart` seconds in
  const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>("*"))];
  for (const e of all) {
    const cs = getComputedStyle(e);
    if (cs.animationName === "none") continue;
    const delays = cs.animationDelay.split(",").map((d) => parseFloat(d) || 0);
    e.style.animationDelay = delays.map((d) => `${d - sinceStart}s`).join(",");
  }
}

export class Overlay {
  readonly root: HTMLDivElement;
  private style: HTMLStyleElement;
  private fadeEl: HTMLDivElement;
  private fadeOverEl: HTMLDivElement;
  private flashEl: HTMLDivElement;
  readonly hint: HTMLDivElement;
  private items: OverlayItem[] = [];

  constructor(parent: HTMLElement) {
    this.style = document.createElement("style");
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root = document.createElement("div");
    this.root.className = "lsi-root";
    this.fadeEl = document.createElement("div");
    this.fadeEl.className = "lsi-fade";
    this.fadeEl.style.opacity = "1";
    this.fadeOverEl = document.createElement("div");
    this.fadeOverEl.className = "lsi-fade";
    this.flashEl = document.createElement("div");
    this.flashEl.className = "lsi-flash";
    this.hint = document.createElement("div");
    this.hint.className = "lsi-hint";
    this.setHint(false);
    this.root.append(this.fadeEl, this.flashEl, this.fadeOverEl, this.hint);
    parent.appendChild(this.root);
  }

  setHint(needSound: boolean): void {
    this.hint.innerHTML = needSound ? "CLICK FOR SOUND &nbsp;·&nbsp; PRESS <b>SPACE</b> TO SKIP" : "PRESS <b>SPACE</b> TO SKIP";
  }

  add(item: OverlayItem): void {
    this.items.push(item);
  }

  /** fadeUnder darkens the picture but not the text; fadeOver covers everything but the hint. */
  update(t: number, fadeUnder: number, fadeOver: number, flash: number): void {
    this.fadeEl.style.opacity = String(fadeUnder);
    this.fadeOverEl.style.opacity = String(fadeOver);
    this.flashEl.style.opacity = String(flash);
    for (const it of this.items) {
      const on = t >= it.start && t < it.end;
      if (on && !it.el) {
        it.el = it.build();
        this.root.insertBefore(it.el, this.fadeOverEl);
        animate(it.el, t - it.start);
      } else if (!on && it.el) {
        it.el.remove();
        it.el = undefined;
      }
      if (on && it.el && it.outAt !== undefined && t > it.end - it.outAt) it.el.classList.add("out");
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}

// ---------------------------------------------------------------- builders

const h = (html: string): HTMLElement => {
  const d = document.createElement("div");
  d.innerHTML = html.trim();
  return d.firstElementChild as HTMLElement;
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Typewriter location card. */
export function placeCard(l1: string, l2: string, l3: string, cps = 28): () => HTMLElement {
  return () => {
    let i = 0;
    const type = (s: string) =>
      Array.from(s)
        .map((c) => `<span style="animation-delay:${(i++ / cps).toFixed(3)}s">${c === " " ? "&nbsp;" : esc(c)}</span>`)
        .join("");
    return h(`<div class="lsi-place"><div class="l1">${type(l1)}</div><div class="l2">${type(l2)}</div><div class="l3">${type(l3)}</div></div>`);
  };
}

/** Big slammed caption, x/y in % of the screen (centre). */
export function caption(text: string, x: number, y: number, rot = -6, color?: string): () => HTMLElement {
  return () => {
    const el = h(`<div class="lsi-cap lsi-ink">${esc(text)}</div>`);
    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.setProperty("--rot", rot + "deg");
    if (color) el.style.color = color;
    return el;
  };
}

/** Slanted credit (role + name). */
export function credit(role: string, name: string, x: number, y: number): () => HTMLElement {
  return () => {
    const el = h(`<div class="lsi-credit"><div class="role">${esc(role)}</div><div class="name lsi-ink">${esc(name)}</div></div>`);
    el.style.left = x + "%";
    el.style.top = y + "%";
    return el;
  };
}

/** Character title card for the freeze-frame. */
export function titleCard(name: string, sub: string, tag: string): () => HTMLElement {
  return () => {
    const letters = Array.from(name)
      .map((c, i) => {
        const r = ((i * 37) % 9) - 4;
        return c === " "
          ? "<span>&nbsp;</span>"
          : `<span style="--r:${r}deg;animation-delay:${(0.12 + i * 0.035).toFixed(3)}s">${esc(c)}</span>`;
      })
      .join("");
    return h(`<div class="lsi-card">
      <div class="starring">— STARRING —</div>
      <div class="name lsi-ink">${letters}</div>
      <div class="sub" style="animation-delay:.55s">${esc(sub)}</div>
      <div class="tag" style="animation-delay:.9s">${esc(tag)}</div>
    </div>`);
  };
}

export function bigTitle(t1: string, t2: string, sub: string): () => HTMLElement {
  return () =>
    h(`<div class="lsi-title">
      <span class="t1 lsi-ink">${esc(t1)}</span>
      <span class="t2 lsi-ink" style="animation-delay:.3s">${esc(t2)}</span>
      <span class="sub" style="animation-delay:1.1s">${esc(sub)}</span>
    </div>`);
}

/** Comic sound-effect burst ("POW!"). */
export function pow(text: string, x: number, y: number, rot = -8, bg = "#fff15a"): () => HTMLElement {
  return () => {
    const el = h(`<div class="lsi-pow"><span>${esc(text)}</span></div>`);
    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.setProperty("--rot", rot + "deg");
    el.style.setProperty("--bg", bg);
    return el;
  };
}

/** Small slammed counter text ("3..."). */
export function counter(text: string, x: number, y: number, color = "#ffd400"): () => HTMLElement {
  return () => {
    const el = h(`<div class="lsi-count lsi-ink">${esc(text)}</div>`);
    el.style.left = x + "%";
    el.style.top = y + "%";
    el.style.color = color;
    return el;
  };
}

/** Eyelids closing (blackout). */
export function eyelids(dur: number): () => HTMLElement {
  return () => {
    const el = h(`<div class="lsi-lids"></div>`);
    el.style.setProperty("--dur", dur + "s");
    return el;
  };
}
