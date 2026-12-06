/**
 * (packrip) The sealed bufo booster you tear open yourself: a foil pack drawn in CSS (crimped top and bottom,
 * a sheen that follows the tilt), a top strip that tears along the finger / mouse path with a jagged edge, foil
 * flecks, a spring-back for a half-hearted drag, then the cards slide up out of the pack as a face-down stack.
 * Presentation only: the pack's cards were rolled and saved before this view exists (see album.ts openPack).
 * Sounds are procedural one-shots on the ui bus (the game's volume settings apply).
 */
import { audio } from "../audio";
import { rnd } from "../audio/engine";
import { defSfx, sfxBurst as burst, sfxTone as tone } from "../audio/sfx";
import { TOUCH } from "../ui/device";

// ------------------------------------------------------------------ sounds (packrip)

defSfx("foilCrinkle", 6, 0.25, (e, t, out, g, p) => {
  for (let i = 0; i < 6; i++) burst(e, t + Math.random() * 0.16, out, "bandpass", rnd(3500, 8500) * p, rnd(2, 5), rnd(0.04, 0.12) * g, 0.001, rnd(0.008, 0.03));
});
// v 0 = a short chunk of tearing (while dragging), 1 = the final rip
defSfx("foilTear", 8, 0.7, (e, t, out, g, p, v) => {
  if (!v) {
    for (let i = 0; i < 3; i++) burst(e, t + i * rnd(0.012, 0.028), out, "bandpass", rnd(2400, 5200) * p, 1.5, rnd(0.07, 0.14) * g, 0.001, rnd(0.015, 0.035));
    return;
  }
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 1700 * p, 1.2, gg);
  bp.frequency.setValueAtTime(1700 * p, t);
  bp.frequency.exponentialRampToValueAtTime(4300 * p, t + 0.22);
  e.env(gg.gain, t, 0.28 * g, 0.02, 0.28);
  e.noise(t, 0.32, bp);
  for (let i = 0; i < 6; i++) burst(e, t + i * 0.034 + Math.random() * 0.01, out, "highpass", 3000 * p, 0.7, rnd(0.09, 0.18) * g, 0.001, 0.02);
});
defSfx("cardSlide", 2, 0.5, (e, t, out, g, p) => {
  const gg = e.gain(0, out);
  const bp = e.filter("bandpass", 1400 * p, 0.8, gg);
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.linearRampToValueAtTime(0.12 * g, t + 0.12);
  gg.gain.linearRampToValueAtTime(0.0001, t + 0.38);
  e.noise(t, 0.4, bp);
  burst(e, t + 0.36, out, "lowpass", 900 * p, 0.7, 0.07 * g, 0.002, 0.05, true);
});
defSfx("cardFlip", 3, 0.2, (e, t, out, g, p) => {
  burst(e, t, out, "bandpass", 2400 * p, 1.4, 0.2 * g, 0.002, 0.045);
  burst(e, t + 0.05, out, "bandpass", 1600 * p, 1.2, 0.16 * g, 0.001, 0.05);
  tone(e, t + 0.05, out, "sine", 160 * p, 0.07 * g, 0.002, 0.05, 90 * p);
});

export const sfx = (name: string, gain = 1, delay = 0, variant = 0) =>
  void audio.play(name, null, { bus: "ui", gain, delay, variant, pitch: 0.94 + Math.random() * 0.12 });

// ------------------------------------------------------------------ CSS (packrip)

const CSS = `
.bco-stage.bco-packmode{min-height:calc(var(--W) * 1.62 + 20px)}
.bco.bco-wide{display:grid;grid-template-columns:auto auto;grid-template-areas:"tag tag" "stage row" "hint row" "btns btns";align-content:center;justify-content:center;column-gap:28px;row-gap:8px}
.bco-wide .bco-tag{grid-area:tag}.bco-wide .bco-stage{grid-area:stage}.bco-wide .bco-hint{grid-area:hint}.bco-wide .bco-btns{grid-area:btns;justify-self:center}
.bco-wide .bco-row{grid-area:row;align-self:center;flex-wrap:nowrap;min-width:calc(var(--w) * 3 + 20px)}
.bco-wide .bco-stage.bco-packmode{min-height:calc(var(--W) * 1.62 + 8px)}
.bco-wide.fin{grid-template-columns:auto;grid-template-areas:"tag" "row" "hint" "btns"}
.bco-wide.fin .bco-stage{display:none}
.bco-pk-bob{position:relative;perspective:900px;animation:bco-bob 2.6s ease-in-out infinite}
.bco-pk-bob.held,.bco-pk-bob.torn{animation:none}
.bco-pk-shadow{position:absolute;left:8%;right:8%;bottom:-18px;height:28px;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.55),transparent);pointer-events:none;transition:opacity .4s}
.bco-pk-bob.torn .bco-pk-shadow{opacity:0}
.bco-pk{position:relative;width:calc(var(--W) * 1.06);height:calc(var(--W) * 1.56);touch-action:none;cursor:grab;transform-style:preserve-3d;
  transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .18s ease-out}
.bco-pk.grab{cursor:grabbing;transition:none}
.bco-pk.torn{cursor:pointer;transform:none;transition:transform .3s}
.bco-pk>div{position:absolute;inset:0}
.bco-pk-back{background:linear-gradient(#0b1f11,#17452250 30%,#123a1f);}
.bco-pk-back::after{content:"";position:absolute;left:4%;right:4%;top:0;height:22%;background:linear-gradient(rgba(0,0,0,.6),transparent)}
.bco-pk-in{clip-path:inset(-200% -40% 0 -40%)}
.bco-pk.open .bco-pk-in{clip-path:none}
.bco-pk-in>.bco-stack{position:absolute;left:calc(50% - var(--W) / 2);top:0;transform:translateY(var(--sy,0px));transition:transform .55s cubic-bezier(.2,.8,.3,1)}
.bco-pk-lay{transition:transform .45s ease-in,opacity .45s ease-in}
.bco-pk.drop .bco-pk-lay{transform:translateY(42%);opacity:0;pointer-events:none}
.bco-pk-flap{transition:none}
.bco-pk-flap.spring{transition:transform .22s cubic-bezier(.3,1.6,.5,1)}
.bco-pk-flap.fly{transition:transform .5s cubic-bezier(.2,.7,.3,1),opacity .5s ease-in;opacity:0}
.bco-pk-art{position:absolute;inset:0;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
  background:linear-gradient(90deg,rgba(255,255,255,.28) 0 1px,rgba(0,0,0,.22) 1px 3px) top/3px 7% repeat-x,
    linear-gradient(90deg,rgba(255,255,255,.28) 0 1px,rgba(0,0,0,.22) 1px 3px) bottom/3px 7% repeat-x,
    repeating-conic-gradient(from 0deg at 50% 50%,rgba(233,196,106,.16) 0 7deg,transparent 7deg 15deg),
    linear-gradient(160deg,#143b20,#2c8a3d 30%,#a5e48e 46%,#2f8a3f 58%,#103519)}
.bco-pk-art::before{content:"";position:absolute;left:6%;right:6%;top:19%;bottom:10%;border:2px solid #e9c46a;border-radius:8px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25),0 0 0 1px rgba(0,0,0,.2)}
.bco-pk-art::after{content:"";position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;
  background:linear-gradient(115deg,transparent 34%,rgba(255,255,255,.5) 46%,rgba(255,240,190,.18) 52%,transparent 62%),
    linear-gradient(115deg,transparent 22%,rgba(120,255,210,.2) 42%,rgba(160,130,255,.2) 58%,transparent 78%);
  background-size:320% 100%;background-position:var(--sx,50%) 0}
.bco-pk.idle .bco-pk-art::after{animation:bco-sheen 4.5s ease-in-out infinite}
@keyframes bco-sheen{0%,100%{background-position:15% 0}50%{background-position:85% 0}}
.bco-pk-art img{position:relative;width:52%;margin-top:6%;filter:drop-shadow(0 4px 6px rgba(0,0,0,.45))}
.bco-pk-art b{position:relative;font:700 calc(var(--W) * .14)/1 var(--f-display,system-ui);letter-spacing:.12em;color:#fff;text-shadow:0 2px 0 #1d5a2b,0 3px 6px rgba(0,0,0,.5)}
.bco-pk-art small{position:relative;font:700 calc(var(--W) * .05)/1 var(--f-display,system-ui);letter-spacing:.22em;color:#fff6d0}
.bco-pk-cut{position:absolute;left:3%;right:3%;top:var(--cut);border-top:1.5px dashed rgba(255,246,208,.6)}
.bco-pk-cut::before{content:"TEAR ▸";position:absolute;left:4%;top:-1.6em;font:700 calc(var(--W) * .038)/1 var(--f-display,system-ui);letter-spacing:.2em;color:#fff6d0;opacity:.8}
.bco-pk-notch{position:absolute;top:calc(var(--cut) - 5px);width:0;height:0;border:5px solid transparent}
.bco-pk-notch.l{left:0;border-left-color:#0d1014}
.bco-pk-notch.r{right:0;border-right-color:#0d1014}
.bco-pk-edge{position:absolute;inset:0;background:linear-gradient(90deg,#f3f6ee,#cfd8c8 50%,#f3f6ee);pointer-events:none}
.bco-fleck{position:absolute;width:5px;height:7px;background:linear-gradient(135deg,#fff6d0,#9fe08a 50%,#e9c46a);pointer-events:none;z-index:5;animation:bco-fleck .9s ease-in forwards}
@keyframes bco-fleck{from{transform:translate(0,0) rotate(0);opacity:1}to{transform:translate(var(--dx),var(--dy)) rotate(var(--rot));opacity:0}}
.bco-stack{position:relative;width:var(--W);height:calc(var(--W) * 1.4);perspective:1200px}
.bco-stack>.bco-flip{position:absolute;left:0;top:0;animation:none;z-index:var(--z);
  transform:translate(calc(var(--o) * 3px),calc(var(--o) * -3px)) rotate(calc(var(--o) * -1.4deg));transition:transform .45s cubic-bezier(.3,1.3,.5,1)}
.bco-stack>.bco-flip.open{transform:translateY(-4px) rotateY(180deg)}
.bco-stack>.bco-flip.gone{transform:translateY(45%) scale(.5);opacity:0;transition:transform .25s ease-in,opacity .25s ease-in}
.bco-stack .bco-back.g2{box-shadow:0 0 14px 2px rgba(77,147,230,.6),0 14px 30px rgba(0,0,0,.55)}
.bco-stack .bco-back.g3{box-shadow:0 0 20px 4px rgba(176,106,230,.65),0 14px 30px rgba(0,0,0,.55);animation:bco-pulse 1.4s ease-in-out infinite}
.bco-stack .bco-back.g4{box-shadow:0 0 26px 6px rgba(243,196,73,.7),0 14px 30px rgba(0,0,0,.55);animation:bco-pulse 1.1s ease-in-out infinite}
.bco.rm .bco-pk-bob,.bco.rm .bco-pk-art::after,.bco.rm .bco-back,.bco.rm .bco-row .bc{animation:none!important}
.bco.rm .bco-pk{transform:none;transition:none}
.bco.rm .bco-pk-lay{transition:opacity .25s}
.bco.rm .bco-pk.drop .bco-pk-lay{transform:none}
.bco.rm .bco-pk-in>.bco-stack{transition:opacity .25s}
.bco.rm .bco-stack>.bco-flip{transform:none;transition:none}
.bco.rm .bco-stack>.bco-flip>.face{transition:opacity .25s}
.bco.rm .bco-stack>.bco-flip>.front{transform:none;opacity:0}
.bco.rm .bco-stack>.bco-flip.open>.front{opacity:1}
.bco.rm .bco-stack>.bco-flip.open>.back{opacity:0}
.bco.rm .bco-stack>.bco-flip.gone{opacity:0}
`;

function css(): void {
  if (document.getElementById("cards-rip-css")) return;
  const st = document.createElement("style");
  st.id = "cards-rip-css";
  st.textContent = CSS;
  document.head.append(st);
}

export const reducedMotion = (): boolean => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------ the pack (packrip)

export interface RipHooks {
  /** a line for the hint under the pack */
  hint: (s: string) => void;
  /** the strip is off: the cards are about to come out (taps should wait) */
  torn: () => void;
  /** the stack is out and in place: flipping can start */
  opened: () => void;
}

const CUT = 0.14; // the tear line, fraction of the pack height
const ZIG = 3.2; // crimp tooth depth (px)
const ZT = 6; // crimp tooth period (px)
const COL = 7; // tear line resolution (px)

type St = "sealed" | "drag" | "auto" | "torn";

export class PackRip {
  private bob: HTMLDivElement;
  private pk: HTMLDivElement;
  private body: HTMLDivElement;
  private bodyEdge: HTMLDivElement;
  private flap: HTMLDivElement;
  private flapEdge: HTMLDivElement;
  private w = 0;
  private h = 0;
  private xs: number[] = [];
  private ty: number[] = [];
  private y0 = 0;
  private ext = 0;
  private dir: 1 | -1 = 1;
  private lift = 0;
  private st: St = "sealed";
  private raf = 0;
  private anim = 0;
  private timers: number[] = [];
  private dirty = false;
  // pointer
  private pid = -1;
  private sx = 0;
  private sy = 0;
  private fstart = 0;
  private moved = false;
  private lastSnd = 0;
  private lastChunk = 0;
  private flecks = 0;
  private hinted = 0;
  private nudging = false;

  constructor(
    stage: HTMLElement,
    private stack: HTMLElement,
    img: string,
    count: number,
    private rm: boolean,
    private hk: RipHooks,
  ) {
    css();
    stage.classList.add("bco-packmode");
    const art = `<div class="bco-pk-art"><img src="${img}" alt="" draggable="false"><b>BUFO</b><small>BOOSTER · ${count} CARDS</small><i class="bco-pk-cut"></i><i class="bco-pk-notch l"></i><i class="bco-pk-notch r"></i></div>`;
    this.bob = document.createElement("div");
    this.bob.className = "bco-pk-bob";
    this.bob.innerHTML =
      `<div class="bco-pk idle" style="--cut:${CUT * 100}%"><div class="bco-pk-back bco-pk-lay"></div><div class="bco-pk-in"></div>` +
      `<div class="bco-pk-body bco-pk-lay">${art}<div class="bco-pk-edge"></div></div><div class="bco-pk-flap">${art}<div class="bco-pk-edge"></div></div></div><i class="bco-pk-shadow"></i>`;
    stage.append(this.bob);
    this.pk = this.bob.querySelector(".bco-pk")!;
    this.body = this.pk.querySelector(".bco-pk-body")!;
    this.flap = this.pk.querySelector(".bco-pk-flap")!;
    this.bodyEdge = this.body.querySelector(".bco-pk-edge")!;
    this.flapEdge = this.flap.querySelector(".bco-pk-edge")!;
    this.pk.querySelector(".bco-pk-in")!.append(stack);
    this.w = this.pk.offsetWidth || 260;
    this.h = this.pk.offsetHeight || 380;
    this.y0 = this.h * CUT;
    const n = Math.ceil(this.w / COL) + 1;
    for (let i = 0; i < n; i++) {
      this.xs.push((i / (n - 1)) * this.w);
      this.ty.push(this.y0 + rnd(-1.5, 1.5));
    }
    // the stack waits inside, its top just under the tear line
    this.stack.style.setProperty("--sy", `${this.y0 + 6}px`);
    (this.pk.querySelector(".bco-pk-back") as HTMLElement).style.clipPath = this.outline();
    this.render();
    this.pk.addEventListener("pointerdown", this.down);
    this.pk.addEventListener("pointermove", this.move);
    this.pk.addEventListener("pointerup", this.up);
    this.pk.addEventListener("pointercancel", this.up);
    this.pk.addEventListener("pointerleave", this.leave);
    this.hk.hint(
      this.rm
        ? TOUCH
          ? "Tap the pack to open it"
          : "Space / click: open the pack"
        : TOUCH
          ? "Swipe across the top to tear it open"
          : "Drag across the top to tear it · Space",
    );
    if (!this.rm) this.later(() => this.st === "sealed" && !this.hinted && this.pid < 0 && this.nudge(), 5000);
  }

  /** keyboard (Space / Enter): tear it in one go */
  key(): void {
    if (this.st === "auto" && this.nudging) {
      cancelAnimationFrame(this.anim);
      this.nudging = false;
      this.ext = 0;
      this.st = "sealed";
    }
    if (this.st !== "sealed") return;
    if (this.rm) return this.openPlain();
    this.autoTear();
  }

  /** a tap / click without a drag: first a hint and a little demo, the next tap tears it */
  tap(): void {
    if (this.st !== "sealed") return;
    if (this.rm) return this.openPlain();
    if (this.hinted && performance.now() - this.hinted > 600) return this.autoTear();
    if (!this.hinted) this.nudge();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.anim);
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.st = "torn";
  }

  // ------------------------------------------------------------------ geometry

  private zt(x: number): number {
    const f = (x / ZT) % 1;
    return ZIG * (1 - Math.abs(f * 2 - 1));
  }
  /** screen x from a "from the tearing side" x */
  private X(x: number): number {
    return this.dir === 1 ? x : this.w - x;
  }
  private tyAt(x: number): number {
    const i = Math.min(this.xs.length - 2, Math.max(0, Math.floor(x / (this.w / (this.xs.length - 1)))));
    const a = this.xs[i],
      b = this.xs[i + 1];
    const k = Math.min(1, Math.max(0, (x - a) / (b - a || 1)));
    return this.ty[i] + (this.ty[i + 1] - this.ty[i]) * k;
  }
  /** points along the crimped top (from-side coords a..b), in screen px, on the crimp's own grid */
  private top(a: number, b: number, out: string[]): void {
    const sa = this.X(a),
      sb = this.X(b),
      st = ZT / 2;
    const pt = (x: number) => out.push(`${x.toFixed(1)}px ${this.zt(x).toFixed(1)}px`);
    pt(sa);
    if (sb >= sa) for (let x = Math.floor(sa / st + 1) * st; x < sb; x += st) pt(x);
    else for (let x = Math.ceil(sa / st - 1) * st; x > sb; x -= st) pt(x);
    pt(sb);
  }
  private bottom(out: string[]): void {
    // screen coords, right to left
    for (let x = this.w; x > 0; x -= ZT / 2) out.push(`${x.toFixed(1)}px ${(this.h - this.zt(x)).toFixed(1)}px`);
    out.push(`0px ${(this.h - this.zt(0)).toFixed(1)}px`);
  }
  /** the whole sealed outline (screen coords) */
  private outline(): string {
    const o: string[] = [];
    const d = this.dir;
    this.dir = 1;
    this.top(0, this.w, o);
    this.bottom(o);
    this.dir = d;
    return `polygon(${o.join(",")})`;
  }
  /** tear line points from the tearing side up to ext, in screen px, with dy added */
  private line(dy: number): string[] {
    const o: string[] = [];
    const e = this.ext;
    for (let i = 0; i < this.xs.length && this.xs[i] < e; i++) o.push(`${this.X(this.xs[i]).toFixed(1)}px ${(this.ty[i] + dy).toFixed(1)}px`);
    o.push(`${this.X(e).toFixed(1)}px ${(this.tyAt(e) + dy).toFixed(1)}px`);
    return o;
  }

  private render(): void {
    this.dirty = false;
    const e = this.ext;
    if (e <= 0.5) {
      this.body.style.clipPath = this.outline();
      this.flap.style.clipPath = "polygon(0 0,0 0,0 0)";
      this.bodyEdge.style.clipPath = this.flapEdge.style.clipPath = "polygon(0 0,0 0,0 0)";
      this.flap.style.transform = "";
      return;
    }
    const ln = this.line(0);
    const ye = this.tyAt(e);
    // body: tear line, up at the tip, the crimped top to the far side, down and the crimped bottom back
    const b: string[] = [...ln];
    this.top(e, this.w, b);
    if (this.dir === 1) this.bottom(b);
    else {
      // bottom runs right-to-left in screen coords; from the right side we need left-to-right
      const bb: string[] = [];
      this.bottom(bb);
      b.push(...bb.reverse());
    }
    this.body.style.clipPath = `polygon(${b.join(",")})`;
    const f: string[] = [];
    this.top(0, e, f);
    f.push(...ln.slice().reverse());
    this.flap.style.clipPath = `polygon(${f.join(",")})`;
    this.bodyEdge.style.clipPath = `polygon(${[...ln, ...this.line(2.4).reverse()].join(",")})`;
    this.flapEdge.style.clipPath = `polygon(${[...this.line(-1.8), ...ln.slice().reverse()].join(",")})`;
    if (!this.flap.classList.contains("fly")) {
      const frac = e / this.w;
      const a = Math.min(48, 5 + 26 * frac + this.lift);
      this.flap.style.transformOrigin = `${this.X(e).toFixed(1)}px ${ye.toFixed(1)}px`;
      this.flap.style.transform = `rotate(${(-this.dir * a).toFixed(2)}deg) translateY(${(-1 - frac * 3).toFixed(1)}px)`;
    }
  }
  private schedule(): void {
    if (this.dirty) return;
    this.dirty = true;
    this.raf = requestAnimationFrame(() => this.render());
  }

  // ------------------------------------------------------------------ input

  private local(e: PointerEvent): [number, number] {
    const r = this.bob.getBoundingClientRect();
    return [((e.clientX - r.left) * this.w) / (r.width || 1), ((e.clientY - r.top) * this.h) / (r.height || 1)];
  }
  private tilt(x: number, y: number): void {
    if (this.rm || this.st === "torn") return;
    const u = Math.min(1, Math.max(0, x / this.w)),
      v = Math.min(1, Math.max(0, y / this.h));
    this.pk.classList.remove("idle");
    this.pk.style.setProperty("--ry", `${((u - 0.5) * 18).toFixed(1)}deg`);
    this.pk.style.setProperty("--rx", `${((0.5 - v) * 12).toFixed(1)}deg`);
    this.pk.style.setProperty("--sx", `${(100 - u * 100).toFixed(0)}%`);
  }
  private down = (e: PointerEvent): void => {
    if (this.st !== "sealed" || this.pid >= 0) return;
    e.preventDefault();
    this.pid = e.pointerId;
    try {
      this.pk.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    [this.sx, this.sy] = this.local(e);
    this.moved = false;
    this.bob.classList.add("held");
    this.pk.classList.add("grab");
  };
  private move = (e: PointerEvent): void => {
    const [x, y] = this.local(e);
    if (e.pointerId !== this.pid) {
      if (e.pointerType === "mouse" && this.pid < 0) this.tilt(x, y);
      return;
    }
    this.tilt(x, y);
    if (this.st === "sealed") {
      const dx = x - this.sx;
      if (Math.abs(dx) < 10 || this.rm) return;
      // a sideways drag that starts in the upper part of the pack tears the strip (generous on touch)
      if (this.sy > this.h * (TOUCH ? 0.5 : 0.42)) return;
      this.moved = true;
      this.dir = dx > 0 ? 1 : -1;
      this.fstart = this.dir === 1 ? this.sx : this.w - this.sx;
      this.st = "drag";
      this.pk.querySelectorAll(".bco-pk-notch").forEach((n) => ((n as HTMLElement).style.opacity = "0"));
      sfx("foilCrinkle", 0.8);
      this.lastChunk = 0;
    }
    if (this.st !== "drag") return;
    const fx = Math.min(this.w, Math.max(0, this.dir === 1 ? x : this.w - x));
    const e2 = this.fstart < this.w * 0.3 ? fx : ((fx - this.fstart) * this.w) / Math.max(1, this.w - this.fstart);
    this.setExt(Math.max(0, Math.min(this.w, e2)), y);
    this.lift = Math.max(0, Math.min(22, (this.y0 - y) * 0.25));
    const now = performance.now();
    if (this.ext - this.lastChunk > this.w * 0.12 && now - this.lastSnd > 60) {
      this.lastChunk = this.ext;
      this.lastSnd = now;
      sfx("foilTear", 0.7);
    }
    if (this.ext >= this.w * 0.97) return this.complete();
    this.schedule();
  };
  private up = (e: PointerEvent): void => {
    if (e.pointerId !== this.pid) return;
    this.pid = -1;
    this.bob.classList.remove("held");
    this.pk.classList.remove("grab");
    if (this.st === "drag") {
      if (this.ext >= this.w * 0.6) this.finishFrom(this.ext, 160);
      else this.springBack();
      return;
    }
    if (this.st === "sealed" && !this.moved) this.tap();
  };
  private leave = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" || this.pid >= 0 || this.st === "torn") return;
    this.pk.style.setProperty("--rx", "0deg");
    this.pk.style.setProperty("--ry", "0deg");
  };

  /** tear to `to`; columns passed for the first time take the finger's height (clamped to the strip band) */
  private setExt(to: number, fy?: number): void {
    const prev = this.ext;
    if (to > prev) {
      for (let i = 0; i < this.xs.length; i++) {
        const x = this.xs[i];
        if (x <= prev || x > to) continue;
        const target = fy === undefined ? this.y0 + Math.sin(x * 0.05) * 2 : Math.min(this.y0 + this.h * 0.045, Math.max(this.y0 - this.h * 0.03, fy));
        const before = i > 0 ? this.ty[i - 1] : this.y0;
        this.ty[i] = before * 0.55 + target * 0.45 + rnd(-2.6, 2.6);
      }
      if (to > this.w * 0.25 && this.flecks < 1) this.fleck(to);
      if (to > this.w * 0.6 && this.flecks < 2) this.fleck(to);
    }
    this.ext = to;
  }

  private fleck(at: number): void {
    this.flecks++;
    if (this.rm) return;
    const f = document.createElement("i");
    f.className = "bco-fleck";
    f.style.left = `${this.X(at)}px`;
    f.style.top = `${this.tyAt(at)}px`;
    f.style.setProperty("--dx", `${(rnd(-30, 30) + this.dir * 14).toFixed(0)}px`);
    f.style.setProperty("--dy", `${rnd(60, 120).toFixed(0)}px`);
    f.style.setProperty("--rot", `${rnd(-300, 300).toFixed(0)}deg`);
    f.addEventListener("animationend", () => f.remove());
    this.pk.append(f);
  }

  // ------------------------------------------------------------------ animations

  private tween(from: number, to: number, ms: number, ease: (k: number) => number, step: (v: number) => void, done: () => void): void {
    cancelAnimationFrame(this.anim);
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      step(from + (to - from) * ease(k));
      if (k < 1) this.anim = requestAnimationFrame(tick);
      else done();
    };
    this.anim = requestAnimationFrame(tick);
  }

  /** the little "this is how" demo: the strip lifts a fifth of the way and drops back */
  private nudge(): void {
    if (this.st !== "sealed") return;
    this.hinted = performance.now();
    this.hk.hint(TOUCH ? "Swipe across the top strip · or tap again" : "Drag across the top strip · or click again");
    this.dir = 1;
    this.st = "auto";
    this.nudging = true;
    this.tween(
      0,
      1,
      700,
      (k) => Math.sin(k * Math.PI),
      (v) => {
        this.ext = v * this.w * 0.2;
        this.lift = 0;
        this.render();
      },
      () => {
        this.nudging = false;
        this.ext = 0;
        this.render();
        if (this.st === "auto") this.st = "sealed";
      },
    );
    sfx("foilCrinkle", 0.5);
  }

  private springBack(): void {
    this.st = "auto";
    const from = this.ext;
    this.flap.classList.add("spring");
    sfx("foilCrinkle", 0.45);
    this.tween(
      from,
      0,
      220,
      (k) => 1 - (1 - k) * (1 - k),
      (v) => {
        this.ext = v;
        this.lift *= 0.8;
        this.render();
      },
      () => {
        this.flap.classList.remove("spring");
        this.ext = 0;
        this.lift = 0;
        for (let i = 0; i < this.ty.length; i++) this.ty[i] = this.y0 + rnd(-1.5, 1.5);
        this.render();
        this.st = "sealed";
        this.pk.querySelectorAll(".bco-pk-notch").forEach((n) => ((n as HTMLElement).style.opacity = ""));
        this.hk.hint(TOUCH ? "All the way across!" : "All the way across! · or Space");
      },
    );
  }

  private autoTear(): void {
    this.dir = 1;
    this.lift = 0;
    sfx("foilCrinkle", 0.8);
    this.finishFrom(0, 480);
  }

  private finishFrom(from: number, ms: number): void {
    this.st = "auto";
    let chunk = from;
    this.tween(
      from,
      this.w,
      ms,
      (k) => k * k * (3 - 2 * k),
      (v) => {
        this.setExt(v);
        if (v - chunk > this.w * 0.2) {
          chunk = v;
          sfx("foilTear", 0.6);
        }
        this.render();
      },
      () => this.complete(),
    );
  }

  private complete(): void {
    if (this.st === "torn") return;
    cancelAnimationFrame(this.anim);
    this.st = "torn";
    this.setExt(this.w);
    this.render();
    this.fleck(this.w * 0.85);
    this.fleck(this.w * 0.95);
    sfx("foilTear", 0.9, 0, 1);
    this.hk.torn();
    this.bob.classList.add("torn");
    this.pk.classList.add("torn");
    this.pk.classList.remove("grab", "idle");
    this.pk.style.setProperty("--rx", "0deg");
    this.pk.style.setProperty("--ry", "0deg");
    // the strip flies off
    void this.flap.offsetWidth;
    this.flap.classList.add("fly");
    this.flap.style.transform = `translate(${(-this.dir * 40).toFixed(0)}px,-120px) rotate(${(-this.dir * 75).toFixed(0)}deg)`;
    const cardH = this.stack.offsetHeight || this.h * 0.9;
    // the stack slides up out of the pack, then the empty pack drops away and the stack settles
    this.later(() => {
      this.stack.style.setProperty("--sy", `${(-cardH * 0.42).toFixed(0)}px`);
      sfx("cardSlide", 0.9);
    }, 260);
    this.later(() => {
      this.pk.classList.add("drop", "open");
      this.stack.style.setProperty("--sy", `${((this.h - cardH) / 2).toFixed(0)}px`);
    }, 900);
    this.later(() => this.hk.opened(), 1400);
  }

  /** reduced motion: no tearing show, the pack fades and the stack is there */
  private openPlain(): void {
    this.st = "torn";
    sfx("foilTear", 0.7, 0, 1);
    this.hk.torn();
    this.bob.classList.add("torn");
    this.pk.classList.add("torn", "drop", "open");
    this.flap.style.opacity = "0";
    const cardH = this.stack.offsetHeight || this.h * 0.9;
    this.stack.style.setProperty("--sy", `${((this.h - cardH) / 2).toFixed(0)}px`);
    this.later(() => this.hk.opened(), 300);
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(window.setTimeout(fn, ms));
  }
}
