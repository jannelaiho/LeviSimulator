import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { parsePrompt, buttonNote } from "./src/ui/parsePrompt.ts"; export { promptOnButtons, PromptHider } from "./src/ui/promptDup.ts"; export { spreadTags, overAny, TAG_H } from "./src/ui/tagSpots.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { parsePrompt, buttonNote, promptOnButtons, PromptHider, spreadTags, overAny, TAG_H } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const check = (ok, what) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const [html, label, hold] of [
  ["<b>E</b>: Order at the bar · <b>Hold E</b>: Grab the chair", "Order at the bar", "Grab the chair"],
  ["<b>E</b>: Talk to the bartender · <b>Hold E</b>: invite · give · ask the way", "Talk to the bartender", "invite · give · ask the way"],
  ["<b>Q</b>: Sip · <b>Hold Q</b>: down it · or not · <b>C</b>: Skis", "Sip", "down it · or not"],
  ["<b>Hold E</b>: Open the gate", "", "Open the gate"],
  ["", "", ""],
]) {
  const got = parsePrompt(html);
  check(same(got, { label, hold }), `"${html}" is ${JSON.stringify(got)}`);
}

const keys = new Set(["e", "q", "c"]);
const stuck = "<b>E</b>: Abandon the vehicle · <b>Q</b>: Horn · <b>Hold Q</b>: max wipers · Stuck! <b>S</b> reverse";
for (const [html, want, action = html] of [
  ["<b>E</b>: Talk · <b>Hold E</b>: invite · give · ask the way", true],
  ["<b>E</b>: Talk · <b>Q</b>: Sip", true],
  ["<b>E</b>: Sit · <b>Hold E</b>: ask Aino &amp; Eero · give", true],
  ["", false],
  ["<b>E</b>: Zip up · <b>WASD</b>: Write", false],
  ["<b>E</b>: Talk · the beer is cold", false, "<b>E</b>: Talk"],
  ["<b>Hold E</b>: invite · give · <b>R</b>: Reload", false],
  ["Wait for the lift", false, ""],
  [stuck, false, "<b>E</b>: Abandon the vehicle"],
  ["<b>E</b>: Talk · <b>Hold E</b>: invite · Stuck!", false, "<b>E</b>: Talk · <b>Hold E</b>: invite"],
])
  check(promptOnButtons(html, keys, action) === want, `"${html}" ${want ? "is all on the buttons" : "needs the line"}`);

const none = { right: 0, bottom: 0 };
const apart = (tags) => tags.every((a, i) => tags.slice(i + 1).every((b) => Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= TAG_H));
const pile = [
  { x: 300, y: 200, w: 120 },
  { x: 310, y: 205, w: 100 },
  { x: 290, y: 215, w: 140 },
];
spreadTags(pile, 3, none);
check(apart(pile) && pile[0].y === 200, `three labels on one spot come apart: ${pile.map((t) => t.y)}`);
const far = [
  { x: 100, y: 200, w: 80 },
  { x: 400, y: 200, w: 80 },
];
spreadTags(far, 2, none);
check(
  far.every((t) => t.y === 200),
  "labels that do not touch stay where they are",
);
const corner = [
  { x: 200, y: 60, w: 100 },
  { x: 500, y: 60, w: 100 },
];
spreadTags(corner, 2, { right: 300, bottom: 120 });
check(corner[0].y === 120 + TAG_H && corner[1].y === 60, "a label over the quest card or the small map goes below it");
const card = { left: 250, right: 450, top: 40, bottom: 130 };
const behind = [
  { x: 300, y: 100, w: 120 },
  { x: 330, y: 120, w: 120 },
  { x: 600, y: 100, w: 120 },
  { x: 350, y: 30, w: 120 },
];
spreadTags(behind, 4, none, [card]);
check(behind[0].y === 130 + TAG_H && behind[1].y === 130 + 2 * TAG_H, "labels over an open card or the New Year sign go below it, and apart");
check(behind[2].y === 100 && behind[3].y === 30, "a label beside or above it stays");
const banner = { left: 250, right: 600, top: 8, bottom: 52 };
const message = { left: 300, right: 660, top: 64, bottom: 114 };
const pushed = [
  { x: 260, y: 60, w: 100 },
  { x: 330, y: 62, w: 120 },
  { x: 500, y: 60, w: 160 },
];
spreadTags(pushed, 3, none, [message, banner]);
check(
  apart(pushed) && pushed.every((t) => !overAny(t.x, t.y, t.w, [message, banner])),
  `a label pushed off a banner or another label does not land on a message: ${pushed.map((t) => t.y)}`,
);

check(
  buttonNote("Steal the car", "Talk to the local", true) === "hold to confirm · tap: Talk to the local",
  "a risky action offers its second option on a tap",
);
check(buttonNote("Steal the car", "", true) === "hold to confirm", "a risky action alone only asks to confirm");
check(
  buttonNote("Talk", "ask the way", false) === "hold: ask the way" && buttonNote("", "Open", false) === "hold the button",
  "other actions keep the option on a hold",
);

{
  const keys = new Set(["e"]);
  const villager = "<b>E</b>: Talk · <b>Hold E</b>: invite · give";
  const h = new PromptHider();
  check(h.update(villager, keys, villager) && h.update(villager, keys, ""), "a doubled line stays hidden while it fades");
  const news = "<b>E</b>: Let go · 3 places free";
  check(!h.update(news, keys, news) && !h.update(news, keys, ""), "a line that was showing keeps showing while it fades");
  check(!h.update("IN THE LAKE!", keys, ""), "a new line with an empty button is judged afresh");
}

if (failed) process.exit(1);
console.log("ALL OK");
