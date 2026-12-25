import { EventEmitter } from "node:events";
import { flickering, insideEachOther, piecesPlaced, rowsInsideThemselves, throughHouses } from "./helpers/placedOverlaps.mjs";
import { startedOrCrashed } from "./helpers/startedOrCrashed.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FACES = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
const box = (w, h, d, colour = [60, 40, 20]) => ({
  pos: Array.from({ length: 8 }, (_, c) => [(c & 4 ? w : -w) / 2, c & 2 ? h : 0, (c & 1 ? d : -d) / 2]).flat(),
  idx: FACES,
  col: colour,
});
let order = 0;
const at = (shape, x, y, z, by) => ({ shape, at: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], by: [by, `${by}2`], order: (order += 1000) });
const inside = (models, placed) => insideEachOther(piecesPlaced({ models, placed, own: [] }));

const post = box(0.14, 3, 0.14),
  crate = box(1, 1, 1),
  snow = box(1, 1, 1, [218, 229, 244]);
{
  const through = inside([post, crate], [at(0, 100, 0, 100, "a.post"), at(1, 100.2, 0, 100, "b.crate")]);
  ok(through.length === 1 && through[0].depth > 0.09, "a post through a crate is found");
  ok(inside([post, crate], [at(0, 100, 0, 100, "a.post"), at(1, 100.56, 0, 100, "b.crate")]).length === 0, "a post beside a crate is not");
  ok(inside([box(0.3, 0.3, 0.3), crate], [at(0, 100, 0.3, 100, "a.lost"), at(1, 100, 0, 100, "b.crate")]).length === 1, "a thing shut up in a crate is found");
  ok(inside([post, snow], [at(0, 100, 0, 100, "a.post"), at(1, 100, 0, 100, "b.heap")]).length === 0, "a post in a heap of snow is as it should be");
  const inHeap = (heap, extra) => inside([post, heap], [at(0, 100, 0, 100, "a.post"), { ...at(1, 100, 0, 100, "b.heap"), ...extra }]).length;
  ok(inHeap(box(1, 1, 1, [255, 255, 255])) === 1, "a post in a white crate is found: white is not always snow");
  const brown = [120, 80, 40];
  ok(inHeap(box(1, 1, 1, [255, 255, 255]), { colours: [brown, null] }) === 1, "so is one in a white model tinted brown");
  ok(inHeap(box(1, 1, 1, [255, 255, 255]), { colours: [[218, 229, 244], null] }) === 0, "one tinted as snow is a heap of snow");
  ok(inHeap(box(1, 1, 1, [255, 0, 255]), { colours: [null, [218, 229, 244]] }) === 0, "as is one painted as snow");
  ok(inHeap(box(1, 1, 1, [170, 182, 195]), { by: ["nature.placeRime"] }) === 0, "rime is snow in any shade");
  const near = [at(0, 100, 0, 100, "a.post"), { ...at(1, 100, 0, 100, "a.post"), order: order - 999 }];
  ok(inside([post, crate], near).length === 0, "parts of one thing may touch");
}
{
  const joined = (...parts) => ({
    pos: parts.flatMap(([m, x, y, z]) => m.pos.map((v, i) => v + [x, y, z][i % 3])),
    idx: parts.flatMap(([m], n) => m.idx.map((i) => i + n * 8)),
    col: [60, 40, 20],
  });
  const rack = (ski) =>
    joined([box(0.08, 1.4, 0.08), -1.55, 0, 0], [box(0.08, 1.4, 0.08), 1.55, 0, 0], [box(3.2, 0.07, 0.09), 0, 1.3, 0], [box(0.07, 1.7, 0.025), ski, 0, 0.2]);
  const models = [rack(-1), rack(0.4), post];
  const row = (gap, shape = 1) => {
    const placed = [at(0, 100, 0, 100, "a.racks"), { ...at(shape, 100 + gap, 0, 100, "a.racks"), order: order - 999 }];
    return rowsInsideThemselves(piecesPlaced({ models, placed, own: [] }));
  };
  const close = row(1.8);
  ok(close.length === 1 && close[0].kind.startsWith("row of a.racks") && close[0].depth > 0.2, "two ski racks of one row that stand 1.8 m apart are found");
  ok(row(1.8, 0).length === 1, "so are two with the same skis");
  ok(row(3.3).length === 0, "3.3 m apart, end to end, they are not");
  ok(row(1.55, 2).length === 0, "a rack and its own post are parts of one thing");
  ok(row(0, 0).length === 1, "the same rack put twice on one spot is found");
  ok(row(0).length === 0, "two meshes about one point, such as a car's paint and its glass, are not");
}
{
  const outline = [
    [98, 98],
    [102, 98],
    [102, 102],
    [98, 102],
  ];
  const shell = (name, shape, y) => ({ ...at(shape, 100, y, 100, `"${name}"`), order: undefined, own: 1 });
  const own = [shell("buildings", 0, 0), shell("roofs", 1, 3)];
  const models = [box(4, 3, 4), box(5, 0.2, 5), box(0.3, 9, 0.3), box(0.4, 0.4, 0.4)];
  const houses = (placed) => throughHouses(piecesPlaced({ models, placed, own }), { own, models }, [{ points: outline }]);
  const mast = houses([at(2, 101, 0, 101, "a.mast")]);
  ok(mast.length === 1 && mast[0].kind.includes("roof"), `a mast through a roof is found (${mast.map((m) => m.kind)})`);
  ok(houses([at(3, 100, 1, 100, "a.lamp")])[0]?.kind.includes("shut in"), "a lamp inside a house is found");
  ok(houses([at(2, 105, 0, 100, "a.mast"), at(3, 102.21, 1, 100, "a.lamp")]).length === 0, "a mast beside the house and a lamp on its wall are not");
}
{
  const board = box(2, 1, 0.1),
    picture = box(1.8, 0.8, 0.1, [250, 250, 250]);
  const seen = (z) => flickering({ models: [board, picture], placed: [at(0, 100, 1, 100, "a.board"), at(1, 100, 1.1, 100 + z, "a.picture")], own: [] }).length;
  ok(seen(0.002) > 0 && seen(0) > 0, "a picture 2 mm before its board flickers");
  ok(seen(0.012) === 0, "at 12 mm it does not");

  const wall = box(50, 9, 0.1);
  const bar = { pos: [20, 1, 0.09, 20.07, 1, 0.09014, 20.07, 3, 0.09014, 20, 3, 0.09], idx: [0, 1, 2, 0, 2, 3], col: [250, 250, 250] };
  const barSeen = (z) => flickering({ models: [wall, bar], placed: [at(0, 100, 0, 100, "a.wall"), at(1, 100, 0, 100 + z, "a.bar")], own: [] }).length;
  ok(barSeen(0) === 0, "a narrow bar 4 cm before the far end of a long wall does not, though its rounded corners tilt it");
  ok(barSeen(-0.04) === 1, "the same bar in the wall's plane does");
}

{
  const pageWith = (waitForSelector) => Object.assign(new EventEmitter(), { waitForSelector });
  const crashing = pageWith(() => new Promise(() => {}));
  const stopped = startedOrCrashed(crashing, ".title.show", 0).then(
    () => "started",
    (e) => e.message,
  );
  crashing.emit("pageerror", new Error("roofs is not defined"));
  ok((await stopped).includes("roofs is not defined"), "a crash at the start ends the wait with the error's text");
  ok(
    (await startedOrCrashed(
      pageWith(async () => "title"),
      ".title.show",
      0,
    )) === "title",
    "a game that starts ends it too",
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
