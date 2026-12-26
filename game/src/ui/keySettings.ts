import { TOUCH } from "./device";
import { askForKey, keyMap, keyOf, keysKept, keysMoved, moveKey, pressedBy, type PressedKey, type Refusal, rightHand, stopAsking, useKeyMap } from "./keyBinds";
import { keyName, withKeyLayout } from "./keyLayout";
import { usingKeys } from "./panelKeys";
import { settingGroup } from "./settingToggle";

type Row = readonly [game: string, does: string];

/** Only keys that do something everywhere; keys of one panel follow the letter they stand on. */
export const KEY_ROWS: readonly (readonly [string, readonly Row[]])[] = [
  [
    "Moving",
    [
      ["KeyW", "Forward"],
      ["KeyS", "Back, brake"],
      ["KeyA", "Left"],
      ["KeyD", "Right"],
      ["ShiftLeft", "Run"],
      ["Space", "Jump, handbrake"],
    ],
  ],
  [
    "Doing",
    [
      ["KeyE", "Talk, open, ride"],
      ["KeyQ", "Use what you hold"],
      ["KeyC", "Skis on and off"],
      ["KeyR", "Snowball, reload"],
      ["KeyF", "Punch"],
      ["KeyG", "Shove, aim a gun"],
      ["KeyV", "Kick, hood view"],
      ["KeyB", "Brush off snow"],
    ],
  ],
  [
    "Opening",
    [
      ["Tab", "Your stuff and emotes"],
      ["KeyI", "Your stuff"],
      ["KeyY", "Emotes"],
      ["KeyP", "Phone"],
      ["KeyM", "Map"],
      ["KeyJ", "Today's list"],
      ["KeyH", "Controls"],
    ],
  ],
  [
    "Other players and sound",
    [
      ["KeyT", "Hold to talk"],
      ["KeyU", "Join"],
      ["KeyK", "Skip, car radio"],
      ["KeyL", "Call everyone"],
      ["KeyN", "Sound on or off"],
    ],
  ],
];

const DOES = new Map(KEY_ROWS.flatMap(([, rows]) => rows));

const WHY: Record<Refusal, string> = {
  fixed: "Esc, Enter and Backspace stay where they are.",
  arrows: "The arrow keys already walk, and choose in menus.",
  digits: "The numbers pick from wheels and lists.",
  chat: "That key opens the chat.",
  accent: "That key only makes accents.",
  browser: "The browser keeps that key for itself.",
};

const CSS = `
.snd-panel.keys :is(.snd-tabs,.snd-body){display:none}
.snd-panel .snd-keys{display:none;flex-direction:column;flex:0 1 auto;min-height:0;margin-top:8px}
.snd-panel.keys .snd-keys{display:flex}
.snd-keys button{font:inherit;color:inherit;cursor:pointer}
.snd-panel .set-btn{box-sizing:border-box;min-height:32px;padding:0 10px;border:0;border-radius:var(--r-sm);background:var(--frost);color:var(--paper);font:600 var(--t-body)/1 var(--f-display);cursor:pointer}
.snd-panel .set-btn:hover{background:var(--sign);color:var(--ink)}
.snd-panel .set-btn:disabled{opacity:.45;pointer-events:none}
.keys-say{min-height:34px;margin:8px 0 6px;color:var(--muted);font-size:var(--t-small);line-height:17px}
.keys-list{flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;margin:0 -8px;border-block:1px solid var(--rule)}
.keys-list h5{margin:0;padding:12px 8px 4px;font:600 var(--t-body)/1.2 var(--f-display)}
.keys-list button{display:flex;align-items:center;gap:8px;width:100%;min-height:30px;padding:2px 8px;border:0;background:transparent;text-align:left}
.keys-list button:hover{background:var(--frost)}
.keys-list button:focus-visible{outline:2px solid var(--sign);outline-offset:-2px}
.keys-list small{margin-left:auto;color:var(--muted);font-size:var(--t-small)}
.keys-list small:empty{margin-left:auto}
.keys-list kbd{min-width:28px;text-transform:none}
.snd-panel .keys-list .asked kbd{background:var(--sign);color:var(--ink)}
.keys-foot{display:flex;gap:6px;margin:10px 0 8px}
.keys-foot button{flex:1}
`;

const HOW = "Choose a row, then press the key you want for it.";

const movedToo = (game: string, was: string): string => {
  const other = pressedBy(keyMap(), was);
  return other !== game && DOES.has(other) ? ` ${DOES.get(other)} moved to ${keyName(other)}.` : "";
};

export function mountKeySettings(): void {
  const group = settingGroup("controls");
  const panel = group?.closest<HTMLElement>(".snd-panel");
  if (!group || !panel || TOUCH) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const line = document.createElement("label");
  // without aria-label the label's text, "Keys", is read as the button's name
  line.innerHTML = `Keys<button type="button" class="set-btn" aria-label="Change keys">Change keys</button>`;
  const open = line.querySelector("button")!;
  group.prepend(line);

  const view = document.createElement("div");
  view.className = "snd-keys";
  view.innerHTML =
    `<div><button type="button" class="set-btn" data-k="back">Back to settings</button></div><div class="keys-say" role="status"></div>` +
    `<div class="keys-list">${KEY_ROWS.map(
      ([name, rows]) =>
        `<h5>${name}</h5>${rows.map(([game, does]) => `<button type="button" data-game="${game}"><span>${does}</span><small></small><kbd></kbd></button>`).join("")}`,
    ).join("")}</div>` +
    `<div class="keys-foot"><button type="button" class="set-btn" data-k="right">Right-hand keys</button><button type="button" class="set-btn" data-k="reset">Original keys</button></div>`;
  panel.append(view);
  const say = view.querySelector<HTMLElement>(".keys-say")!;
  const back = view.querySelector<HTMLButtonElement>("[data-k=back]")!;
  const reset = view.querySelector<HTMLButtonElement>("[data-k=reset]")!;
  const rows = [...view.querySelectorAll<HTMLButtonElement>("[data-game]")];
  let asking: HTMLButtonElement | null = null;

  const tell = (text: string): void => void (say.textContent = keysKept() ? text : `${text} This browser can't keep it for the next visit.`);
  const draw = (): void => {
    for (const row of rows) {
      const game = row.dataset.game!;
      const moved = keyOf(keyMap(), game) !== game;
      row.classList.toggle("asked", row === asking);
      row.querySelector("kbd")!.textContent = row === asking ? "Press a key" : keyName(game);
      row.querySelector("small")!.textContent = moved && row !== asking ? `was ${keyName(game, {})}` : "";
    }
    reset.disabled = !keysMoved();
  };
  const stop = (): void => {
    if (!asking) return;
    asking = null;
    stopAsking();
    draw();
  };
  const ask = (row: HTMLButtonElement): void => {
    asking = row;
    const game = row.dataset.game!;
    say.textContent = `Press the new key for “${DOES.get(game)}”. Esc leaves it as it is.`;
    askForKey((key: PressedKey | null, why: Refusal | null) => {
      if (why) return void (say.textContent = `${WHY[why]} Press another one.`);
      asking = null;
      if (key) {
        const was = keyOf(keyMap(), game);
        moveKey(game, key);
        tell(`${DOES.get(game)}: ${keyName(game)}.${movedToo(game, was)}`);
      } else say.textContent = HOW;
      draw();
    });
    draw();
  };
  const show = (on: boolean): void => {
    stop();
    panel.classList.toggle("keys", on);
    say.textContent = HOW;
    if (usingKeys() && panel.classList.contains("show")) (on ? back : open).focus();
  };

  open.addEventListener("click", () => show(true));
  back.addEventListener("click", () => show(false));
  panel.addEventListener("close", () => show(false));
  window.addEventListener("blur", stop);
  for (const row of rows) row.addEventListener("click", () => (row === asking ? stop() : ask(row)));
  view.querySelector("[data-k=right]")!.addEventListener("click", () => {
    stop();
    useKeyMap(rightHand());
    tell(
      `${["KeyW", "KeyA", "KeyS", "KeyD"].map((k) => keyName(k)).join(" ")} walk, ${keyName("KeyE")} talks and opens, ${keyName("KeyQ")} uses what you hold.`,
    );
  });
  reset.addEventListener("click", () => {
    stop();
    useKeyMap({});
    tell("Every key is back where it was.");
  });
  withKeyLayout(draw);
}
