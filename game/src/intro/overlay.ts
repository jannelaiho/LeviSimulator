// (intro2) DOM layer over the intro: thin letterbox bars, one small skip hint, a couple of dry lower-third cards and
// the title (in the title screen's own type: src/ui/style.css .title h1). Everything is placed by intro time T, so
// seeking (debug) shows the right state.

const CSS = /* css */ `
.intro2{position:fixed;inset:0;pointer-events:none;z-index:9000;overflow:hidden;font-family:var(--f-body,Arial,sans-serif);
  -webkit-font-smoothing:antialiased;color:#f4f1e8}
.intro2 .i2-bar{position:absolute;left:0;right:0;height:0;background:#000}
.intro2 .i2-bar.t{top:0}.intro2 .i2-bar.b{bottom:0}
.intro2 .i2-fade{position:absolute;inset:0;background:#000;opacity:1}
.intro2 .i2-tint{position:absolute;inset:0;opacity:0;mix-blend-mode:screen}
.intro2 .i2-hint{position:absolute;right:18px;bottom:12px;font:600 11px/1 var(--f-display,Arial,sans-serif);letter-spacing:.14em;
  text-transform:uppercase;color:rgba(244,241,232,.75);opacity:0;transition:opacity .6s}
.intro2 .i2-card{position:absolute;left:5vw;font:600 clamp(11px,1.15vw,15px)/1.35 var(--f-display,Arial,sans-serif);
  letter-spacing:.16em;text-transform:uppercase;color:rgba(244,241,232,.92);opacity:0;text-shadow:0 1px 6px rgba(0,0,0,.6)}
.intro2 .i2-card b{display:block;font-size:1.6em;letter-spacing:.06em;color:#f4f1e8}
.intro2 .i2-title{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);text-align:left;opacity:0}
.intro2 .i2-title h1{margin:0;font:700 clamp(56px,10.5vw,128px)/.8 var(--f-display,Arial,sans-serif);letter-spacing:-.005em;
  text-transform:uppercase;color:#f4f1e8;text-shadow:0 2px 24px rgba(0,0,0,.35)}
.intro2 .i2-title h1 span{display:table;margin-top:.04em;padding:.12em .1em .02em;background:var(--sign,#f2c200);color:var(--ink,#11161c);text-shadow:none}
.intro2 .i2-cm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:0;perspective:1200px;--W:min(30vh,34vw)}
.intro2 .i2-cm-dim{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 48%,rgba(28,52,40,.72),rgba(5,8,12,.82) 70%)}
.intro2 .i2-cm>*:not(.i2-cm-dim){position:absolute}
.intro2 .i2-cm .bco-pack,.intro2 .i2-cm .bco-flip,.intro2 .i2-cm .bco-burst{animation:none;transition:none}
.intro2 .i2-cm .bco-tag{top:calc(50% + var(--W) * .78);left:0;right:0}
.intro2 .i2-title p{margin:.9em 0 0;font:600 clamp(11px,1.2vw,15px)/1 var(--f-display,Arial,sans-serif);letter-spacing:.18em;text-transform:uppercase;color:rgba(244,241,232,.85)}
`;

/** (intro2) the card beat: a pack torn open and one card turned over, in the album's own frame (src/cards/album.ts CSS) */
export interface CardMomentDef {
  t0: number;
  t1: number;
  /** (intro3) playback speed of the beat's animation (1 = the 1.95 s original) */
  speed?: number;
}

/** (intro3) per-frame screen effects from the shot: a black-out and a coloured flash / glow */
export interface ScreenFx {
  black?: number;
  /** css colour of the tint layer (screen blend) and its opacity */
  tint?: string;
  tintA?: number;
}
export interface CardReady {
  /** the card's markup (album classes) */
  html: string;
  /** rarity 0..4 (glow colour) and its label */
  rarity: number;
  tag: string;
}
const RCOL = ["#cfd6db", "#7fd36d", "#7ab8ff", "#c98bff", "#ffd768"];

export interface CardDef {
  t0: number;
  t1: number;
  big: string;
  small: string;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class Overlay {
  readonly root: HTMLDivElement;
  private style: HTMLStyleElement;
  private bars: HTMLDivElement[];
  private fadeEl: HTMLDivElement;
  private tintEl: HTMLDivElement;
  private lastTint = "";
  private hint: HTMLDivElement;
  private cards: { def: CardDef; el: HTMLDivElement }[] = [];
  private title: HTMLDivElement;
  private cm: { el: HTMLDivElement; pack: HTMLElement; flip: HTMLElement; burst: HTMLElement; tag: HTMLElement } | null = null;
  /** set once the card's CSS, data and image are in (src/intro/index.ts); without it the beat stays in the world */
  card: CardReady | null = null;
  cardBeat: CardMomentDef | null = null;

  constructor(
    container: HTMLElement,
    cards: CardDef[],
    private titleAt: number,
    touch: boolean,
  ) {
    this.style = document.createElement("style");
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    const r = (this.root = document.createElement("div"));
    r.className = "intro2";
    this.bars = ["t", "b"].map((k) => {
      const b = document.createElement("div");
      b.className = "i2-bar " + k;
      r.appendChild(b);
      return b;
    });
    for (const def of cards) {
      const el = document.createElement("div");
      el.className = "i2-card";
      el.innerHTML = `<b>${def.big}</b>${def.small}`;
      r.appendChild(el);
      this.cards.push({ def, el });
    }
    this.title = document.createElement("div");
    this.title.className = "i2-title";
    this.title.innerHTML = `<h1>Levi <span>Simulator</span></h1><p>A holiday in Lapland. Mostly.</p>`;
    r.appendChild(this.title);
    this.hint = document.createElement("div");
    this.hint.className = "i2-hint";
    this.hint.textContent = touch ? "Tap to skip" : "Space to skip";
    r.appendChild(this.hint);
    this.tintEl = document.createElement("div");
    this.tintEl.className = "i2-tint";
    r.appendChild(this.tintEl);
    this.fadeEl = document.createElement("div");
    this.fadeEl.className = "i2-fade";
    r.appendChild(this.fadeEl);
    container.appendChild(r);
  }

  /** Letterbox bar height (px) for this window: crop to ~2.2:1 on wide screens, none on tall ones. */
  static barPx(w: number, h: number): number {
    return Math.max(0, Math.round((h - w / 2.2) / 2));
  }

  update(T: number, fade: number, fx?: ScreenFx): void {
    const ta0 = fx?.tintA ?? 0;
    if (ta0 > 0.005 && fx?.tint) {
      if (fx.tint !== this.lastTint) this.tintEl.style.background = this.lastTint = fx.tint;
      this.tintEl.style.opacity = ta0.toFixed(3);
    } else this.tintEl.style.opacity = "0";
    fade = Math.max(fade, fx?.black ?? 0);
    const bp = Overlay.barPx(innerWidth, innerHeight);
    for (const b of this.bars) b.style.height = bp + "px";
    for (const c of this.cards) {
      const { t0, t1 } = c.def;
      const a = smooth((T - t0) / 0.5) * (1 - smooth((T - (t1 - 0.5)) / 0.5));
      c.el.style.opacity = a.toFixed(3);
      c.el.style.bottom = `calc(${bp}px + 4.5vh)`;
    }
    const ta = smooth((T - this.titleAt) / 0.9);
    this.title.style.opacity = ta.toFixed(3);
    this.title.style.transform = `translate(-50%,-50%) translateY(${((1 - ta) * 12).toFixed(1)}px)`;
    this.hint.style.opacity = T > 0.6 && T < 5 ? "1" : "0";
    this.hint.style.bottom = bp + 10 + "px";
    this.fadeEl.style.opacity = fade.toFixed(3);
    this.cardMoment(T);
  }

  /** The pack beat, placed by T (seekable): shake, tear, the card deals face down, glows, turns over, rays. */
  private cardMoment(T: number): void {
    const b = this.cardBeat;
    const k = b ? (T - b.t0) * (b.speed ?? 1) : -1;
    if (!b || !this.card || k < 0 || T > b.t1) {
      if (this.cm) this.cm.el.style.display = "none";
      return;
    }
    if (!this.cm) {
      const el = document.createElement("div");
      el.className = "i2-cm";
      const col = RCOL[this.card.rarity] ?? RCOL[4];
      el.innerHTML =
        `<div class="i2-cm-dim"></div><div class="bco-burst" style="--bc:${col}"></div>` +
        `<div class="bco-pack"><b>BUFO</b><small>3 CARDS</small></div>` +
        `<div class="bco-flip"><div class="face back"><div class="bco-back g${Math.max(2, this.card.rarity)}">BUFO</div></div><div class="face front">${this.card.html}</div></div>` +
        `<div class="bco-tag r${this.card.rarity}"></div>`;
      el.querySelector(".bco-tag")!.textContent = this.card.tag;
      this.root.insertBefore(el, this.fadeEl);
      this.cm = {
        el,
        pack: el.querySelector(".bco-pack")!,
        flip: el.querySelector(".bco-flip")!,
        burst: el.querySelector(".bco-burst")!,
        tag: el.querySelector(".bco-tag")!,
      };
    }
    const c = this.cm;
    const len = (b.t1 - b.t0) * (b.speed ?? 1);
    c.el.style.display = "flex";
    c.el.style.opacity = (smooth(k / 0.15) * (1 - smooth((k - (len - 0.22)) / 0.22))).toFixed(3);
    // the pack: in, a shake, torn off upwards
    const shake = k > 0.15 && k < 0.55 ? Math.sin(k * 55) * 3 : 0;
    const tear = smooth((k - 0.55) / 0.25);
    c.pack.style.opacity = (smooth(k / 0.12) * (1 - tear)).toFixed(3);
    c.pack.style.transform = `translateY(${(-tear * 45).toFixed(1)}%) scale(${(0.9 + 0.1 * smooth(k / 0.15) + 0.06 * tear).toFixed(3)}) rotate(${(shake - 2 * tear).toFixed(2)}deg)`;
    // the card: dealt face down with its rarity glow, then turned over
    const deal = smooth((k - 0.6) / 0.25),
      turn = smooth((k - 0.85) / 0.35);
    c.flip.style.opacity = deal.toFixed(3);
    c.flip.style.transform = `translateY(${((1 - deal) * 30).toFixed(1)}px) rotateY(${(turn * 180).toFixed(1)}deg) scale(${(1 + 0.04 * Math.sin(Math.min(1, Math.max(0, (k - 1.05) / 0.3)) * Math.PI)).toFixed(3)})`;
    const r = Math.max(0, k - 0.95);
    c.burst.style.opacity = (r <= 0 ? 0 : r < 0.3 ? (r / 0.3) * 0.9 : 0.9 * (1 - smooth((r - 0.3) / 1.0))).toFixed(3);
    c.burst.style.transform = `scale(${(0.4 + 0.75 * smooth(r / 1.3)).toFixed(3)}) rotate(${(r * 30).toFixed(1)}deg)`;
    c.tag.style.opacity = smooth((k - 1.15) / 0.25).toFixed(3);
  }

  dispose(): void {
    this.cm = null;
    this.root.remove();
    this.style.remove();
  }
}
