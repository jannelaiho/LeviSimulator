/** Loading screen, title screen and help overlay. */
import { ONEWHEEL_ENABLED, VOICE_ENABLED } from "../flags";

function overlay(parent: HTMLElement, cls: string, html: string): HTMLDivElement {
  const o = document.createElement("div");
  o.className = `overlay ${cls}`;
  o.innerHTML = html;
  parent.append(o);
  return o;
}

/** "W A S D · Shift" → keycaps for the single keys / key names, the rest stays text. */
function keycaps(k: string): string {
  return k.replace(/\b([A-Z]|Space|Shift|Esc|Backspace)\b/g, "<kbd>$1</kbd>");
}

export class LoadingScreen {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.o = overlay(
      parent,
      "loading show",
      `<div class="msg">Flying to Kittilä…</div>
       <div class="status" role="status" aria-live="polite">Preparing your trip…</div>
       <div class="plane" role="progressbar" aria-label="Loading Levi Simulator"></div>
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
      `<h1>Levi <span>Simulator</span></h1>
       <p>Ski by day. Après-ski by afternoon. Regret by morning.</p>
       <div class="buttons">
         ${hasSave ? `<button class="btn primary" data-a="continue">Continue trip</button><button class="btn" data-a="new">New trip</button>` : `<button class="btn primary" data-a="new">Click to start</button>`}
       </div>
       <p style="margin-top:22px">H controls · M map · O phone</p>
       <div class="title-slot"></div>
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
  /** Container for extra title-screen controls (nickname / online toggle from src/net). */
  get slot(): HTMLElement {
    return this.o.querySelector<HTMLElement>(".title-slot")!;
  }
}

export class HelpScreen {
  private o: HTMLDivElement;
  isOpen = false;
  constructor(parent: HTMLElement) {
    // Short on purpose: the prompt at the bottom of the screen always says what E / Q do right now.
    // (helptrim) keys only. Anything that depends on where you are (lifts, hunting, ski hire, bar games, conga, XC
    // technique…) is NOT listed here: the on-screen prompt explains it when it applies. Don't add contextual rows.
    const rows: [string, string][] = [
      ["W A S D · Shift", "Move · run"],
      ["Space", "Jump (hold: higher) · handbrake"],
      ["E / hold E", "Interact · hold: grab, brush, dig, pick up"], // (sweepfix) what hold E really does
      ["Q / hold Q", "Drink, smoke, skis on / off · hold: put the drink down, stash your skis (rack / snow; E takes them) · I: put skis away / carry"], // (skistash)
      ["F / G / V", "Punch (hold: haymaker) · shove (hold: guard, Space: dodge) · kick · with a gun: G aim, F fire"], // (fight2)
      ["R (hold)", "Throw what you carry · with a gun: reload"], // (shoot)
      [
        "Y / I · 1–8",
        ONEWHEEL_ENABLED ? "Hold: the wheel on Emotes · Gear (Q / right click: other tab) · 1–8: use a slot" : "Hold: emotes · equipment · 1–8: use a slot",
      ],
      ["O / M", "Phone · map"],
      ["T", "Chat"],
      ["U / K", "Online: join / skip other players · accept / decline an invite"],
      ["Backspace ×2", "Quit the tracked quest"],
      ["H / Esc", "Help · close menus"],
    ];
    if (VOICE_ENABLED) {
      // (voice) T = hold to talk, chat on Enter (user-requested rows)
      const chat = rows.findIndex(([, v]) => v === "Chat");
      if (chat >= 0) rows[chat] = ["Enter", "Chat"];
      rows.splice(chat >= 0 ? chat + 1 : rows.length - 2, 0, ["T", "Hold to talk (voice chat)"]);
    }
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2>
       <table>${rows.map(([k, v]) => `<tr><td>${keycaps(k)}</td><td>${v}</td></tr>`).join("")}</table>
       <div class="menu-foot"><span>Everything else: the prompt at the bottom of the screen tells you what E and Q do right now.</span><span>H / Esc to close</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
