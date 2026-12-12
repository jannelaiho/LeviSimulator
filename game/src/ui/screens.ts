/** Loading screen, title screen and help overlay. */
import { EQUIP_ENABLED, ONEWHEEL_ENABLED } from "../flags";
import { posterArt } from "./poster";

function overlay(parent: HTMLElement, cls: string, html: string): HTMLDivElement {
  const o = document.createElement("div");
  o.className = `overlay ${cls}`;
  o.innerHTML = html;
  parent.append(o);
  return o;
}

function keycaps(k: string): string {
  return k.replace(/\b([A-Z]|[1-8]–[1-8]|Space|Shift|Esc|Backspace|Tab|Enter)\b/g, "<kbd>$1</kbd>");
}

export class LoadingScreen {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.o = overlay(
      parent,
      "loading show",
      `<div class="msg">Flying to Kittilä…</div>
       <div class="status" role="status" aria-live="polite">Downloading the map and terrain…</div>
       <div class="plane" aria-hidden="true"></div>
       <div class="err" role="alert"></div>`,
    );
  }
  progress(message: string): void {
    this.o.querySelector(".status")!.textContent = message;
  }
  error(msg: string): void {
    this.o.classList.add("failed");
    this.o.querySelector(".msg")!.textContent = "Flight diverted to Rovaniemi. (Failed to load.)";
    this.o.querySelector(".status")!.textContent = "The trip could not be prepared.";
    this.o.querySelector(".err")!.textContent = msg;
  }
  hide(): void {
    this.o.remove();
  }
}

export class TitleScreen {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement, hasSave: boolean, attribution: string[], onStart: (fresh: boolean) => void) {
    this.o = overlay(
      parent,
      "title show",
      `<div class="poster sheet">
       ${posterArt("poster-art")}
       <div class="poster-text">
       <h1>Levi <span>Simulator</span></h1>
       <p>Ski by day. Après-ski by afternoon. Regret by morning.</p>
       <div class="buttons">
         ${hasSave ? `<button class="btn primary" data-a="continue">Continue trip</button><button class="btn" data-a="new">New trip</button>` : `<button class="btn primary" data-a="new">Click to start</button>`}
       </div>
       <div class="title-slot"></div>
       </div>
       <div class="poster-foot"><span>Sirkka, Kittilä</span><span>Lapland</span></div>
       </div>
       <div class="fine">${attribution.join("<br>")}<br>Real places, parody businesses, made-up events. Any resemblance to real bars, hotels or restaurants is purely satirical. Unofficial fan project. Please drink responsibly — unlike your character.</div>`,
    );
    this.o.addEventListener("click", (e) => {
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
  get slot(): HTMLElement {
    return this.o.querySelector<HTMLElement>(".title-slot")!;
  }
}

export class HelpScreen {
  private o: HTMLDivElement;
  isOpen = false;
  constructor(parent: HTMLElement) {
    // Only the keys you need before the prompt can help: everything contextual (riding, technique, minigames)
    // is explained by the prompt when it applies. Don't add contextual rows.
    const rules: [string, string, string][] = EQUIP_ENABLED
      ? [
          ["E", "The world", "Talk, sit, open, ride, get off. Hold to grab, dig or pick up."],
          ["Q", "Your hand", "Use what you hold. Empty hands punch. Hold to throw it."],
          ["C", "Your skis", "On and off. Hold to stash them. Shift+C to butt-slide."],
        ]
      : [
          ["E", "The world", "Talk, sit, open, ride. Hold to grab, dig or pick up."],
          ["Q", "Drink and skis", "Drink, smoke, skis on and off. Hold to put things down."],
          ["R", "Throw", "Hold to throw what you carry. With a gun: reload."],
        ];
    const rows: [string, string][] = [
      ["W A S D", "Move, Shift to run"],
      ["Space", "Jump, hold for higher"],
      [ONEWHEEL_ENABLED ? "Tab" : "Y / I", ONEWHEEL_ENABLED ? "Hold for your stuff and emotes" : "Hold for emotes and gear"],
      ["1–8", "Use a slot"],
      ["F / G / V", "Punch, shove, kick"],
      ["P / M", "Phone and map"],
      ["Enter", "Chat"],
      ["T", "Hold to talk"],
      ["U / K", "Join or skip other players"],
      ["Backspace ×2", "Quit the tracked quest"],
    ];
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2>
       <div class="help-rules">${rules.map(([k, t, d]) => `<div class="help-rule"><kbd>${k}</kbd><b>${t}</b><span>${d}</span></div>`).join("")}</div>
       <ul class="help-keys">${rows.map(([k, v]) => `<li><span class="k">${keycaps(k)}</span><span>${v}</span></li>`).join("")}</ul>
       <div class="menu-foot"><span>The prompt at the bottom always says what E and Q do right now.</span><span>H or Esc closes</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
