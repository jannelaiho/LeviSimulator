import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/ui/clearSpot.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Boxes, clearSpot } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
const W = 750,
  H = 342,
  w = 230,
  h = 24;
const maxX = W - w - 6,
  maxY = H - h - 6;
const boxes = new Boxes();
const thumb = [
  [658, 250, 734, 326],
  [566, 258, 626, 318],
  [595, 187, 655, 247],
  [666, 158, 726, 218],
  [350, 270, 558, 306],
  [634, 8, 678, 52],
  [16, 210, 132, 326],
];
for (const b of thumb) boxes.add(...b);
const place = (x, y, last = null) => {
  const s = { x, y };
  clearSpot(s, w, h, boxes, maxX, maxY, last);
  return s;
};
const same = (a, b) => a.x === b.x && a.y === b.y;

ok(same(place(260, 100), { x: 260, y: 100 }), "a marker clear of the buttons stays where it was");
let bad = 0;
for (let x = 6; x <= maxX; x += 7)
  for (let y = 48; y <= maxY; y += 5) {
    const s = place(x, y);
    if (boxes.hits(s.x, s.y, w, h) || s.x < 0 || s.x > maxX || s.y < 0 || s.y > maxY) bad++;
  }
ok(bad === 0, `every place on the screen ends clear of the buttons and on the screen (${bad} did not)`);

const right = place(maxX, 200);
ok(right.x > W / 2 - 40 && Math.hypot(right.x - maxX, right.y - 200) < 160, `a target to the right keeps the marker on the right (${right.x}, ${right.y})`);

const one = new Boxes();
one.add(0, 100, 700, 200);
const step = (y, last) => {
  const s = { x: 300, y };
  clearSpot(s, 50, 20, one, 700, 320, last);
  return s;
};
const up = step(139, null);
ok(up.y < 100, "above the middle of a button it goes up");
ok(same(step(141, up), up), "and stays up when the target drifts just past the middle");
ok(step(185, up).y > 200, "but goes down when that is clearly nearer");

const full = new Boxes();
full.add(-10, -10, 800, 400);
const stuck = { x: 100, y: 100 };
clearSpot(stuck, w, h, full, maxX, maxY, null);
ok(same(stuck, { x: 100, y: 100 }), "with no free place it stays put");

for (let i = 0; i < 100; i++) full.add(0, 0, 1, 1);
ok(full.n === 32, "more buttons than there is room for are left out");
if (failed) process.exit(1);
console.log("ALL OK");
