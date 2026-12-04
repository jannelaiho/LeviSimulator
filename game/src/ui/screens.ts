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
      ["Mouse", "Optional: look around · wheel = zoom (the camera follows you on its own)"],
      ["Q", "Skis on / off (rent them first)"],
      ["E", "Enter venue · ride lift · leave venue"],
      ["F (hold)", "Fast-forward the lift ×5"],
      ["LMB / F", "Punch (spamming tires you out)"],
      ["Shift + LMB / F", "Haymaker: slow, huge, can miss (especially drunk)"],
      ["RMB / G", "Shove"],
      ["E (vehicle)", "Get in / out · steal skis from a rack"],
      ["W / S · A / D", "Drive: gas, brake/reverse · steer"],
      ["Space · R · V", "Handbrake · horn · hood camera"],
      ["C", "Call a taxi (the responsible option)"],
      ["B (hold)", "Brush snow off a vehicle · dig out a snowed-in car"],
      ["T / Enter", "Chat (online) · /who /nick /room"],
      ["1–9", "Choose in a venue menu"],
      ["M", "Trail map (click a dot to teleport)"],
      ["H", "This help"],
      ["N", "Mute / unmute sound (volumes: speaker button, bottom left)"],
      ["Esc", "Release mouse / close menus"],
    ];
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2><div class="sub">Rent skis and a lift pass at Rent-a-Ski or any lift's ticket booth. Stay warm. Drink water. Or don't.</div>
       <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
       <div class="menu-foot"><span>Ski patrol stops drunk skiers. Above ~85 intoxication you black out. Brawling builds heat: run or go indoors before the poliisi arrive.</span><span>H / Esc to close</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
