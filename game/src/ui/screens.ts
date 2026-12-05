/** Loading screen, title screen and help overlay. */
import { XC_ENABLED } from "../sim/xcTrack"; // (xc)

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
    this.o = overlay(parent, "loading show", `<div class="msg">Flying to Kittilä…</div><div class="plane"></div><div class="err"></div>`);
  }
  error(msg: string): void {
    this.o.querySelector(".msg")!.textContent = "Flight diverted to Rovaniemi. (Failed to load.)";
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
    const rows: [string, string][] = [
      ["W A S D · Shift", "Move · run · on skis: W pushes, S brakes · in a car: drive"],
      ["Space", "Jump · handbrake · shot ski: drink on \"KIPPIS\" (green zone)"],
      ["E / hold E", "Do the obvious thing (enter, talk, ride, get in, pick up) · hold: brush / push a car"],
      ["Q / hold Q", "Drink, smoke, skis on / off · hold: put down"],
      ["E on a lift", "Let go of the T-bar · jump off the chair (mind the height) · try the gondola door · Space: fast-forward"], // (liftexit)
      ["F / G", "Punch (hold F: haymaker) · shove · gun: G aim, F fire (hold for more)"],
      ["R (hold)", "Throw what you carry (chair, bottle, drink…): hold to wind up, release to throw · E picks it up again"], // (throw)
      ["Y / I · 1–8", "Hold: emotes · equipment · 1–8: use equipment slot"],
      ["O / M", "Phone (taxi, friends, selfie, tow, profile & skills, SkiBuddy ski delivery) · map & events"], // (profiles) 5 · Profile (skis) 6 · SkiBuddy
      ["Skis", "SkiBuddy huts at every lift base + the XC start (blue ski sign on the map), hotel receptions, Ski Rental · or phone → SkiBuddy delivers · rentals last the whole trip, lost pairs €8"], // (skis)
      ["T", "Chat"],
      ["U / K", "Online: go to / skip what other players are up to · accept / decline an invite (invite them: phone → WhatsSnow)"], // (social)
      ["E at a game", "Darts & arm wrestling (bar games room) · ice fishing (lake hut) · mölkky (by the square) · Esc quits"], // (minigames)
      ["E when you need to", "Pee · WASD writes in the snow · E or Space: zip up"], // (pee)
      ["Y wheel", "Start a conga · E at a line's tail joins one · Space on the kick · Q / Esc: stop · E / Esc: leave"], // (conga)
      ...(XC_ENABLED ? [["XC skis (latu)", "Tap W in rhythm to kick / skate · Space: double-pole · hold A/D: step out of the tracks · S: snowplough"] as [string, string]] : []), // (xc)
      ["Backspace ×2", "Quit the tracked quest"],
      ["H / Esc", "Help · close menus"],
    ];
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2>
       <table>${rows.map(([k, v]) => `<tr><td>${keycaps(k)}</td><td>${v}</td></tr>`).join("")}</table>
       <div class="menu-foot"><span>Skis: any SkiBuddy hut or the app. Too drunk = blackout. Trouble = poliisi.</span><span>H / Esc to close</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
