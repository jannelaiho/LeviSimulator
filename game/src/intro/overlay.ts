// DOM layer over the intro: thin letterbox bars, one small skip hint, a couple of dry lower-third cards and

const CSS = `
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
.intro2 .i2-title p{margin:.9em 0 0;font:600 clamp(11px,1.2vw,15px)/1 var(--f-display,Arial,sans-serif);letter-spacing:.18em;text-transform:uppercase;color:rgba(244,241,232,.85)}
`;

export interface ScreenFx {
  black?: number;
  tint?: string;
  tintA?: number;
}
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
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
