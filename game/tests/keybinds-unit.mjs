import { build } from "./helpers/build.mjs";

const handlers = { keydown: [], keyup: [], blur: [] };
const disk = new Map();
let full = false;
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class extends HTMLElement {};
globalThis.HTMLSelectElement = class extends HTMLElement {};
globalThis.window = { addEventListener: (type, fn) => handlers[type]?.push(fn) };
globalThis.screen = { width: 1280, height: 800 };
globalThis.location = { search: "" };
globalThis.localStorage = {
  getItem: (k) => disk.get(k) ?? null,
  setItem(k, v) {
    if (full) throw new Error("no room");
    disk.set(k, v);
  },
  removeItem: (k) => disk.delete(k),
};

const out = await build({
  stdin: {
    contents: `export * from "./src/ui/keyBinds.ts"; export * from "./src/ui/keyLayout.ts"; export { relabelOwn } from "./src/ui/ownKeys.ts"; export { promptHtml } from "./src/ui/promptHtml.ts"; export { helpCard } from "./src/ui/helpCard.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const code = `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`;
const K = await import(code);

let failed = 0;
const same = (got, want, msg) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${good ? "PASS" : "FAIL"} ${msg}${good ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!good) failed++;
};

const send = (type, code, more = {}) => {
  let stopped = false;
  const e = {
    type,
    code,
    key: code.replace(/^Key/, "").toLowerCase(),
    target: null,
    isTrusted: true,
    repeat: false,
    shiftKey: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopImmediatePropagation: () => (stopped = true),
    ...more,
  };
  for (const fn of handlers[type]) if (!stopped) fn(e);
  return stopped ? null : e;
};
const press = (code, more) => send("keydown", code, more)?.code ?? null;
const lift = (code, more) => send("keyup", code, more)?.code ?? null;
const tap = (code, more) => [press(code, more), lift(code, more)];
const choose = (game, code, key) => {
  let told = null;
  K.askForKey((k, why) => {
    told = why ?? k;
    if (k) K.moveKey(game, k);
  });
  press(code, key === undefined ? {} : { key });
  lift(code);
  return told;
};

same(tap("KeyE"), ["KeyE", "KeyE"], "every key is itself at first");
same(choose("KeyE", "KeyF"), { code: "KeyF", label: "F" }, "the pressed key is told");
same(
  [tap("KeyF"), tap("KeyE")],
  [
    ["KeyE", "KeyE"],
    ["KeyF", "KeyF"],
  ],
  "F does what E did, and E does what F did",
);
same(
  K.promptHtml("<b>E</b>: Talk · <b>F</b>: Punch").replace(/<i.*?<\/i>/g, ""),
  "<b>F</b> Talk · <b>E</b> Punch",
  "the prompt names both, neither read twice",
);
same(choose("KeyE", "KeyX"), { code: "KeyX", label: "X" }, "moved on to a third key");
same([press("KeyX"), press("KeyE"), press("KeyF")], ["KeyE", "KeyF", "KeyX"], "no key of the game is without a place");
for (const c of ["KeyX", "KeyE", "KeyF"]) lift(c);
choose("KeyE", "KeyE");
choose("KeyF", "KeyF");
same([K.keysMoved(), disk.has("levisim.keybinds")], [false, false], "put back one by one, nothing is left on the disk");

choose("KeyE", "KeyF");
class Field extends HTMLInputElement {
  type = "text";
}
same(tap("KeyF", { target: new Field() }), ["KeyF", "KeyF"], "typing is never changed");
same(press("KeyF", { ctrlKey: true }), "KeyF", "nor are the browser's shortcuts");
same(press("KeyF", { isTrusted: false }), "KeyF", "a touch button or a controller presses the game's own key");
press("KeyF");
same(lift("KeyF", { target: new Field() }), "KeyE", "a key held while the chat opens lets go of what it pressed");
press("KeyF");
K.useKeyMap({});
same(lift("KeyF"), "KeyE", "and so does one held while the keys are put back");
same(tap("KeyF"), ["KeyF", "KeyF"], "after that it is itself");

same(
  [
    ["Enter", "Enter"],
    ["Backspace", "Backspace"],
    ["ArrowUp", "ArrowUp"],
    ["Digit4", "4"],
    ["Slash", "/"],
    ["NumpadDivide", "/"],
    ["BracketRight", "Dead"],
    ["F5", "F5"],
    ["ControlLeft", "Control"],
    ["MetaLeft", "Meta"],
  ].map(([c, k]) => choose("KeyE", c, k)),
  ["fixed", "fixed", "arrows", "digits", "chat", "chat", "accent", "browser", "browser", "browser"],
  "keys that cannot be used say why",
);
same(press("Escape"), null, "Esc ends the question and closes nothing");
lift("Escape");
same([K.keysMoved(), press("Escape")], [false, "Escape"], "and is Esc again");
let cancelled = "no";
K.askForKey((k, why) => (cancelled = `${k} ${why}`));
press("Escape", { isTrusted: false });
same(cancelled, "null null", "a controller's way out ends it too");

choose("KeyW", "Minus", "-");
const typedBy = (code, key) => {
  const e = send("keydown", code, { key });
  const seen = [e.code, e.key, K.physicalKey(e), !!e.defaultPrevented];
  lift(code);
  return seen;
};
same(typedBy("Minus", "-"), ["KeyW", "w", "-", true], "walking with the - key does not zoom the map");
same(typedBy("KeyW", "w"), ["Minus", "-", "w", true], "which W does now");
same([K.zoomKey("−"), K.zoomKey("+")], ["W", "+"], "the map names the key that zooms");
const picked = send("keydown", "KeyW", { target: new HTMLSelectElement() });
same([picked.code, !!picked.defaultPrevented], ["Minus", false], "a letter still finds an entry in a list");
lift("KeyW");
K.useKeyMap({});
choose("KeyE", "Minus", "ß");
same(K.keyText("Press E"), "Press ß", "a letter without a capital is named as printed");
K.useKeyMap({});

const shift = (type, code, shiftKey) => {
  const e = send(type, code, { shiftKey, key: code.startsWith("Shift") ? "Shift" : "x" });
  return [e.code, e.shiftKey];
};
choose("ShiftLeft", "KeyX");
same(shift("keydown", "KeyX", false), ["ShiftLeft", true], "Run on X counts as Shift");
same(shift("keydown", "KeyC", false), ["KeyC", true], "together with another key as well");
lift("KeyC");
same(shift("keyup", "KeyX", false), ["ShiftLeft", false], "until it is let go");
same(shift("keydown", "ShiftLeft", true), ["KeyX", false], "and the old Shift is none");
lift("ShiftLeft");
K.useKeyMap({});

const e = (() => {
  choose("Space", "Tab", "Tab");
  return send("keydown", "Tab", { key: "Tab", shiftKey: true });
})();
same([e.code, K.physicalCode(e), K.physicalShift(e)], ["Space", "Tab", true], "menus still know the key that was pressed");
lift("Tab");
K.useKeyMap({});

choose("KeyE", "Semicolon", "ö");
choose("KeyQ", "IntlBackslash", "<");
choose("Space", "Numpad0", "0");
same(
  K.keyText("<b>E</b> Talk · <b>Q</b> Sip · Space jump"),
  "<b>Ö</b> Talk · <b>‹</b> Sip · Num 0 jump",
  "a Finnish key is named as printed, and none breaks the page",
);
const reload = async (name) => {
  const mine = { ...handlers };
  Object.assign(handlers, { keydown: [], keyup: [], blur: [] });
  const page = await import(`${code}#${encodeURIComponent(name)}`);
  Object.assign(handlers, mine);
  return page;
};
const again = await reload("again");
same(again.keyText("Press E"), "Press Ö", "the choice is there after a reload");
for (const bad of ["{", "7", '{"map":{"KeyE":"KeyF"}}', '{"map":{"Escape":"KeyE","KeyE":"Escape"}}', '{"map":{"KeyE":"KeyF","KeyF":"KeyF"}}', '{"map":[1]}']) {
  disk.set("levisim.keybinds", bad);
  same((await reload(bad)).keysMoved(), false, `a damaged choice is left out: ${bad}`);
}
K.useKeyMap({});
full = true;
choose("KeyE", "KeyF");
same([press("KeyF"), K.keysKept()], ["KeyE", false], "without storage the key moves for this visit and the player can be told");
lift("KeyF");
full = false;

K.useKeyMap(K.rightHand());
same(
  [..."IJKLOU"].map((c) => tap(`Key${c}`)[0]),
  [..."WASDEQ"].map((c) => `Key${c}`),
  "right-hand keys: I J K L walk, O and U do the rest",
);
same(new Set(Object.values(K.rightHand())).size, Object.keys(K.rightHand()).length, "no two of them press the same");
same(K.keyText("Hold W to ski · WASD: stand up"), "Hold I to ski · IJKL: stand up", "in the texts too");
K.useKeyMap({});

choose("KeyE", "KeyA", "q");
send("keydown", "KeyW", { key: "z" });
same([K.keyText("Press E"), K.keyText("Press A"), K.keyText("Press W")], ["Press Q", "Press E", "Press Z"], "a French keyboard with a moved key");
send("keydown", "KeyW", { key: "w" });
K.useKeyMap({});

const mark = (text) => K.relabelOwn(text, (k) => `[${k}]`);
for (const [text, want] of [
  ["Hold E", "Hold [E]"],
  ["W A S D", "[W] [A] [S] [D]"],
  ["S / Space", "[S] / [Space]"],
  ["<b>E</b>/<b>WASD</b>: Stand up", "<b>[E]</b>/<b>[W] [A] [S] [D]</b>: Stand up"],
  ['<b data-code="KeyQ">Q</b>', '<b data-code="KeyQ">[Q]</b>'],
  ["Rock it free: W, S, W, S…", "Rock it free: [W], [S], [W], [S]…"],
  ["Let go of the lift. let go of W, then hold <b>S</b>", "Let go of the lift. let go of [W], then hold <b>[S]</b>"],
  ["Sit down on a slope (Shift+C) and slide", "Sit down on a slope ([Shift]+[C]) and slide"],
  ["It's empty. Q to put the glass down.", "It's empty. [Q] to put the glass down."],
  ["The prompt at the bottom says what E and Q do.", "The prompt at the bottom says what [E] and [Q] do."],
  ["Lose them or stop (S) and give up.", "Lose them or stop ([S]) and give up."],
  ["Hold I to draw it. I go first.", "Hold [I] to draw it. I go first."],
  ["Shot down, W kick · A/D steer", "Shot down, [W] kick · [A]/[D] steer"],
  ["Plan C fails. A tourist gets Vitamin C, Erkki E.", null],
  ["Shift over at Bar. ★ Night Shift", null],
  ["Piste G.2, −5 °C inside! R.I.P. FROSTY", null],
  ["Lift a wallet. Ethics end at −20 °C.", null],
  ["I lost a boot! (I left the keys in.) A pistol.", null],
  ["1–8 · Esc back · Enter", null],
])
  same(mark(text), want ?? text, want ? `"${text}" names keys` : `"${text}" names none`);
const card = mark(K.helpCard(false));
same(card.replace(/<[^>]*>/g, " ").match(/(?<![\p{L}\p{N}[+])(?:[A-Z]|Space|Tab|Shift)(?![\p{L}\p{N}\]])/gu), null, "no key of the controls card is left out");

process.exit(failed ? 1 : 0);
