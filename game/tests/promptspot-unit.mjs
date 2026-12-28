import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { promptSpot, toastSpot, widthBeside } from "./src/ui/promptSpot.ts"; export { tagText } from "./src/ui/tagText.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { promptSpot, toastSpot, widthBeside, tagText } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

const room = (w, slot, more = {}) => ({ most: Math.min(880, w - 460), height: 720, centre: w / 2, bottom: 84, chat: 0, slot, ...more });
const right = (r, s) => r.centre + s.width / 2;

{
  const r = room(1280, { left: 840, top: 570 });
  const s = promptSpot(r);
  ok(right(r, s) <= 840 && s.bottom === 84, "beside a wide item box the line ends before it");
}
{
  const r = room(1280, { left: 924, top: 570 });
  ok(promptSpot(r).width > promptSpot(room(1280, { left: 840, top: 570 })).width, "a narrower item box leaves more room");
}
{
  const r = room(1024, { left: 584, top: 570 });
  const s = promptSpot(r);
  ok(720 - s.bottom < 570, "in a small window the line goes above the item box");
  ok(s.width >= 320, "and stays wide enough to read");
}
{
  const s = promptSpot(room(1280, { left: 840, top: 570 }, { bottom: 200 }));
  ok(s.width === 820 && s.bottom === 200, "a line already above the box, over subtitles, keeps its width");
}
ok(promptSpot(room(1920, null)).width === 880, "without an item box the line has its full width");
{
  const r = room(1280, null, { chat: 400 });
  ok(r.centre - promptSpot(r).width / 2 > 400, "the line stops short of the chat");
}

ok(tagText("🎅 Sit on Joulupukki's lap (you are an adult)") === "Sit on Joulupukki's lap", "a bubble leaves out the aside and shows every word");
ok(tagText("Get in the taxi (€25)") === "Get in the taxi (€25)", "a price that fits stays");
ok(tagText("Talk to the kid") === "Talk to the kid", "a short bubble is unchanged");
ok(tagText("Buy your own snowmobile (€6900)") === "Buy your own snowmobile (€6900)", "a price stays on a longer bubble");
ok(tagText("Borrow a toboggan from the rental hut by the hill") === "Borrow a toboggan from the rental hut…", "a long bubble ends after a whole word");

ok(tagText("Saw the fallen tree (45%): at the end of each stroke") === "Saw the fallen tree", "a tip after a colon stays off a long bubble");
ok(tagText("Ring the bell: a round for the whole bar (€40)") === "Ring the bell (€40)", "and the price at the end stays");
ok(tagText("🎯 Darts: beat the regular") === "Darts: beat the regular", "a short one keeps what follows the colon");
ok(
  tagText("Buy a round of drinks for the whole bar tonight (€40)") === "Buy a round of drinks for the… (€40)",
  "a price at the end stays when the words are cut",
);

ok(widthBeside(520, 640, 1050) === 520, "a message keeps its width in a wide window");
ok(426 + widthBeside(520, 426, 640) / 2 <= 640 - 12, "a message ends before the small map in a narrow window");
ok(widthBeside(520, 300, 350) === 320, "a message never gets narrower than 320 px");

const spot = (panel, screen) => JSON.stringify(toastSpot(panel, screen));
ok(spot(null, 844) === '{"width":"","top":""}', "no game panel: a phone message keeps its place");
ok(spot({ right: 612, bottom: 186 }, 844) === '{"width":"212px","top":""}', "a phone message stands beside the darts panel");
ok(spot({ right: 443, bottom: 186 }, 568) === '{"width":"","top":"192px"}', "with no room beside it, a phone message goes below the panel");

process.exit(failed ? 1 : 0);
