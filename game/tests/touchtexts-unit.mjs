import { readdirSync, readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/touchTexts.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { touchText, onTouch, namesKey, PHRASES } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
const plain = (t) => t.replace(/<[^>]*>/g, "");
const known = [
  ["Hold E again: the middle.", "Hold the action button again: the middle."],
  ["Your taxi is here. E to get in.", "Your taxi is here. Tap the action button to get in."],
  ["Right in front of you: E to go in.", "Right in front of you: tap the action button to go in."],
  ["€20 on Pertti (2:1). Press E again to switch.", "€20 on Pertti (2:1). Tap the action button again to switch."],
  ["Friends join by pressing E at the hut.", "Friends join by tapping the action button at the hut."],
  ["It's −22 °C outside. E again to go anyway.", "It's −22 °C outside. Tap the action button again to go anyway."],
  ["Report to Jouni (E)", "Report to Jouni"],
  ["You slot them into the rack. (E at the rack: take them)", "You slot them into the rack. (action button at the rack: take them)"],
  ["Q: sip · hold Q: throw.", "Hands button: sip · Hold the Hands button: throw."],
  ["Skis put away. Tap C on snow to put them straight on.", "Skis put away. Tap the Skis button on snow to put them straight on."],
  ["C still puts them on", "Skis button still puts them on"],
  ["Press C to put skis on.", "Tap the Skis button to put skis on."],
  ["Hands on shoulders. Space on the kick.", "Hands on shoulders. JUMP button on the kick."],
  ["Still locked. Hold Space to fast-forward.", "Still locked. Hold the JUMP button to fast-forward."],
  ["W push · A/D carve · S brake · Space jump", "Stick forward: push · Stick left / right: carve · Stick back: brake · JUMP button: jump"],
  ["Rock it free: W, S, W, S… or reverse out.", "Rock it free: Gas, Brake, Gas, Brake… or reverse out."],
  ["POLIISI! Pull over: stop the vehicle (S).", "POLIISI! Pull over: stop the vehicle (Brake)."],
  ["2 other skiers are here. Press Enter to chat.", "2 other skiers are here. Chat is in the menu."],
  ["Wear it from Profile on your phone (P).", "Wear it from Profile on your phone."],
  ["Hold T to talk.", "Hold TALK to talk."],
  ["Hold I to draw it.", "In the menu, open Gear and emotes to draw it."],
  ["Sit down on a slope (Shift+C) and slide next to a rival", "Sit down on a slope (Butt-slide, under Gear and emotes in the menu) and slide next to a rival"],
  ["Pekka punched you! Hit back with F.", "Pekka punched you! Hit back with the Hands button."],
  ["Walk up to the sign and press <b>E</b> to sing.", "Walk up to the sign and tap the action button to sing."],
  ["<b>Space</b> / <b>F</b> / <b>Click</b> on the pulse · <b>Esc</b> give up", "PULL on the pulse"],
  ["<b>Esc</b> get up", ""],
  ["<b>1</b>–<b>5</b> choose · <b>Esc</b> never mind", "Tap one to choose"],
  ["<b>1</b> choose · <b>Esc</b> never mind", "Tap one to choose"],
  ["Mouse / WASD aim · <b>Click</b> / <b>F</b> / <b>Space</b> throw · <b>Esc</b> quit", "Drag to aim · THROW"],
  ["Mouse / <b>A D</b> aim · <b>W S</b> power · <b>Space</b> / click throw · <b>Esc</b> quit", "Drag to aim · Power + and − · THROW"],
];
for (const [from, to] of known) {
  const got = touchText(from);
  ok(got === to, `"${plain(from)}" -> "${got}"`);
  ok(!namesKey(got) && touchText(got) === got, "  names no key and stays as it is the second time");
  ok(onTouch(from) === from, "  and is unchanged without a touch screen");
}
const written = ["src", "../places"]
  .flatMap((dir) => readdirSync(dir, { recursive: true }).map((f) => `${dir}/${f}`))
  .filter((f) => /\.(ts|json)$/.test(f) && !/ui\/(touchTexts|touchWords|promptHtml)\.ts$/.test(f))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");
const keyTagsOff = written.replace(/<(b|kbd)>((?:Hold |Press )?(?:[A-Z]|Space|Shift|Esc|Enter|Tab|WASD))<\/\1>/g, "$2");
const builtAtRunTime = [
  ['</b>` : ""} choose', "<b>1</b> choose"],
  ['? "Enter" : "T"} to chat', "Press Enter to chat"],
]
  .filter(([template]) => written.includes(template))
  .map(([, shown]) => shown);
for (const [re] of PHRASES)
  ok(
    [written, keyTagsOff, ...builtAtRunTime].some((t) => t.search(re) >= 0),
    `a text of the game still says ${re.source} (reworded? then reword its line in PHRASES too)`,
  );
ok(touchText("Space on the kick.", "Kick") === "KICK button on the kick.", "the jump button goes by what it says now");
for (const t of [
  "APRÈS! −5°C",
  '"Click." said the camera',
  "You're on team B-side, Ski S-curves",
  "I can't feel my face.",
  "I'M THE DRUMMER",
  "Bus to Kelorakka E",
  "Run E.1",
  "Mr Q waves",
])
  ok(touchText(t) === t, `"${t}" is left alone`);
if (failed) process.exit(1);
console.log("ALL OK");
