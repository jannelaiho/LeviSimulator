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
    // Ten keys. Everything else is "E = do the obvious thing here" / "Q = your own stuff": the prompt at the
    // bottom always says what they do right now. (Old keys F G B V R C X Z J P L K N still work, unlisted.)
    const rows: [string, string][] = [
      ["W A S D", "Walk (camera-relative) · skis: W pole-push (Shift+W harder) / tuck when fast, A/D carve, S snowplough · vehicle: gas, brake / reverse, steer · in the air: flips & spins"],
      ["Shift", "Run"],
      ["Space", "Jump · handbrake · hold on a lift: fast-forward ×5"],
      ["Mouse", "Look around (optional) · wheel: zoom, all the way in at the wheel = hood cam<br>LMB / tap F punch · hold F (or Shift+LMB) haymaker (slow, huge, can miss) · RMB / G shove · with a weapon: same keys swing / throw<br>Holding a shovel, pole, fish, chair…: LMB swings it · Shift+LMB throws a bottle · snowballs always fly"],
      ["E", "Do the obvious thing here: enter / leave · talk · ride a lift · get in / out of a vehicle, hop in with a friend · pick things up · \"borrow\" skis · join a happening (bets, slalom, votes, dares, selfies…) · mosh at the Areena"],
      ["Hold E", "Brush snow off a vehicle / dig out a snowed-in car / push an overturned one back onto its wheels (friends nearby help)"],
      ["Crashes", "Cars dent, lose bumpers, crack the windscreen and can roll over (kickers, side hits, sliding into deep snow). Wrecked or on its roof? Phone (O) → Ruber → Hinaus tows & fixes it for a fee"],
      ["Q", "Your stuff: sip your drink / drag your smoke (bar drinks are to go) · otherwise skis on / off (no skis: slide down on your butt) · at the wheel: horn"],
      ["Hold Q", "Put down what's in your hand · empty hands: light a cigarette (outside!), or put your skis down · at the wheel: max wipers + lean out and swipe"],
      ["Shift + Q", "Butt-slide even with skis · Q again to get up"],
      ["Hold Y", "Emote wheel: move the mouse (or WASD / 1–8) and let go · wave, point, humppa, cheer, facepalm, shrug, Kippis!, the worm · moving cancels"],
      ["Hold I", "Equipment wheel: sip / smoke / throw or drop what's in your hand, skis on / off / down, butt-slide, phone"],
      ["O", "Phone: Ruber taxi to where you stand · WhatsSnow friends (distance + direction), chat, \"meet me here\" ping · Frostagram selfie (1–8 emote, Space snaps a \"Greetings from Levi\" postcard PNG) · Esc back"],
      ["M", "Map + phone: today's events, call a taxi, \"meet here\" ping, point the arrow"],
      ["T / Enter", "Chat (online) · /who /nick /room"],
      ["1–9 · Esc", "Choose in a menu · release mouse / close menus"],
      ["H", "This help · sound & minimap: speaker button, bottom left"],
      ["Quests", "The nearest people with a ! above their head have a job for you: E to talk · ? = hand it in · 👥 = a co-op quest is open, join with friends · the green arrow points the way · click the tracker to switch quests · Backspace twice (or ✖ quit) gives up the tracked quest"],
      ["Money", "Shovel driveways (swing a shovel in one) · busk outside bars · bartend a shift (bar menu) · return empties at the shop (pantti) · or rob people: E on someone knocked out, sneak up behind for a pickpocket"],
      ["Bars", "Happy hour 15–18 · round for the house · shot roulette · drinking contests · regulars get discounts"],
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
