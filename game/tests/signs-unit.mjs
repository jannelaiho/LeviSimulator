import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { boardGeometry, paintLines } from "./src/world/signFace.ts";
export { fitFont, signRows } from "./src/world/looks.ts";
export { signPlace } from "./src/world/venueSigns.ts";
export { nameOnSign } from "./src/world/venueSign/spec.ts";
export { dirBoardPx } from "./src/world/signs.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const paint = (area, lines) => {
  const drawn = [];
  const g = {
    font: "",
    save() {},
    restore() {},
    px: () => Number(/([\d.]+)px/.exec(g.font)[1]),
    measureText: (t) => ({ width: t.length * g.px() * 0.55 }),
    fillText: (text, x, y) => drawn.push({ text, x, y, px: g.px(), w: g.measureText(text).width }),
  };
  M.paintLines(g, area, lines);
  return drawn;
};
const area = { x: 28, y: 22, w: 456, h: 180 };
const inside = (rows) =>
  rows.every((r) => r.w <= area.w + 0.5 && r.x === 256 && r.y - r.px / 2 >= area.y - 0.5 && r.y + r.px / 2 <= area.y + area.h + 0.5) &&
  rows.every((r, i) => !i || r.y - rows[i - 1].y >= (r.px + rows[i - 1].px) / 2);
const color = "#000";

const plain = paint(area, [
  { text: "SKI SCHOOL", px: 50, color, bold: true },
  { text: "ask here", px: 36, color },
]);
ok(inside(plain) && plain.length === 2 && plain[0].px === 50 && plain[1].px === 36, "words that fit keep their size");
const long = paint(area, [
  { text: "SNOW CANNON HAND WANTED", px: 50, color, bold: true },
  { text: "paid when it is clear · mind who is below", px: 36, color },
]);
ok(inside(long), "long words stay on the board and off each other");
ok(
  long.map((r) => r.text).join("|") === "SNOW CANNON|HAND WANTED|paid when it is clear|mind who is below",
  `a long line breaks at its dot, or where both halves are shortest (${long.map((r) => r.text).join("|")})`,
);
ok(Math.min(...long.map((r) => r.px)) >= 28, `and stays readable (${long.map((r) => r.px).join(", ")} px)`);
const word = paint(area, [{ text: "VUOKRATAANPITKÄSTI", px: 90, color }]);
ok(inside(word) && word.length === 1, "one word too long for the board shrinks");

const blade = [{ draw: () => {}, w: 0.85, h: 7 }];
const tall = M.signRows(blade, 512);
ok(tall.H <= 2048 && Math.abs(tall.rows[0].h / tall.W - 7 / 0.85) < 0.05, `a tall hotel sign gets a whole picture in its own shape (${tall.W} x ${tall.H})`);
const emblem = () => {};
const pub = M.signRows([...Array.from({ length: 26 }, () => ({ draw: emblem, w: 0.6, h: 0.6 })), { draw: () => {}, w: 0.9, h: 0.6 }], 512);
ok(pub.W === 512 && pub.H <= 2048 && pub.rows.at(-1).y + pub.rows.at(-1).h <= pub.H, "26 equal emblems share one picture, so the pub's own sign fits below");
ok(pub.rows.filter((r) => r.first).length === 2, "and each picture is drawn once");

ok(M.nameOnSign("Sokkelo Hotel Levi (your hotel)") === "Sokkelo Hotel Levi", "the sign leaves out the note to the player");
ok(M.nameOnSign("Bar Iihku") === "Bar Iihku", "other names stay");

const wallAt = (x) => (px) => px < x;
const door = { x: 0, z: 0, yaw: 0, out: 0 };
const clear = M.signPlace(door, 4, () => true);
ok(clear.x === 0 && clear.z === 0, "a board with room hangs over the middle of the door");
const beside = M.signPlace(door, 4, wallAt(1.2));
ok(beside.x + 2 < 1.2 && beside.x > -1.2 && beside.z === 0, `beside a corner it moves along the wall until it is whole (${beside.x})`);
const eaves = M.signPlace({ ...door, out: 0.9 }, 4, () => true);
ok(eaves.x === 0 && eaves.z === 0.9, "under a low roof it hangs in front of the roof edge");
const outwards = M.signPlace(door, 4, (_, z) => z > 0.6);
ok(outwards.x === 0 && outwards.z === 0.75, "where a wall bulges out it hangs further out");

const labels = ["Gondoli 250 m", "Keskusta · Centre 300 m", "Eturinteet · Front Slopes 450 m"].map(M.dirBoardPx);
ok(
  labels[0] === 256 && labels[1] > 256 && labels[2] > labels[1] && labels.every((w) => w % 32 === 0),
  `a road board grows with its words (${labels.join(", ")})`,
);

const geo = M.boardGeometry(1.1, 0.5, 0.12);
const uv = [...geo.attributes.uv.array];
ok(new Set(uv.slice(0, 32)).size === 1 && new Set(uv.slice(32)).size > 1, "a board shows its picture on the front and back only");

const fitted = (text, from, max, min) => {
  let tries = 0;
  const g = {
    font: "",
    // widths rounded up to whole pixels per letter, as hinted fonts are
    measureText: (t) => (tries++, { width: t.length * Math.ceil(Number(/(\d+)px/.exec(g.font)[1]) * 0.55) }),
  };
  M.fitFont(g, text, from, max, min);
  return { px: Number(/(\d+)px/.exec(g.font)[1]), tries };
};
const stepwise = (text, from, max, min) => {
  let px = from;
  while (text.length * Math.ceil(px * 0.55) > max && px > min) px--;
  return px;
};
const texts = ["A", "MYLLYN BAARI", "HOTEL OF THE NORTHERN LIGHTS"];
const cases = texts.flatMap((t) => [30, 60, 99, 199].flatMap((from) => [40, 118, 235, 471].map((max) => [t, from, max, 8])));
ok(
  cases.every((c) => fitted(...c).px === stepwise(...c)),
  "sign lettering gets the largest size that fits, as if every size had been tried",
);
ok(Math.max(...cases.map((c) => fitted(...c).tries)) <= 5, "sign lettering tries only a few sizes");

if (bad) process.exit(1);
console.log("ALL OK");
