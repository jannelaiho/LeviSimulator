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
}

export class HelpScreen {
  private o: HTMLDivElement;
  isOpen = false;
  constructor(parent: HTMLElement) {
    const rows: [string, string][] = [
      ["W A S D", "Walk (camera-relative) · on skis: W push / tuck, A/D carve, S snowplough"],
      ["Shift", "Run"],
      ["Space", "Jump (on skis)"],
      ["Mouse", "Look around · wheel = zoom"],
      ["Q", "Skis on / off (rent them first)"],
      ["E", "Enter venue · ride lift · leave venue"],
      ["F (hold)", "Fast-forward the lift ×5"],
      ["1–9", "Choose in a venue menu"],
      ["M", "Trail map (click a dot to teleport)"],
      ["H", "This help"],
      ["Esc", "Release mouse / close menus"],
    ];
    this.o = overlay(
      parent,
      "help",
      `<div class="card"><h2>How to Lapland</h2><div class="sub">Rent skis and a lift pass at Rent-a-Ski or any lift's ticket booth. Stay warm. Drink water. Or don't.</div>
       <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>
       <div class="menu-foot"><span>Ski patrol stops drunk skiers. Above ~85 intoxication you black out.</span><span>H / Esc to close</span></div></div>`,
    );
    this.o.addEventListener("click", () => this.toggle(false));
  }
  toggle(on = !this.isOpen): void {
    this.isOpen = on;
    this.o.classList.toggle("show", on);
  }
}
