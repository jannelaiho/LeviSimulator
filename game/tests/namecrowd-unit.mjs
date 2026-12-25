import { nameHeight, nameRank, newNameBox, placeName, thinNames } from "../src/net/nameCrowd.ts";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};
const box = (x, dist, extra = {}) => ({ ...newNameBox(), x, halfW: 0.1, halfH: 0.02, rank: dist, ...extra });

const near = box(0, 5);
const behind = box(0.05, 9);
const beside = box(0.4, 9);
const above = box(0, 9, { y: 0.2 });
thinNames([behind, above, near, beside]);
ok(near.shown && !behind.shown, "of two names on top of each other the nearer is shown");
ok(beside.shown && above.shown, "names with room of their own are all shown");

const chain = [box(0, 1), box(0.15, 2), box(0.3, 3)];
thinNames(chain);
ok(chain[0].shown && !chain[1].shown && chain[2].shown, "a hidden name hides nobody");
chain[0].x = -1;
thinNames(chain);
ok(chain[1].shown && !chain[2].shown, "a name comes back when there is room for it");

ok(nameRank(10, true, false) < nameRank(9.5, false, false), "a shown name stays when another is only just nearer, so names do not flicker");
ok(nameRank(10, true, false) > nameRank(5, false, false), "a clearly nearer one takes over");
ok(nameRank(200, false, true) < nameRank(1, true, false), "the name of someone talking comes first");

const talkers = [box(0, 1, { keep: true }), box(0, 2, { keep: true }), box(0, 3)];
thinNames(talkers);
ok(talkers[0].shown && talkers[1].shown && !talkers[2].shown, "two people talking both keep their names, so both are seen to talk");
const spare = [box(0, 5), box(0, 9), box(0, 1)];
thinNames(spare, 2);
ok(spare[0].shown && !spare[1].shown, "boxes past the count, left from a fuller room, hide nobody");

const crowd = Array.from({ length: 39 }, (_, i) => box(((i * 7) % 39) / 39, 39 - i));
thinNames(crowd);
const shown = crowd.filter((b) => b.shown);
const clash = shown.some((a) => shown.some((b) => a !== b && Math.abs(a.x - b.x) < 0.17));
ok(shown.length > 2 && !clash, "in a full room the names that are shown stand clear of each other");
ok(
  crowd.every((b, i) => i === 0 || crowd[i - 1].rank <= b.rank),
  "the names end up in order of rank",
);

const onScreen = (d) => nameHeight(d, 0.4, 0.055, 14) / d;
ok(
  [0.3, 1, 2, 4].every((d) => onScreen(d) <= onScreen(4.4) + 0.001),
  "a name right by the camera is no larger on the screen than one a few metres away",
);
ok(
  nameHeight(6, 0.4, 0.055, 14) === 0.4 && Math.abs(nameHeight(100, 0.4, 0.055, 14) - 5.5) < 1e-9 && nameHeight(900, 0.4, 0.055, 14) === 14,
  "farther off, names keep their size",
);

const eye = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
const lens = { elements: [1, 0, 0, 0, 0, 2] };
const plate = newNameBox();
ok(placeName(plate, { x: 2, y: 0, z: -4 }, 1.6, 0.4, 0.5, 44 / 64, eye, lens), "a plate in front of the camera is placed");
ok(
  plate.x === 0.5 && Math.abs(plate.halfW - 0.1) < 1e-9 && Math.abs(plate.y - plate.halfH - (0.4 * 10) / 64 / 2) < 1e-9,
  "the box covers the plate, not the whole sprite",
);
ok(!placeName(plate, { x: 0, y: 0, z: 1 }, 1.6, 0.4, 0.5, 44 / 64, eye, lens), "a plate behind the camera is not placed");

console.log(bad ? "SOME FAILED" : "ALL OK");

process.exit(bad ? 1 : 0);
