import { keyText, padButtons, withKeyLayout } from "./keyLayout";
import { TOUCH } from "./device";
import { helpCard } from "./helpCard";
import { setShown } from "./shown";

function overlay(parent: HTMLElement, cls: string, html: string): HTMLDivElement {
  const o = document.createElement("div");
  o.className = `overlay ${cls}`;
  o.innerHTML = html;
  parent.append(o);
  return o;
}

export class LoadingScreen {
  private o: HTMLDivElement;
  constructor(message = "Flying to Kittilä…") {
    // In the body, above the settings button, the touch buttons and the phone, which are not inside #app.
    this.o = overlay(
      document.body,
      "loading show",
      `<div class="msg"></div>
       <div class="status" role="status" aria-live="polite"></div>
       <div class="amount" aria-hidden="true"></div>
       <div class="plane" aria-hidden="true"></div>
       <div class="err" role="alert"></div>`,
    );
    this.o.querySelector(".msg")!.textContent = message;
    document.getElementById("first-load")?.remove();
  }
  progress(message: string, amount = ""): void {
    // the number is no part of the status line, or a screen reader would read out every change
    const status = this.o.querySelector(".status")!;
    if (status.textContent !== message) status.textContent = message;
    this.o.querySelector(".amount")!.textContent = amount;
  }
  error(msg: string, on: { again(): void; title?(): void }): void {
    this.o.classList.add("failed");
    this.o.querySelector(".msg")!.textContent = "Flight diverted to Rovaniemi. (Failed to load.)";
    this.o.querySelector(".status")!.textContent = "";
    this.o.querySelector(".err")!.textContent = msg;
    this.ways("Try again", on);
  }
  playedElsewhere(name: string, saved: boolean, on: { again(): void; title(): void }): void {
    this.o.classList.add("failed");
    this.o.querySelector(".msg")!.textContent = `${name} is being played in another tab.`;
    this.o.querySelector(".status")!.textContent = saved
      ? "The trip goes on there."
      : "The trip goes on there, without the last moments here: this browser had no room to save them.";
    this.o.querySelector(".plane")!.remove();
    this.ways("Play here instead", on);
  }
  private ways(first: string, on: { again(): void; title?(): void }): void {
    const row = document.createElement("div");
    row.className = "ways";
    const button = (kind: string, text: string, run: () => void): HTMLButtonElement => {
      const b = document.createElement("button");
      b.className = kind;
      b.textContent = text;
      b.onclick = run;
      row.append(b);
      return b;
    };
    const again = button("btn primary", first, on.again);
    if (on.title) button("btn", "Back to the title", on.title);
    this.o.append(row);
    again.focus();
  }
  hide(): void {
    this.o.classList.replace("show", "gone");
    this.o.animate({ opacity: [1, 0] }, { duration: 350, fill: "forwards" }).onfinish = () => this.o.remove();
  }
}

export const finePrint = (attribution: string[]): string =>
  `<span class="credits">${attribution.join("<br>")}<br><a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>, CC BY 4.0<br>Real places, parody businesses, made-up events. Any resemblance to real bars, hotels or restaurants is purely satirical. Unofficial fan project. Please drink responsibly — unlike your character.<br></span><a href="/privacy.html" target="_blank" rel="noopener">What the game stores about you</a>`;

export const styleMessage = (name: string): string => `Changing the look to ${name}…`;

let leaving = false;
export function leaveBehindLoading(message: string, go: () => void): void {
  if (leaving) return;
  leaving = true;
  new LoadingScreen(message);
  requestAnimationFrame(() => requestAnimationFrame(go));
}

export class TitleScreen {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement, hasSave: boolean, attribution: string[], onStart: (fresh: boolean) => void) {
    this.o = overlay(
      parent,
      "title show",
      `<div class="title-menu">
       <h1>Levi <span>Simulator</span></h1>
       <p>Ski by day. Après-ski by afternoon. Regret by morning.</p>
       <div class="buttons">
         ${hasSave ? `<button class="btn primary" data-a="continue">Continue trip</button><button class="btn" data-a="new">New trip</button>` : `<button class="btn primary" data-a="new">Click to start</button>`}
       </div>
       <div class="title-slot"></div>
       </div>
       <div class="fine">${finePrint(attribution)}</div>`,
    );
    this.o.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a")) return;
      const a = (e.target as HTMLElement).dataset.a;
      if (a === "new") onStart(true);
      else if (a === "continue" || !hasSave) onStart(!hasSave);
      else onStart(false);
    });
  }
  show(): void {
    this.o.classList.add("show");
  }
  hide(): void {
    this.o.classList.remove("show");
  }
  say(text: string): void {
    const line = this.o.querySelector("p")!;
    line.className = "notice";
    line.textContent = text;
  }
  get slot(): HTMLElement {
    return this.o.querySelector<HTMLElement>(".title-slot")!;
  }
}

export class HelpScreen {
  private o: HTMLDivElement;
  isOpen = false;
  constructor(parent: HTMLElement) {
    this.o = overlay(parent, "help", "");
    withKeyLayout(() => {
      const pad = TOUCH ? null : padButtons();
      this.o.innerHTML = pad ? helpCard(false, pad) : keyText(helpCard(TOUCH));
    });
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    setShown(this.o, on);
  }
}
