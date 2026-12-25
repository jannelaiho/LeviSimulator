import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: ["src/ui/leftPills.ts"], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const { besideContest, placePills } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) failed++;
};
const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const small = box(0, 0, 568, 320);
const middle = box(0, 0, 667, 375);
const map = box(16, 8, 114, 106);
const one = box(16, 116, 184, 148);
const two = box(16, 116, 184, 172);
const BUTTON = 44;
const CHIP_H = 34;
const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const button = (at) => box(at.x, at.y, at.x + BUTTON, at.y + BUTTON);
const chip = (at, root) => {
  const x = at.chip?.x ?? 54;
  const y = at.chip?.y ?? root.bottom - 164 - CHIP_H;
  return box(x, y, x + (at.beside && at.chip ? 26 : 153), y + CHIP_H);
};

const plain = placePills(small, map, null);
ok(
  plain.x === 16 && plain.y === 114 && !plain.beside && !meets(chip(plain, small), button(plain)),
  "without a warning the button stands under the map, clear of the chip",
);

for (const [name, root, warnings] of [
  ["one warning at 568 x 320", small, one],
  ["two warnings at 568 x 320", small, two],
  ["one warning at 667 x 375", middle, one],
  ["two warnings at 667 x 375", middle, two],
]) {
  const at = placePills(root, map, warnings);
  ok(!meets(button(at), warnings) && !meets(button(at), map), `${name}: the voice button covers neither the warnings nor the map`);
  ok(!meets(chip(at, root), warnings), `${name}: the microphone chip covers no warning`);
  ok(!meets(chip(at, root), button(at)), `${name}: the chip keeps off the button`);
}

const beside = placePills(small, map, two);
ok(beside.beside && beside.x === two.right + 8, "two warnings on the smallest phone: the button starts right of the wider one");
ok(placePills(small, map, box(16, 116, 90, 172)).x === map.right + 8, "warnings narrower than the map leave the button beside the map");
ok(placePills(middle, map, one).chip && !placePills(middle, map, null).chip, "a chip clear of the button and the warnings is not moved");
ok(!placePills(small, map, box(116, 8, 284, 56)).beside, "warnings beside the map do not move the button");

const money = box(400, 9, 460, 40);
const quiet = besideContest(355, 64, null);
ok(quiet.x > 355 && quiet.y === null, "the police stars stand right of the contest panel, at their usual height");
ok(besideContest(355, 64, money).y > money.bottom, "while the money plate shows there they stand below it");
ok(besideContest(280, 64, money).y === null, "a money plate further right does not move them");

if (failed) process.exit(1);
console.log("ALL OK");
