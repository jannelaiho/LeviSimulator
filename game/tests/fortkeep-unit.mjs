// Node unit checks for player-built snow forts: the layout every client draws from a few numbers, and the room's
// memory of them (src/snowman/fortKeep.ts, reached by the room through SnowKeep.forts in src/snowman/keep.ts).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/snowman/keep.ts"; export * from "./src/snowman/fortKeep.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const ok = (c, m) => {
  if (!c) {
    fails++;
    console.error("FAIL:", m);
  } else console.log("ok:", m);
};

const H = 3_600_000;
const fort = (fid, n = 5, mask = 0, x = 0, z = 0, yaw = 0) => [7, fid, x, z, yaw, n, mask];
const cold = () => -12;

// layout
{
  const p = M.slotPose(10, 20, 0.7, 0, [0, 0, 0, 0]);
  ok(Math.abs(p[0] - 10) < 1e-9 && Math.abs(p[1] - 20) < 1e-9 && p[3] === 0, "the first block is the fort's middle, on the ground row");
  const seen = new Set();
  for (let i = 0; i < M.FORT_SLOTS; i++) seen.add(`${M.slotCol(i)}:${M.slotRow(i)}`);
  ok(seen.size === M.FORT_SLOTS, "every slot is its own column and row");
  const a = M.slotPose(0, 0, 0, 1, [0, 0, 0, 0]),
    b = M.slotPose(0, 0, 0, 2, [0, 0, 0, 0]);
  ok(Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1]) - 2 * M.FORT_BW) < 0.05, "neighbouring columns sit a block apart");
  ok(a[1] > -0.2 && b[1] > -0.2 && Math.sign(a[0]) !== Math.sign(b[0]), "the wall bows round its builder, to both sides");
  const bits = M.breakBits(0);
  ok(bits === ((1 << 0) | (1 << 5) | (1 << 10)), "breaking a bottom block brings down the ones stacked on it");
  ok(M.breakBits(10) === 1 << 10, "a top block falls alone");
  ok(M.standingCount(5, 0b101) === 3, "standing counts placed blocks not knocked off");
}

// the room keeps them
{
  const k = new M.SnowKeep(cold);
  ok(k.message(1, "tok1", fort(5), 0, 0, 0).relay && k.forts.list.length === 1, "a fort built beside its builder is kept");
  ok(k.dirty, "and the room saves it");
  k.save();
  ok(!k.dirty, "saving clears the change");
  ok(!k.message(1, "tok1", fort(6, 3, 0, 9000, 0), 0, 0, 0).relay && k.forts.list.length === 1, "one built far from its builder is refused");
  ok(!k.message(1, "tok1", fort(5, 6, 0, 500, 0), 0, 0, 1).relay, "an owner cannot move a fort");
  ok(k.message(1, "tok1", fort(5, 8), 0, 0, 1).relay && k.forts.list[0].n === 8, "it grows as blocks go on");
  ok(!k.message(1, "tok1", [7, 5, 0, 0, 0, 16, 0], 0, 0, 1).relay, "more blocks than a fort has are refused");
  ok(k.message(2, "tok2", [8, 1, 5, 1], 100, 0, 2).relay && k.forts.list[0].mask === 1, "a knock beside it lands");
  ok(!k.message(2, "tok2", [8, 1, 5, 2], 9000, 0, 2).relay && k.forts.list[0].mask === 1, "a knock from far off is refused");
  ok(k.message(1, "tok1", fort(5, 8, 0), 0, 0, 3).relay && k.forts.list[0].mask === 1, "the builder's re-announce cannot mend knocked blocks");
  ok(!k.message(2, "tok2", [10, 1, 5, 9], 0, 0, 3).relay, "a player cannot speak for the room");
  ok(k.list.length === 0, "forts do not count as snowmen");

  const r = k.leave(1, 10);
  const kid = k.forts.list[0]?.fid;
  ok(k.forts.list.length === 1 && k.forts.list[0].owner === -1, "a fort with enough standing becomes the room's when its builder leaves");
  ok(
    r.some(([by, d]) => by === -1 && d[0] === 10 && d[1] === 1 && d[2] === 5 && d[3] === kid),
    "the room renames it for everyone",
  );
  const j = k.joinMessages();
  ok(
    j.some(([by, d]) => by === -1 && d[0] === 7 && d[1] === kid && d[5] === 8 && d[6] === 1),
    "a joiner hears it, knocks and all",
  );
  ok(k.message(3, "tok3", [8, -1, kid, 0b111111111111111], 0, 0, 11).relay && !k.forts.list.length, "knocked flat, the room forgets it");

  k.message(4, "tok4", fort(1, 2), 0, 0, 20);
  const g = k.leave(4, 21);
  ok(!k.forts.list.length && g.some(([, d]) => d[0] === 10 && d[3] === 0), "a stub of a fort goes with its builder");

  k.message(5, "tok5", fort(1, 6), 0, 0, 30);
  k.leave(5, 31);
  const rid = k.forts.list[0].fid;
  k.message(7, "tok7", [8, -1, rid, 0b100000], 0, 0, 31);
  const back = k.message(6, "tok5", fort(1, 6), 9000, 0, 32);
  ok(back.relay && k.forts.list.length === 1 && k.forts.list[0].owner === 6, "a builder back on a new socket takes theirs back, from wherever they are");
  ok(
    back.out.some(([by, d]) => by === -1 && d[0] === 9),
    "and the room's copy goes",
  );
  ok(
    k.forts.list[0].mask === 0b100000 && back.out.some(([by, d]) => by === -1 && d[0] === 8 && d[1] === 6 && d[3] === 0b100000),
    "blocks knocked off meanwhile stay off, and everyone hears which",
  );
  k.leave(6, 33);
  const moved = k.message(8, "tok5", fort(1, 6, 0, 5000, 0), 20000, 0, 34);
  ok(!moved.relay && k.forts.list[0].owner === -1, "a claim with the token but somewhere else is not a takeback");
}

// caps
{
  const k = new M.SnowKeep(cold);
  for (let i = 1; i <= M.FORT_OWNER_CAP + 1; i++) k.message(1, "tok", fort(i), 0, 0, i);
  ok(k.forts.list.length === M.FORT_OWNER_CAP && !k.forts.list.some((e) => e.fid === 1), "a builder keeps only their newest forts");
  const k2 = new M.SnowKeep(cold);
  for (let i = 1; i <= M.FORT_ROOM_CAP; i++) {
    k2.message(100 + i, `t${i}`, fort(1), 0, 0, i);
    k2.leave(100 + i, i);
  }
  const first = k2.forts.list[0].fid;
  k2.message(500, "t500", fort(1), 0, 0, 99);
  ok(k2.forts.list.length === M.FORT_ROOM_CAP && !k2.forts.list.some((e) => e.fid === first && e.owner === -1), "a full room pushes out its oldest");
  ok(k2.list.length === 0, "and leaves the snowmen alone");
}

// melt, storage
{
  const k = new M.SnowKeep(cold);
  k.message(1, undefined, fort(1), 0, 0, 0);
  k.leave(1, 0);
  let h = 1;
  for (; h <= 60 && k.forts.list.length; h++) k.sweep(new Set(), h * H);
  ok(h >= 47 && h <= 50, `a fort lasts about two days in the cold (${h} h)`);
  const a = new M.SnowKeep(cold);
  a.message(1, undefined, fort(1, 7, 3), 0, 0, 0);
  const saved = JSON.parse(JSON.stringify(a.save()));
  const b = new M.SnowKeep(cold);
  b.load(saved);
  ok(b.forts.list.length === 1 && b.forts.list[0].n === 7 && b.forts.list[0].mask === 3, "forts are saved and loaded with the snowmen");
  const c = new M.SnowKeep(cold);
  c.load({ next: 3, list: [] });
  ok(c.forts.list.length === 0, "a save from before forts loads");
}

if (fails) {
  console.error(`${fails} fortkeep check(s) failed`);
  process.exit(1);
}
console.log("fortkeep-unit: all passed");
