import { build } from "./helpers/build.mjs";

const sent = [];
const body = { dispatchEvent: (e) => sent.push(`${e.type === "keydown" ? "+" : "-"}${e.code}`) };
globalThis.window = { addEventListener() {} };
globalThis.location = { search: "" };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.HTMLElement = class {};
globalThis.KeyboardEvent = class {
  constructor(type, init) {
    Object.assign(this, { type }, init);
  }
};
globalThis.document = { body, activeElement: null, querySelector: () => null, querySelectorAll: () => [] };

const out = await build({
  stdin: {
    contents: `export * from "./src/gamepad/layout.ts"; export { Pad } from "./src/gamepad/pad.ts"; export { PadNames, padKind } from "./src/ui/padNames.ts";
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
same(ps.relabel("Plan C fails. A tourist gets Vitamin C, Erkki E."), "Plan C fails. A tourist gets Vitamin C, Erkki E.", "letters that are no keys stay");
same(ps.relabel('<b data-code="KeyQ">Space</b>'), '<b data-code="KeyQ">✕</b>', "the code behind a key cap stays");
same(ps.relabel("Stuck! <b>S</b> reverse"), "Stuck! <b>L2</b> reverse", "reversing is a trigger");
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
let mode = "foot";
let invite = null;
const controls = { stick: null, mouseDX: 0, mouseDY: 0 };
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
invite = null;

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

mode = "map";
frame([BTN.south], [1, 0, 0, 0], { [BTN.r2]: 1 });
same(calls, ["used", "pick", "pan", "zoom"], "on the map: pick, move and zoom");

process.exit(failed ? 1 : 0);
