import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { PromptLine } from "./src/boot/promptLine.ts";
export { registerAction, PRIORITY } from "./src/player/actions.ts";
export { PromptFade } from "./src/player/promptFade.ts";
export { newState } from "./src/sim/index.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { PromptLine, registerAction, PRIORITY, PromptFade, newState } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

let clock = 100_000;
performance.now = () => clock;
const settled = () => {
  line.text();
  clock += 1000;
  return line.text();
};

const state = newState();
Object.assign(state.player, { x: 0, y: 0, z: 0, vx: 0, vz: 0, mode: "walk" });
let note = null;
let override = null;
let info = null;
let sideGuideHasE = false;
const closed = { isOpen: false };
const line = new PromptLine({
  run: { state },
  host: {
    get: (name) => (name === "brawl" ? { down: false, fightAt: -1e9, busy: () => false } : name === "interiors" ? { fight: { fighting: false } } : closed),
    maybe: (name) => (name === "controlHints" ? { fight() {}, showActions: () => ({ e: sideGuideHasE, q: false }) } : undefined),
    promptOverride: () => override,
    promptNote: () => note,
  },
  choice: closed,
  help: closed,
  map: closed,
  drive: { info: () => info, driving: () => null },
  npcs: { angryCount: 0 },
  promptFade: new PromptFade(),
});

const DOOR = "<b>E</b>: Open the door";
const NOTE = "The net slides in under the ice.";
let atDoor = true;
registerAction({ id: "test:door", priority: PRIORITY.talk, label: () => (atDoor ? "Open the door" : null), run: () => true });

ok(settled() === DOOR, `without a message the line says what E does (${line.text()})`);
note = NOTE;
ok(line.text() === `${NOTE} · ${DOOR}`, `a passing message keeps the action beside it (${line.text()})`);
sideGuideHasE = true;
ok(line.text() === NOTE, "an action the side guide already lists is not said twice");
sideGuideHasE = false;
atDoor = false;
ok(settled() === NOTE, "a message with nothing in reach stands alone");
atDoor = true;
settled();
info = { text: "<b>POLIISI!</b> Stop the vehicle", only: true };
ok(line.text() === `${NOTE} · ${info.text}`, "a message does not hide the police stop");
info = null;
override = "Hold any key to skip";
ok(line.text() === override, "a line for danger or a cutscene still takes everything");
override = "";
ok(line.text() === "", "an empty override still clears the line");

process.exit(failed ? 1 : 0);
