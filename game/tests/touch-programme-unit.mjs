import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { promptOnButtons } from "./src/ui/promptDup.ts";`,
      `export { touchText } from "./src/ui/touchTexts.ts";`,
      `export { GUIDE_BRIEF } from "../places/levi/content/tours/defs.ts";`,
      `export { Rules } from "./src/events/rules.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installStorageStub();
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const keys = new Set(["e", "q", "c", "space", "jump"]);
const on = (html) => g.promptOnButtons(html, keys);
ok(on("<b>E</b>: Bum a cigarette · <b>Hold E</b>: invite · give · ask the way · <b>C</b>: Skis on"), "a hold label with several things in it is on the button");
ok(on("<b>E</b>: Open · Hold <b>Q</b>: throw"), "both ways of writing a hold are on the buttons");
ok(on("<strong>Wheel</strong> pick"), "the wheel hint is on the buttons");
ok(!on("<b>E</b>: Let go · 3 places free"), "news after a tap label still shows");
ok(!on("<b>E</b>: Open · <b>M</b>: map"), "a key without a button still shows");
ok(!on("IN THE LAKE! · <b>E</b>: climb"), "a line that starts with news still shows");

{
  const brief = g.touchText(g.GUIDE_BRIEF);
  ok(/GAS/.test(brief) && /BRAKE/.test(brief) && !/\b[WS]\b/.test(brief), "the safari guide names the pedals on a phone, not the keys");
}

{
  const rules = new g.Rules({});
  const s = g.newState();
  ok(!rules.sledding(s), "nobody is in a sleigh at first");
  rules.state(s).sled = { done: false };
  ok(rules.sledding(s) && rules.giveUpLabel(s) === "give up the heat", "in a derby heat the sleigh has the player");
  rules.state(s).sled.done = true;
  ok(!rules.sledding(s) && rules.giveUpLabel(s) === null, "after the finish the player is free");
}
process.exit(bad ? 1 : 0);
