import { build } from "./helpers/build.mjs";

const sent = [];
const body = { dispatchEvent: (e) => sent.push(`${e.type === "keydown" ? "+" : "-"}${e.code}`) };
globalThis.window = { addEventListener() {} };
globalThis.location = { search: "" };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.HTMLElement = class {};
globalThis.HTMLInputElement = class {};
globalThis.HTMLSelectElement = class {};
globalThis.KeyboardEvent = class {
  constructor(type, init) {
    Object.assign(this, { type }, init);
  }
};
globalThis.document = { body, activeElement: null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };

const out = await build({
  stdin: {
    contents: `export * from "./src/gamepad/layout.ts"; export { Pad } from "./src/gamepad/pad.ts"; export { default as feature } from "./src/gamepad/gamepad.feature.ts"; export { PadNames, padKind } from "./src/ui/padNames.ts";
      export { keyText, namePadButtons, pickName } from "./src/ui/keyLayout.ts"; export { promptHtml } from "./src/ui/promptHtml.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { BTN, Pad, PadNames } = M;

let failed = 0;
const ok = (c, m, got) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}${c || got === undefined ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!c) failed++;
};
const same = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m, got);

const ps = new PadNames("playstation");
const xbox = new PadNames("xbox");

const ON_FOOT = { E: "west", Q: "east", C: "north", Space: "south", Tab: "l1", R: "r1", F: "r2", G: "l2", V: "r3", M: "view" };
for (const [key, button] of Object.entries(ON_FOOT)) {
  const code = key.length === 1 ? `Key${key}` : key;
  same(M.keyFor("foot", BTN[button]), code, `${button} presses ${key} on foot`);
  same(ps.relabel(`<b>${key}</b>`), `<b>${ps.buttons[button]}</b>`, `and the texts name ${key} by that button`);
}
for (const [key, way] of Object.entries({ P: "up", Y: "down", J: "left" })) {
  same(M.keyFor("foot", BTN[way]), `Key${key}`, `the cross pressed ${way} is ${key}`);
}
same(M.keyFor("drive", BTN.left), "KeyK", "the radio in a car");

same(ps.relabel("<b>Hold E</b> Pack a big one · <b>Q</b> Sip"), "<b>Hold □</b> Pack a big one · <b>○</b> Sip", "a prompt on PlayStation");
same(xbox.relabel("<b>E</b> Talk · <b>Q</b> Sip · <b>C</b> Skis"), "<b>X</b> Talk · <b>B</b> Sip · <b>Y</b> Skis", "a prompt on Xbox, no name read twice");
same(ps.relabel("Hold Q: throw it. Press E to sit"), "Hold ○: throw it. Press □ to sit", "keys inside a message");
same(ps.relabel("I lost a boot! Sorry, I can't"), "I lost a boot! Sorry, I can't", "a person saying I is not a key");
same(ps.relabel("Shift over at Bar. ★ Night Shift"), "Shift over at Bar. ★ Night Shift", "nor is a night shift");
same(ps.relabel("A pistol. (Hold I to use it.) W kick, Shift run"), "A pistol. (Hold L1 to use it.) stick ↑ kick, L3 run", "but both are where a key is named");
same(ps.relabel("W pole · A/D carve · S plough · Space jump"), "stick ↑ pole · stick ←→ carve · stick ↓ plough · ✕ jump", "the skiing hint names no key");
same(
  xbox.relabel("hold <b>S</b> backflip · <b>A</b>/<b>D</b> spin. Alternate <b>A</b> / <b>D</b>"),
  "hold <b>stick ↓</b> backflip · <b>stick ←→</b> spin. Alternate <b>stick ←→</b>",
  "no A is left that an Xbox player would press",
);
same(
  ps.relabel("Rock it free: W, S, W, S… stop the vehicle (S). Do a backflip! (S)"),
  "Rock it free: R2, L2, R2, L2… stop the vehicle (L2). Do a backflip! (stick ↓)",
  "S is the brake in a car and the stick in the air",
);
same(ps.relabel("W kick · A/D steer · S brake."), "R2 kick · stick ←→ steer · L2 brake.", "a kick sled goes by the triggers");
same(ps.relabel("Plan C fails. A tourist gets Vitamin C, Erkki E."), "Plan C fails. A tourist gets Vitamin C, Erkki E.", "letters that are no keys stay");
same(ps.relabel('<b data-code="KeyQ">Space</b>'), '<b data-code="KeyQ">✕</b>', "the code behind a key cap stays");
same(ps.relabel("<b>Space</b> / <b>F</b> / <b>Click</b> on the pulse"), "<b>✕</b> on the pulse", "arm wrestling names one button");
same(
  ps.relabel("<b>Space</b> on the kick · <b>E</b> stop"),
  "<b>✕</b> on the kick · <b>○</b> stop",
  "the conga stops with the button no table or door beside it takes",
);
same(ps.relabel("<kbd>Space</kbd>Climb<kbd>Shift</kbd>Sink"), "<kbd>R2</kbd>Climb<kbd>L2</kbd>Sink", "a helicopter climbs and sinks with the triggers");
same(ps.relabel("<kbd>E</kbd> or <kbd>Esc</kbd> to close"), "<kbd>○</kbd> to close", "a notice board is closed as every panel");
same(ps.relabel("Enter answer · Backspace decline"), "D-pad → answer · D-pad ← decline", "a call that rings");
same(
  ["Mic · hold T", "Hold T", "T", "Hold T to talk", "Mic live · T mutes", "Room mic muted · T", "You're still muted; T unmutes."]
    .map((t) => ps.relabel(t))
    .join("|"),
  "Mic · hold D-pad →|Hold D-pad →|D-pad →|Hold D-pad → to talk|Mic live · D-pad → mutes|Room mic muted · D-pad →|You're still muted; D-pad → unmutes.",
  "the microphone goes by the D-pad",
);
same(xbox.relabel("Mic · hold T"), "Mic · hold D-pad →", "on Xbox too");
same(ps.relabel("Model T. A T-shirt"), "Model T. A T-shirt", "no other T is a key");
same(ps.relabel("P call screen"), "D-pad ↑ call screen", "a call that goes on");
same(ps.relabel("Stuck! <b>S</b> reverse"), "Stuck! <b>L2</b> reverse", "reversing is a trigger");
same(ps.relabel("POLIISI! Pull over: stop the vehicle (<b>S</b>)"), "POLIISI! Pull over: stop the vehicle (<b>L2</b>)", "and so is stopping for the police");
same(M.padKind("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)"), "playstation", "a PS5 controller");
same(M.padKind("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"), "xbox", "an Xbox controller");

M.namePadButtons("playstation");
same(M.promptHtml("<b>E</b> Talk").includes("□"), true, "the prompt line names the controller's buttons");
same([0, 1, 2, 3, 4].map(M.pickName), ["✕", "□", "△", "R1", "L1"], "a short list is picked with the buttons");
same(
  M.PICK_ORDER.map((b) => M.keyFor("pick", BTN[b])),
  ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5"],
  "which press the numbers of the list",
);
M.namePadButtons(null);
same([M.keyText("<b>E</b>"), M.pickName(0)], ["<b>E</b>", "1"], "back to the keys");

const v = { x: 9, y: 9 };
ok(M.shapeStick(0.1, -0.08, v) === 0 && v.x === 0 && v.y === 0, "a stick a little off centre stands still");
ok(M.shapeStick(0.97, 0, v) === 1 && v.x === 1, "a worn stick still reaches full speed", v);
M.shapeStick(0.4, 0, v);
ok(v.x > 0.2 && v.x < 0.5, "half a push is a slow walk", v);

const box = (left, top, w = 100, h = 20) => ({ left, top, right: left + w, bottom: top + h });
const grid = [box(200, 0), box(0, 40), box(200, 40), box(0, 300)];
same(M.nextInDirection(grid, box(0, 0), 1, 0), 0, "right goes to the button on the same row");
same(M.nextInDirection(grid, box(0, 0), 0, 1), 1, "down goes to the one below, not to a nearer one aside");
same(M.nextInDirection(grid, box(0, 0), 0, -1), -1, "nothing above");

const calls = [];
const aimed = [];
let mode = "foot";
let invite = null;
const controls = { stick: null, mouseDX: 0, mouseDY: 0, sampled: 0 };
const pad = new Pad({
  controls,
  mode: () => mode,
  askedCard: () => false,
  invite: () => invite,
  talk: (on) => calls.push(`talk ${on}`),
  aimWheel: () => calls.push("wheel"),
  aimChoice: () => calls.push("choice"),
  panMap: () => calls.push("pan"),
  zoomMap: () => calls.push("zoom"),
  aimGame: (x, y) => aimed.push([x, y]),
  pickOnMap: () => calls.push("pick"),
  teleportOnMap() {},
  guns: { aim: 0, aimButton: (d) => calls.push(`aim ${d}`), fireOnce: () => calls.push("fire"), setBreath() {}, secondary() {} },
  used: () => calls.push("used"),
});
const frame = (down = [], axes = [0, 0, 0, 0], analog = {}) => {
  sent.length = calls.length = 0;
  const buttons = Array.from({ length: 18 }, (_, i) => ({ pressed: down.includes(i), value: analog[i] ?? (down.includes(i) ? 1 : 0) }));
  pad.frame({ id: "DualSense", axes, buttons }, 0.016);
};

frame();
same([calls, controls.stick], [[], null], "a controller lying on the table does nothing");
frame([BTN.west]);
same([sent, calls], [["+KeyE"], ["used"]], "square presses E");
frame([BTN.west]);
same(sent, [], "once, however long it is held");
mode = "choice";
frame([BTN.west]);
frame([]);
same(sent, ["-KeyE"], "and lets go of E even when a menu has opened since");
mode = "foot";

frame([], [0, -1, 0, 0]);
ok(controls.stick.y === 1 && !controls.stick.run, "pushing the stick walks forward");
frame([BTN.l3], [0, -1, 0, 0]);
frame([], [0, -1, 0, 0]);
ok(controls.stick.run, "a click on the stick runs");
frame();
same(controls.stick, null, "until the stick is let go");
controls.sampled++;
frame([], [0, -1, 0, 0]);
ok(!controls.stick.run, "and the next step is a walk again");
frame([], [0, 0, 1, 0]);
ok(controls.mouseDX > 5, "the right stick turns the camera");

mode = "drive";
frame([], [0.5, -1, 0, 0], { [BTN.r2]: 0.5 });
ok(controls.stick.y > 0.3 && controls.stick.y < 0.6 && controls.stick.x > 0, "half a trigger is half the gas, whatever the stick does", controls.stick);
frame([], [0, 0, 0, 0], { [BTN.l2]: 1 });
same(controls.stick.y, -1, "the left trigger brakes and reverses");
same(sent, [], "and throws no punch");

frame();
mode = "gun";
frame([BTN.l2]);
same(calls, ["used", "aim true"], "the left trigger aims");
mode = "foot";
frame([BTN.l2]);
same(calls, ["aim false"], "until the gun is gone");
frame();

frame([BTN.right]);
same(calls, ["used", "talk true"], "right on the cross talks");
frame();
invite = "other";
frame([BTN.right]);
same(sent, ["+KeyU"], "but says yes while an invitation waits");
frame();
invite = "call";
frame([BTN.right]);
same(sent, ["+Enter"], "and picks up a call that rings");
frame([BTN.left]);
same(sent, ["+Backspace", "-Enter"], "left on the cross declines it");
frame();
invite = null;

frame([], [1, 1, 0, 0]);
frame([], [-1, -1, 0, 0]);
ok(controls.stick === null, "a flick from side to side lets go, or no trick starts in the air", controls.stick);
frame([], [-1, -1, 0, 0]);
ok(controls.stick === null, "and stays so until a step of the game has read it, on a fast screen too", controls.stick);
controls.sampled++;
frame([], [-1, -1, 0, 0]);
ok(controls.stick.x < 0 && controls.stick.y > 0, "and then goes the other way", controls.stick);
controls.sampled++;
frame([], [1, 0, 0, 0]);
controls.sampled++;
frame([], [1, 0, 0, 0]);
frame([], [0.05, 0, 0, 0]);
frame([], [-1, 0, 0, 0]);
ok(controls.stick === null, "a flick seen halfway is not lost either", controls.stick);
controls.sampled++;
mode = "mount";
frame([], [0, -1, 0, 0], { [BTN.r2]: 1 });
frame([], [0, 1, 0, 0], { [BTN.r2]: 1 });
controls.sampled++;
frame([], [0, 1, 0, 0], { [BTN.r2]: 1 });
same(controls.stick.y, -1, "a galloping reindeer can still be stopped");
frame();

mode = "darts";
frame();
for (const axes of [
  [0.4, 0, 0, 0],
  [0, 0, 0.4, 0],
]) {
  aimed.length = 0;
  frame([], axes);
  ok(aimed.length === 1 && aimed[0][0] > 0 && aimed[0][1] === 0 && !sent.length, "either stick, pushed a little, aims a dart", [aimed, sent]);
}
const [slow] = aimed;
aimed.length = 0;
frame([], [0, 0, 1, 0]);
ok(aimed[0][0] > 5 * slow[0], "and further pushed, faster", [slow, aimed]);
mode = "molkky";
frame();
aimed.length = 0;
frame([], [1, 0, 0, 0]);
ok(aimed.length === 1 && !sent.length, "the stick turns a mölkky throw", [aimed, sent]);
frame([], [0, -1, 0, 0]);
same(sent, ["+KeyW"], "and pushed up adds power");
frame();

mode = "derby";
frame([], [1, 0, 0, 0]);
same(sent, ["+KeyD"], "where the game listens to keys, the stick presses them");
pad.letGo();
same(sent, ["+KeyD", "-KeyD"], "a controller that is unplugged lets go of everything");
mode = "foot";
frame([BTN.south]);
sent.length = 0;
pad.letGo();
same([sent, controls.stick], [["-Space"], null], "a held button too");

frame();
mode = "wheel";
frame([], [0, -1, 0, 0]);
same(calls, ["used"], "a stick still pushed from walking picks nothing on a wheel that opens");
frame([], [0, -1, 1, 0]);
same(calls, ["used", "wheel"], "but the other stick does");
frame();
frame([], [0, -1, 0, 0]);
same(calls, ["used", "wheel"], "and so does the first, once it was let go");
frame();

mode = "conga";
frame([BTN.west]);
same(sent, ["+KeyE"], "square leaves the conga, as the text says");
frame();

mode = "map";
frame();
frame([BTN.south], [1, 0, 0, 0], { [BTN.r2]: 1 });
same(calls, ["used", "pick", "pan", "zoom"], "on the map: pick, move and zoom");

frame();

const page = { listeners: {}, loop: null, pad: { id: "DualSense", index: 0, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: [] } };
const press = (down = [], axes = [0, 0, 0, 0]) => {
  page.pad.axes = axes;
  page.pad.buttons = Array.from({ length: 18 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }));
  sent.length = calls.length = 0;
  page.loop((page.now = (page.now ?? 0) + 200));
};
const shown = new Set();
class Panel extends HTMLElement {
  constructor(name) {
    super();
    this.classList = { contains: (c) => c === name };
  }
  checkVisibility = () => true;
  querySelectorAll = () => [];
  contains = () => false;
  dispatchEvent = (e) => sent.push(`panel ${e.type} ${e.code}`);
}
const panels = { ".map2.show": new Panel("map2"), ".snd-panel.show": new Panel("snd-panel") };
Object.assign(document, {
  querySelector: (s) => (shown.has(s) ? panels[s] : null),
  hasFocus: () => true,
  hidden: false,
  createElement: () => ({ remove() {} }),
  head: { append() {} },
  documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
});
window.addEventListener = (type, f) => (page.listeners[type] = f);
globalThis.requestAnimationFrame = (f) => ((page.loop = f), 1);
globalThis.cancelAnimationFrame = () => {};
Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => [page.pad] }, configurable: true });
const quiet = new Proxy(() => undefined, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : undefined) });
const map = {
  isOpen: false,
  pan: () => calls.push("pan"),
  zoomBy: () => calls.push("zoom"),
  pickMiddle: () => calls.push("pick"),
  teleportPicked: () => calls.push("teleport"),
};
const parts = { events: { karaoke: {} }, interiors: { bar: {} }, minigames: {}, crime: { guns: { drawn: () => null, setBreath() {} } } };
const played = { stick: null, mouseDX: 0, mouseDY: 0, byPad: true };
M.feature.mount({
  controls: played,
  ui: { map, choice: {}, overlayOpen: () => map.isOpen },
  get: (name) => parts[name] ?? quiet,
  active: () => true,
  state: () => ({ player: { mode: "walk" } }),
  onDispose() {},
  toast() {},
});
page.listeners.gamepadconnected({ gamepad: page.pad });
press();
press([BTN.view]);
same(sent, ["+KeyM"], "in the game itself: Create opens the map");
map.isOpen = true;
shown.add(".map2.show");
press();
press();
press([BTN.south], [1, 0, 0, 0]);
same(calls, ["pick", "pan"], "and there the stick moves the map and the cross picks a place");
press();
press([BTN.west]);
same(calls, ["teleport"], "square teleports");
const focusable = new Panel("map-btn");
focusable.tabIndex = 0;
focusable.matches = () => false;
focusable.focus = () => (document.activeElement = focusable);
focusable.scrollIntoView = () => {};
panels[".map2.show"].querySelectorAll = () => [focusable];
map.isOpen = false;
shown.clear();
press();
press();
press([BTN.up]);
map.isOpen = true;
shown.add(".map2.show");
press([BTN.up]);
press([BTN.up]);
press([BTN.up]);
same(document.activeElement, null, "the cross that opened the map does not also go to its buttons");
press();
press([BTN.up]);
ok(document.activeElement === focusable, "the next press does");
document.activeElement = null;
shown.add(".snd-panel.show");
press();
press([BTN.east], [1, 0, 0, 0]);
same([calls, sent], [[], ["panel keydown Escape", "panel keyup Escape"]], "settings over the map come first");

process.exit(failed ? 1 : 0);
