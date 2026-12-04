/** Loading screen, title screen and help overlay. */

function overlay(parent: HTMLElement, cls: string, html: string): HTMLDivElement {
  const o = document.createElement("div");
  o.className = `overlay ${cls}`;
  o.innerHTML = html;
  parent.append(o);
  return o;
}

export class LoadingScreen {
  private o: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.o = overlay(parent, "loading show", `<div class="plane">✈️</div><div class="msg">Flying to Kittilä…</div><div class="err"></div>`);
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
       <p style="margin-top:22px">Levi Simulator — click to start · H for controls</p>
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
    const rows: [string, string][] = [
      ["W A S D", "Walk (camera-relative) · on skis: W push / tuck, A/D carve, S snowplough"],
      ["Shift", "Run"],
      ["Space", "Jump"],
      ["In the air: W / S · A / D", "Front / back flip · spin (let go to land straight; stick it or eat snow)"],
      ["Mouse", "Optional: look around · wheel = zoom (the camera follows you on its own)"],
      ["Q", "Skis on / off (rent them first) · no skis: slide down on your butt"],
      ["Shift + Q", "Butt-slide even with skis · Q again to get up"],
      ["E", "Enter venue · ride lift · leave venue"],
      ["F (hold)", "Fast-forward the lift ×5"],
      ["LMB / F", "Punch (spamming tires you out)"],
      ["Shift + LMB / F", "Haymaker: slow, huge, can miss (especially drunk)"],
      ["RMB / G", "Shove"],
      ["X", "Sip your drink (bar drinks are to go) · no drink: light up / take a drag"],
      ["Shift + X", "Smoke while holding a drink (outside! lighting up indoors gets you thrown out)"],
      ["Z", "Put down / pick up: drink, empty glass, skis (unattended skis get \"borrowed\")"],
      ["Bars", "Happy hour 15–18 · round for the house · shot roulette · drinking contests · regulars get discounts"],
      ["Areena", "Live band 21–01: E at the front to mosh (crowd-surf when drunk), tip the band for a song"],
      ["E (vehicle)", "Get in / out · steal skis from a rack"],
      ["E (near a player's car)", "Hop in as a passenger · E again to get out"],
      ["W / S · A / D", "Drive: gas, brake/reverse · steer"],
      ["Space · R · V", "Handbrake · horn · hood camera"],
      ["C", "Call a taxi (the responsible option)"],
      ["B (hold)", "Brush snow off a vehicle · dig out a snowed-in car · while driving: max wipers + lean out and swipe"],
      ["T / Enter", "Chat (online) · /who /nick /room"],
      ["1–9", "Choose in a venue menu"],
      ["M", "Trail map (click a dot to teleport)"],
      ["K · − / =", "Minimap (bottom right) on / off · zoom out / in"],
      ["J · Shift+J", "Today in Levi: event schedule · cycle what the on-screen arrow points at"],
      ["P", "Join in at a happening: bet on reindeer, enter the slalom, vote, dares, selfies…"],
      ["L", "Drop a \"meet here\" ping (beacon + chat line for everyone online)"],
      ["H", "This help"],
      ["N", "Mute / unmute sound (volumes: speaker button, bottom left)"],
      ["Esc", "Release mouse / close menus"],
    ];
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2><div class="sub">Rent skis and a lift pass at Rent-a-Ski or any lift's ticket booth. Drink. Ski. Repeat.</div>
       <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
       <div class="menu-foot"><span>Ski patrol stops drunk skiers. Above ~85 intoxication you black out. Brawls, theft and drunk driving earn wanted stars ★: outrun the poliisi, break line of sight, hide indoors or take a lift up the fell.</span><span>H / Esc to close</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
