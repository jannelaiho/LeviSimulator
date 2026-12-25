import { build } from "./helpers/build.mjs";

const handlers = {};
globalThis.window = {
  addEventListener: (type, fn) => (handlers[type] ??= []).push(fn),
  dispatchEvent: (e) => {
    for (const fn of handlers[e.type] ?? []) fn(e);
  },
};
globalThis.getComputedStyle = (el) => ({ visibility: el.invisible ? "hidden" : "visible" });
globalThis.location = { search: "" };
globalThis.localStorage = { getItem: () => null };

let boxes = {};
let active = null;
const focus = (el) => {
  active = el;
  for (const fn of handlers.focusin) fn({ target: el });
};
class El {
  tabIndex = 0;
  shown = true;
  constructor(selector, children = []) {
    this.selector = selector;
    this.children = children;
    for (const c of children) c.parent = this;
    if (children.length) this.tabIndex = -1;
  }
  checkVisibility() {
    return this.shown && !this.invisible && !this.folded && (this.parent?.checkVisibility() ?? true);
  }
  // as in Chrome, where the contents of a closed <details> keep their boxes
  getClientRects() {
    return this.shown && (this.parent?.getClientRects().length ?? 1) ? [{}] : [];
  }
  matches(s) {
    return s.split(",").includes(this.selector);
  }
  querySelectorAll() {
    return this.children;
  }
  closest(s) {
    return this.matches(s) ? this : (this.parent?.closest(s) ?? null);
  }
  focus() {
    focus(this);
  }
  scrollIntoView() {}
}
class Input extends El {
  checked = false;
  constructor(type, name = "") {
    super("input");
    this.type = type;
    this.name = name;
  }
}
globalThis.HTMLElement = El;
globalThis.HTMLInputElement = Input;
globalThis.document = {
  querySelector: (s) => boxes[s] ?? null,
  querySelectorAll: (s) => (boxes[s] ? [boxes[s]] : []),
  addEventListener() {},
  get activeElement() {
    return active;
  },
};

const out = await build({
  stdin: {
    contents: `export { Controls } from "./src/player/controls.ts"; export { focusFirst, padMove } from "./src/ui/panelKeys.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Controls, focusFirst, padMove } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

const controls = new Controls({ addEventListener() {} });
const pressed = [];
let lost = 0;
controls.onPress = (code) => pressed.push(code);
controls.onLost = () => lost++;
const send = (type, code, more = {}) => {
  const e = { code, key: code, target: active, isTrusted: true, stopped: false, ...more };
  e.preventDefault = () => (e.prevented = true);
  e.stopImmediatePropagation = () => (e.stopped = true);
  for (const fn of handlers[type] ?? []) if (!e.stopped) fn(e);
  return e;
};
const key = (code, more) => {
  pressed.length = 0;
  const e = send("keydown", code, more);
  send("keyup", code, more);
  return e;
};

key("Tab");
ok(pressed.includes("Tab"), "with nothing open, Tab still reaches the game's wheel");

const play = new El("button");
const online = new Input("radio", "where");
const near = new Input("radio", "where");
online.checked = true;
const settings = new El("button");
boxes = { ".title.show": new El("div", [play, online, near]), ".snd-btn": settings };
key("Tab");
ok(active === play && !pressed.length, "on the title Tab goes to the first button, not to the game");
key("Tab");
key("Tab");
ok(active === settings, "a group of radio buttons is one stop, and the settings button comes after the title");
key("Tab");
ok(active === play, "Tab goes round instead of leaving for the address bar");
key("Tab", { shiftKey: true });
ok(active === settings, "Shift+Tab goes back round");

const allInputs = document.querySelectorAll;
document.querySelectorAll = (s) => (s.startsWith("input[type=radio]") ? [online, near] : allInputs(s));
near.click = () => {
  online.checked = false;
  near.checked = true;
};
online.contains = near.contains = () => false;
const title = boxes[".title.show"];
title.contains = (el) => title.children.includes(el);
active = online;
padMove([title], 1, 0);
ok(near.checked && active === near, "a controller changes the choice in a group of radio buttons");
document.querySelectorAll = allInputs;
near.checked = false;
online.checked = true;
active = settings;

const name = new Input("text");
const create = new El("button");
boxes[".pf-creator.show"] = new El("[tabindex]", [name, create]);
boxes[".pf-creator.show"].focus();
key("Tab");
key("Tab");
key("Tab");
ok(active === name, "a panel that holds the focus itself keeps Tab on its own controls");
delete boxes[".pf-creator.show"];

const legend = new El("button");
const hidden = new El("button");
hidden.shown = false;
boxes[".map2.show"] = new El("div", [hidden, legend]);
active = null;
key("Tab");
ok(active === legend, "Tab stays in the panel in front and passes hidden buttons by");
const { checkVisibility } = El.prototype;
hidden.shown = true;
hidden.folded = true;
active = null;
key("Tab");
ok(active === legend, "Tab passes by what a closed section hides");
hidden.folded = false;
El.prototype.checkVisibility = undefined;
for (const how of ["shown", "invisible"]) {
  hidden.shown = how !== "shown";
  hidden.invisible = how === "invisible";
  active = null;
  key("Tab");
  ok(active === legend, `without checkVisibility (Safari before 17.4) Tab passes hidden buttons by too (${how})`);
}
El.prototype.checkVisibility = checkVisibility;
const space = key("Space");
ok(!pressed.length && !space.prevented, "Space presses the button Tab went to");
send("keydown", "Enter", { defaultPrevented: true });
ok(pressed.includes("Enter"), "a control that turned Enter down leaves it to the panel");
key("KeyM");
ok(pressed.includes("KeyM"), "the game's own keys still work with a button in focus");
send("pointerdown");
focus(legend);
key("KeyW");
key("Space");
ok(pressed.includes("Space"), "a button last clicked with the mouse does not take Space from the game");

boxes = {};
const taxi = new El("button");
const card = new El(".pop-card.show", [taxi]);
active = null;
key("Tab");
ok(active === null && pressed.includes("Tab"), "a card that came up by itself leaves Tab to the game");
focusFirst(card);
ok(active === taxi, "a card opened with the keys takes the focus");
key("Tab");
ok(active === taxi && !pressed.length, "and keeps Tab");
send("pointerdown");
active = null;
focusFirst(card);
ok(active === null, "a card opened with the mouse does not");

send("keydown", "KeyW");
send("keydown", "MetaLeft", { metaKey: true });
ok(!controls.held("KeyW") && lost === 1, "Cmd lets go of held keys, as macOS never reports them released");
pressed.length = 0;
send("keydown", "KeyR", { metaKey: true });
ok(!controls.held("KeyR") && !pressed.length, "Cmd+R is not the game's R");
key("KeyC", { ctrlKey: true });
ok(!pressed.length, "Ctrl+C is not the game's C");
send("keydown", "KeyG");
send("blur");
ok(!controls.held("KeyG") && lost === 2, "leaving the window lets go of held keys");
send("blur");
ok(lost === 2, "with nothing held there is nothing to let go of");

const appIcon = new El("button");
const answer = new El("button");
const call = new El("div", [answer]);
boxes = { ".ph.show": new El("div", [appIcon, call]), ".ph.show .vc-call.busy": call };
active = null;
key("Tab");
ok(active === answer, "with a call on the open phone Tab goes to its buttons, not to the apps behind it");
key("Tab");
ok(active === answer, "and stays there");

process.exit(failed ? 1 : 0);
