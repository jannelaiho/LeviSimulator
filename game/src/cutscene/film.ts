import { keyText } from "../ui/keyLayout";
import { TOUCH } from "../ui/device";
import { subtitles, type Sub } from "../ui/subtitles";

const HINT_S = 4;

// all that a film or a dream leaves of the page; whatever else is added beside the scene is hidden without being listed
const SCENE = "canvas:not(.drv-screen),.cs,.hold-skip,.subs,.screen-fade,.loading,.tc-rot,.ctx-lost";

/** The descendants are named too: one that asks to be visible would otherwise show through a hidden parent. */
export function sceneOnly(when: string, kept = ""): string {
  const rest = kept ? `${SCENE},${kept}` : SCENE;
  const beside = [`${when} body>:not(#app,${rest})`, `${when} #app>:not(${rest})`];
  return `${beside.flatMap((s) => [s, `${s} *`]).join(",")}{visibility:hidden!important}`;
}

const CSS = `
.cs{position:absolute;inset:0;pointer-events:none;z-index:4}
.cs i{position:absolute;left:0;right:0;height:10vh;background:#000;transition:transform .45s ease}
.cs .cs-t{top:0;transform:translateY(-100%)}
.cs .cs-b{bottom:0;transform:translateY(100%)}
.cs.on .cs-t,.cs.on .cs-b{transform:none}
.cs small{position:absolute;right:calc(16px + env(safe-area-inset-right,0px));top:0;height:10vh;display:flex;align-items:center;font:500 15px/1 var(--f-body,system-ui);color:#fff;opacity:0;transition:opacity .4s;letter-spacing:.02em}
.cs.on.hint small{opacity:.9}
${sceneOnly("html.cutscene")}
`;

/** The black bars, the lines and the way out of a film that takes the camera; cards, the HUD and everyone else's talk wait until it ends. */
export class FilmFrame {
  private el: HTMLDivElement | null = null;
  private sub: Sub | null = null;
  private subT = 0;
  private hintT = 0;

  constructor(private app: HTMLElement) {}

  open(skippable = true): void {
    this.el ??= this.build();
    this.hintT = skippable ? HINT_S : 0;
    this.el.classList.add("on");
    this.el.classList.toggle("hint", skippable);
    document.documentElement.classList.add("cutscene");
    subtitles.solo(true);
  }

  say(text: string, who: string | undefined, seconds: number): void {
    this.hush();
    this.sub = subtitles.offer(text, who, 2, seconds, true);
    this.subT = seconds;
  }

  hush(): void {
    if (this.sub) subtitles.drop(this.sub);
    this.sub = null;
  }

  /** A tap or a short press brings the hint back, for whoever is looking for the way out. */
  frame(dt: number, holding: boolean): void {
    if (this.sub && (this.subT -= dt) <= 0) this.hush();
    this.hintT = holding ? HINT_S : Math.max(0, this.hintT - dt);
    this.el?.classList.toggle("hint", !holding && this.hintT > 0);
  }

  close(): void {
    this.hush();
    if (!this.el?.classList.contains("on")) return;
    this.el.classList.remove("on", "hint");
    document.documentElement.classList.remove("cutscene");
    subtitles.solo(false);
  }

  dispose(): void {
    this.close();
    this.el?.remove();
    this.el = null;
  }

  private build(): HTMLDivElement {
    if (!document.getElementById("cs-css")) {
      const st = document.createElement("style");
      st.id = "cs-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    const el = document.createElement("div");
    el.className = "cs";
    el.innerHTML = '<i class="cs-t"></i><i class="cs-b"></i><small></small>';
    el.querySelector("small")!.textContent = TOUCH ? "Hold to skip" : keyText("Hold any key to skip");
    this.app.append(el);
    return el;
  }
}
