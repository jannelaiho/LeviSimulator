import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/clearSpot.ts"; export { PlateBoxes } from "./src/ui/plateBoxes.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Boxes, clearSpot, PlateBoxes } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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
ok(full.n === 48, "more buttons than there is room for are left out");

for (const [vw, vh] of [
  [1280, 720],
  [1440, 900],
  [2560, 1080],
]) {
  const plates = new Boxes();
  plates.add(16, 16, 306, 127);
  plates.add(vw - 99, 16, vw - 16, 46);
  plates.add(vw - 192, vh - 252, vw - 18, vh - 78);
  plates.add(vw - 356, vh - 150, vw - 206, vh - 76);
  plates.add(vw - 111, vh - 37, vw - 16, vh - 16);
  plates.add(16, vh - 198, 50, vh - 164);
  plates.add(vw / 2 - 140, vh - 121, vw / 2 + 140, vh - 85);
  plates.add(vw / 2 - 90, vh - 79, vw / 2 + 90, vh - 18);
  const lw = 268,
    lh = 23;
  const edge = (x, y) => {
    const s = { x: Math.max(6, Math.min(vw - lw - 6, x - lw / 2)), y: y - 12 };
    const from = { ...s };
    clearSpot(s, lw, lh, plates, vw - lw - 6, vh - lh - 6, null);
    return { clear: !plates.hits(s.x, s.y, lw, lh), far: Math.hypot(s.x - from.x, s.y - from.y) };
  };
  const edges = { left: [], right: [], top: [], bottom: [] };
  for (let y = 60; y <= vh - 60; y += 4) {
    edges.left.push(edge(60, y));
    edges.right.push(edge(vw - 60, y));
  }
  for (let x = 60; x <= vw - 60; x += 4) {
    edges.top.push(edge(x, 60));
    edges.bottom.push(edge(x, vh - 60));
  }
  for (const [name, spots] of Object.entries(edges)) {
    const far = Math.max(...spots.map((s) => s.far));
    ok(spots.every((s) => s.clear) && far < 260, `${vw}x${vh}: a label on the ${name} edge stops beside the plates (moved ${far.toFixed(0)} at most)`);
  }
}

{
  const el = (left, top, right, bottom, css = {}) => ({
    getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
    css: { visibility: "visible", opacity: "1", ...css },
  });
  const map = el(1088, 468, 1262, 642);
  const page = {
    ".minimap": map,
    ".gun-ammo": el(1140, 424, 1264, 454),
    ".clock-plate": el(560, 56, 720, 96, { opacity: "0.6" }),
    ".toast": el(434, 535, 846, 565, { visibility: "hidden" }),
    ".context-guide": el(1100, 190, 1264, 280, { opacity: "0" }),
    ".hud-lock": el(0, 0, 0, 0),
  };
  let asked = 0;
  globalThis.document = {
    querySelectorAll: (sel) => {
      asked++;
      const listed = sel.split(", ");
      return Object.entries(page)
        .filter(([k]) => listed.includes(k) || [".toast", ".hud-lock"].includes(k))
        .map(([, e]) => e);
    },
  };
  globalThis.getComputedStyle = (e) => e.css;
  const seen = new PlateBoxes();
  const root = { getBoundingClientRect: () => ({ left: 10, top: 5 }) };
  seen.update(root);
  ok(seen.boxes.n === 3, `plates in sight count, hidden, faded and empty ones do not (${seen.boxes.n} of 3)`);
  ok(seen.boxes.hits(1088 - 10, 468 - 5, 2, 2), "measured from the corner of the layer the label is drawn in");
  const label = { x: 996, y: 470 };
  clearSpot(label, 268, 23, seen.boxes, 1006, 691, null);
  ok(!seen.boxes.hits(label.x, label.y, 268, 23), "a label pushed off the small map does not land on the ammunition above it");
  seen.update(root);
  ok(asked === 1, "the page is not measured again at once");
  const other = new PlateBoxes();
  other.update({ getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  ok(asked === 1 && other.boxes.n === 3, "a second layer uses the same reading of the page");
  ok(other.boxes.at[0] === 1088 && seen.boxes.at[0] === 1078, "each layer counts from its own corner");
}
if (failed) process.exit(1);
console.log("ALL OK");
