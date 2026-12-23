import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { TOUCH } from "./src/ui/device.ts";
export { PromptLine } from "./src/boot/promptLine.ts";
export { registerAction, PRIORITY } from "./src/player/actions.ts";
export { PromptFade } from "./src/player/promptFade.ts";
export { newState } from "./src/sim/index.ts";
export { wantedOf } from "./src/sim/wanted.ts";
export { brawlState } from "./src/sim/brawlState.ts";
export { interestBar, interestStars } from "./src/ui/policeInterest.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
put("localStorage", { getItem: () => null, setItem() {} });
put("location", { search: "?touch" });
put("screen", { width: 844, height: 390 });
put("addEventListener", () => {});
put("window", globalThis);
const { TOUCH, PromptLine, registerAction, PRIORITY, PromptFade, newState, wantedOf, brawlState, interestBar, interestStars } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

let clock = 100_000;
performance.now = () => clock;
const state = newState();
let info = null;
const closed = { isOpen: false };
const line = new PromptLine({
  run: { state },
  host: {
    get: (name) =>
      ({
        brawl: { down: false, fightAt: -1e9, busy: () => false },
        interiors: { fight: { fighting: false }, bar: { busy: false } },
        events: { karaoke: { active: false } },
      })[name] ?? closed,
    maybe: () => undefined,
    promptOverride: () => null,
    promptNote: () => null,
  },
  choice: closed,
  help: closed,
  map: closed,
  drive: { info: () => info, driving: () => null },
  npcs: { angryCount: 0 },
  promptFade: new PromptFade(),
});
const shownFor = (seconds) => {
  let last = -1;
  for (let i = 0; i <= seconds * 4; i++, clock += 250) if (line.text() !== "") last = i / 4;
  return last;
};

ok(TOUCH, "the test runs as a touch screen");
info = { text: "<b>POLIISI!</b> Stop the vehicle", only: true };
const first = shownFor(20);
ok(first >= 3 && first <= 8, `the call to stop is read and then leaves the road free (${first} s of 20)`);
info = null;
shownFor(5);
info = { text: "<b>POLIISI!</b> Stop the vehicle", only: true };
ok(line.text() === info.text, "the next chase says it again");

registerAction({ id: "seat", priority: PRIORITY.talk, label: () => "Get out", run: () => true });
info = { text: "Riding with Testi", standing: true };
shownFor(1);
ok(line.text() === "<b>E</b>: Get out", `a passenger's line holds only what the button says, so it hides (${line.text()})`);

state.drive = { heat: 45 };
brawlState(state).heat = 90;
state.brawl.policeComing = true;
ok(interestStars(state) > 0 && interestBar(state), "before a chase the interest of the police shows");
for (const phase of ["chase", "search"]) {
  wantedOf(state).phase = phase;
  ok(interestStars(state) === 0 && !interestBar(state), `in a ${phase} only the chase plate counts stars`);
}

process.exit(failed ? 1 : 0);
