// Node unit checks for the sled bump message (src/sledhill/proto.ts): the server check, the receiver check, and what
// an old server / old client does with it.
//   node tests/sledbump-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/sledhill/proto.ts"; export { sledToWire } from "./src/sledhill/wire.ts"; export { F, MODES, validQuest, QUEST_OPS } from "./src/net/protocol.ts"; export { QUEST_BY_ID } from "./src/quests/defs.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const {
  SLED_QID,
  SLED_R,
  BUMP_MAX,
  BUMP_RANGE_CM,
  BUMP_GAP_MS,
  BUMP_LAG_M,
  BUMP_LEAD_MAX_M,
  BUMP_DELAY_MAX_S,
  validSledBump,
  bumpPush,
  onSled,
  sledToWire,
  F,
  MODES,
  validQuest,
  QUEST_BY_ID,
} = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const SKI = MODES.indexOf("ski"),
  WALK = MODES.indexOf("walk");
const tob = sledToWire({ kind: 0 }),
  tube = sledToWire({ kind: 1 });
// WireState: [x, y, z, yaw, mode, speed, intox, flags, steer, veh, vcol, interior] (cm)
const st = (x, z, o = {}) => [x, 0, z, 0, o.mode ?? SKI, o.speed ?? 500, 0, o.flags ?? F.seated, 0, 0, o.vcol ?? tob, o.interior ?? ""];
const A = st(0, 0),
  B = st(150, 0);
const D = (to = 2, dx = 300, dz = -100) => [to, dx, dz];
const v = (op, d, s, t, since = 10_000) => validSledBump(op, d, 1, s, t, since);

// --- server
ok(v("mark", D(), A, B), "two sleds side by side: a bump is relayed");
ok(!v("prog", D(), A, B) && !v("join", D(), A, B), "only op mark");
ok(!v("mark", [2, 300], A, B) && !v("mark", [2, 300, 0, 0], A, B), "exactly [to, dvx, dvz]");
ok(!v("mark", D(1), A, B), "not at yourself");
ok(!v("mark", D(0), A, B) && !v("mark", ["2", 300, 0], A, B), "the target is a player id");
ok(!v("mark", D(2, 1.5, 0), A, B), "whole cm/s only");
ok(v("mark", D(2, BUMP_MAX * 100, 0), A, B) && !v("mark", D(2, BUMP_MAX * 100 + 1, 0), A, B), `a push up to ${BUMP_MAX} m/s on an axis`);
ok(!v("mark", D(2, 1000, 1000), A, B), "and up to that in all");
ok(!v("mark", D(), null, B) && !v("mark", D(), A, null), "both players' states are known");
ok(
  !v("mark", D(), A, st(BUMP_RANGE_CM + 1, 0, { speed: 0 })),
  `a target standing still within ${BUMP_RANGE_CM / 100} m of the sender (a stranger across the hill is refused)`,
);
ok(v("mark", D(), A, st(BUMP_RANGE_CM, 0, { speed: 0 })), "at the edge of that range: relayed");
// The sender hit a late copy of the target, on the stretch of track behind it. The targets below head -z (yaw 0), so
// that stretch runs back towards the sender at the origin: up to its speed x BUMP_DELAY_MAX_S, at most BUMP_LEAD_MAX_M.
const ahead = (cm, speed) => st(0, -cm, { speed });
ok(
  v("mark", D(2, 0, -300), A, ahead(BUMP_RANGE_CM + 800 * BUMP_DELAY_MAX_S - 1, 800)) &&
    !v("mark", D(2, 0, -300), A, ahead(BUMP_RANGE_CM + 800 * BUMP_DELAY_MAX_S + 1, 800)),
  "a fast target: the range grows by its speed x the longest render delay, back along its track",
);
ok(
  v("mark", D(2, 0, -300), A, ahead(BUMP_RANGE_CM + BUMP_LEAD_MAX_M * 100 - 1, 3000)) &&
    !v("mark", D(2, 0, -300), A, ahead(BUMP_RANGE_CM + BUMP_LEAD_MAX_M * 100 + 1, 3000)),
  `that extra range stops at ${BUMP_LEAD_MAX_M} m`,
);
// only behind it: a client sitting still beside or ahead of a target at 12 m/s gets no extra range
ok(!v("mark", D(2, -300, 0), st(600, 0, { speed: 0 }), st(0, 0, { speed: 1200 })), "server: a still sender 6 m beside a fast target: refused");
ok(!v("mark", D(2, 0, 300), st(0, -1000, { speed: 0 }), st(0, 0, { speed: 1200 })), "server: a still sender 10 m ahead of a fast target: refused");
// racing alongside at 12 m/s, the sender seeing the target 700 ms late: the target is 8.4 m further down the hill
ok(v("mark", [2, 300, 0], st(0, 0), st(100, -840, { speed: 1200 })), "server: racing alongside a fast target drawn late: relayed");
ok(!v("mark", D(), st(0, 0, { mode: WALK, flags: 0 }), B), "the sender on foot: refused");
ok(!v("mark", D(), A, st(150, 0, { flags: 0, vcol: 0 })), "the target skiing (no sled): refused");
ok(!v("mark", D(), A, st(150, 0, { vcol: sledToWire({ kind: 0, passenger: true, driver: 5 }) })), "the target sitting behind someone: refused");
ok(!v("mark", D(), st(0, 0, { mode: WALK, vcol: sledToWire({ kind: 0, carry: true }) }), B), "the sender carrying a sled: refused");
ok(!v("mark", D(), A, st(150, 0, { interior: "bar" })), "the target indoors: refused");
ok(v("mark", D(), A, st(150, 0, { vcol: tube })), "a tube counts as a sled");
ok(!v("mark", D(), A, B, BUMP_GAP_MS - 1) && v("mark", D(), A, B, BUMP_GAP_MS), `at most one bump per ${BUMP_GAP_MS} ms from a sender`);

// --- receiver (the sender heads towards us, -x, unless said otherwise: yaw pi/2)
const cur = (x, z, o = {}) => ({
  mode: o.mode ?? "ski",
  flags: o.flags ?? F.seated,
  vcol: o.vcol ?? tob,
  interior: o.interior ?? "",
  x,
  z,
  yaw: o.yaw ?? Math.PI / 2,
  speed: o.speed ?? 0,
});
const lim = SLED_R[0] + SLED_R[0] + BUMP_LAG_M;
const p = bumpPush(cur(1, 0), 0, 0, 0, 0, 0, 0, 0, 0, -300, -100);
ok(!!p && Math.abs(p.dvx + 3) < 1e-9 && Math.abs(p.dvz + 1) < 1e-9, "a sled next to ours: the push is taken (cm/s to m/s)");
ok(
  bumpPush(cur(lim - 0.01, 0), 0, 0, 0, 0, 0, 0, 0, 0, -100, 0) && !bumpPush(cur(lim + 0.01, 0), 0, 0, 0, 0, 0, 0, 0, 0, -100, 0),
  `from at most both radii + ${BUMP_LAG_M} m`,
);
// a fast sender is drawn late: 10 m/s at 300 ms is 3 m further back, at 2 m/s only 0.6 m
const fast = (x, z = 0) => cur(x, z, { speed: 10 });
ok(
  !!bumpPush(fast(lim + 2.9), 0, 0, 300, 0, 0, 0, 0, 0, -100, 0) && !bumpPush(fast(lim + 3.1), 0, 0, 300, 0, 0, 0, 0, 0, -100, 0),
  "a fast sender drawn late: the range grows by its speed x the render delay",
);
ok(!bumpPush(cur(lim + 2.9, 0, { speed: 2 }), 0, 0, 300, 0, 0, 0, 0, 0, -100, 0), "a slow sender: little extra range");
ok(
  !bumpPush(cur(lim + BUMP_LEAD_MAX_M + 0.1, 0, { speed: 30 }), 0, 0, 700, 0, 0, 0, 0, 0, -100, 0) &&
    !!bumpPush(cur(lim + BUMP_LEAD_MAX_M - 0.1, 0, { speed: 30 }), 0, 0, 700, 0, 0, 0, 0, 0, -100, 0),
  `the extra range stops at ${BUMP_LEAD_MAX_M} m`,
);
ok(!bumpPush(null, 0, 0, 0, 0, 0, 0, 0, 0, -100, 0), "a sender we do not see: nothing");
ok(!bumpPush(cur(1, 0, { mode: "walk", flags: 0 }), 0, 0, 0, 0, 0, 0, 0, 0, -100, 0), "a sender on foot: nothing");
ok(
  !bumpPush(cur(1, 0, { vcol: sledToWire({ kind: 0, passenger: true, driver: 3 }) }), 0, 0, 0, 0, 0, 0, 0, 0, -100, 0),
  "a sender sitting behind someone: nothing",
);
const big = bumpPush(cur(1, 0), 0, 0, 0, 0, 0, 0, 0, 0, -1e7, 1e7);
ok(!!big && Math.abs(Math.hypot(big.dvx, big.dvz) - BUMP_MAX) < 1e-9, `a huge push is clamped to ${BUMP_MAX} m/s`);
ok(!bumpPush(cur(1, 0), 0, 0, 0, 0, 0, 0, 0, 0, "-300", 0) && !bumpPush(cur(1, 0), 0, 0, 0, 0, 0, 0, 0, 0, NaN, 0), "a push that is not a number: nothing");
ok(onSled("ski", F.seated, tube, "") && !onSled("ski", 0, tube, ""), "riding = mode ski, seated, the sled tag");
// the push direction: away from the sender
ok(!bumpPush(cur(1, 0), 0, 0, 0, 0, 0, 0, 0, 0, 300, 0), "a push towards the sender: refused");
ok(
  !bumpPush(cur(0, 1), 0, 0, 0, 0, 0, 0, 0, 0, 0, 300) && !bumpPush(cur(0, 1, { speed: 10 }), 0, 0, 300, 0, 0, 0, 0, 0, -300, 0),
  "a rider alongside: pulling us over or shoving us along the track is refused",
);
ok(!!bumpPush(cur(0, 1), 0, 0, 0, 0, 0, 0, 0, 0, 0, -300), "a rider alongside bumping us aside: taken");
// a glancing bump from a fast sender drawn 3 m late: seen from where it is drawn the push points back at it, from where
// it is along its heading it points away
ok(
  !!bumpPush(fast(2.5, 0.87), 0, 0, 300, 0, 0, 0, 0, 0, 150, -261),
  "a glancing bump from a fast sender drawn late: taken (judged from where it is along its heading)",
);
// Racing alongside, both at 12 m/s heading -z, 300 ms render delay each way. On the sender's screen we were drawn
// 3.6 m back (+z) and it hit that copy from 1 m aside; we see it drawn 3.6 m further back still: 1 m across and 7.2 m
// behind us, over the 7.0 m the sender's lag alone allows.
const racer = (x, z) => cur(x, z, { speed: 12, yaw: 0 });
const R = SLED_R[0] + SLED_R[0] + BUMP_LAG_M;
ok(Math.hypot(1, 7.2) > R + 3.6, "racing alongside: further apart than the sender's own lag allows");
ok(
  !!bumpPush(racer(1, 7.2), 0, 0, 300, 0, 0, 0, -12, 0, -300, 0),
  "racing alongside at 12 m/s, both drawn late: the bump is taken (our speed x the delay counts too)",
);
ok(!bumpPush(racer(1, 7.2), 0, 0, 300, 0, 0, 0, 0, 0, -300, 0), "the same gap with us standing still: refused");
// each stretch is at most BUMP_LEAD_MAX_M: racing at 30 m/s with 700 ms, 1 m apart across, up to 2 x that apart along
const edge = 2 * BUMP_LEAD_MAX_M + Math.sqrt(R * R - 1);
ok(
  !bumpPush(racer(1, edge + 0.1), 0, 0, 700, 0, 0, 0, -30, 0, -300, 0) && !!bumpPush(racer(1, edge - 0.1), 0, 0, 700, 0, 0, 0, -30, 0, -300, 0),
  `each sled's lag adds at most ${BUMP_LEAD_MAX_M} m along its own track`,
);
// Our lag lies only behind us along our track, and the sender's only ahead of it along its own (us at 12 m/s, -z, 300 ms)
ok(!bumpPush(cur(6.5, 0), 0, 0, 300, 0, 0, 0, -12, 0, -300, 0), "a still rider 6.5 m beside us while we race: refused");
ok(!bumpPush(cur(0, -6.5, { yaw: 0 }), 0, 0, 300, 0, 0, 0, -12, 0, 0, 300), "a still rider 6.5 m ahead of us while we race: refused");
ok(!bumpPush(cur(1, 0), 0, 0, 300, 0, 0, 0, -12, 0, 300, 0), "a still sender alongside, facing across us, pulling us towards it: refused");
ok(!!bumpPush(cur(0.1, 0), 0, 0, 0, 0, 0, 0, 0, 0, 300, 0), "sleds on top of each other: the direction is not judged");
// the server judges the same from its last states (cm): sender A at 0, target B at 1.5 m in +x
ok(!v("mark", D(2, -300, 0), A, B), "server: a push towards the sender is refused");
ok(!v("mark", D(2, 0, -300), A, B), "server: a push across, behind a sender heading -z, is refused");
ok(v("mark", D(2, 0, 300), A, B), "server: a push across, from where the sender is along its heading, is relayed");
ok(v("mark", D(2, -300, 0), A, st(20, 0)), "server: closer than 30 cm the direction is not judged");

// --- old / new
// an old server checks only the shape: it relays a stranger's push from across the hill, and the receiver check refuses it
const far = ["mark", SLED_QID, [2, 1200, 0]];
ok(!!validQuest(...far), "an old server relays the message (a quest op, a valid quest id, small ints)");
ok(!bumpPush(cur(300, 0), 0, 0, 0, 0, 0, 0, 0, 0, 1200, 0), "a push relayed unchecked by an old server from a sled 300 m away: refused on arrival");
// an old client: its quest code (src/quests/coop.ts receive) drops a quest id that is not in QUEST_BY_ID; it never
// sends one either, so a new server only ever sees these from new clients
ok(!QUEST_BY_ID.has(SLED_QID), `an old client's quest table has no "${SLED_QID}": it drops the message unread`);

// --- a toboggan sliding backwards keeps its heading (here yaw 0: pointing -z) while it goes +z, and the wire speed
// has no sign: which way it goes comes from its moves (server) or its drawn velocity (receiver)
const back = (x, z, o = {}) => st(x, z, { speed: 1200, ...o });
ok(
  validSledBump("mark", [2, 0, 300], 1, st(100, -840, { speed: 0 }), back(0, 0), 10_000, 0, 0, 0, 120),
  "server: a toboggan sliding backwards, bumped from behind the way it goes: relayed",
);
ok(
  !validSledBump("mark", [2, 0, 300], 1, st(100, -840, { speed: 0 }), back(0, 0), 10_000),
  "server: with no move known the heading decides, and that bump is refused",
);
ok(
  !validSledBump("mark", [2, 0, -300], 1, st(0, 1000, { speed: 0 }), back(0, 0), 10_000, 0, 0, 0, 120),
  "server: a still sender 10 m in the path of a toboggan sliding backwards: refused",
);
ok(
  validSledBump("mark", [2, 0, -300], 1, st(0, 1000, { speed: 0 }), back(0, 0), 10_000),
  "server: with no move known the heading decides, and that push is relayed (before the target's second state arrives)",
);
ok(
  !validSledBump("mark", [2, 0, 300], 1, st(100, -840, { speed: 0 }), back(0, 0), 10_000, 0, 0, 0, 10),
  "server: a move shorter than MOVE_MIN_CM does not say which way it goes (the heading does)",
);
// receiver: racing alongside (both -z at 12 m/s, 300 ms), the sender sliding backwards (heading +z, yaw pi)
const rev = cur(1, 7.2, { speed: 12, yaw: Math.PI });
ok(
  !!bumpPush(rev, 0, -12, 300, 0, 0, 0, -12, 0, -300, 0),
  "receiver: a sender sliding backwards alongside us: the bump is taken (its drawn velocity says which way it goes)",
);
ok(!bumpPush(rev, 0, 0, 300, 0, 0, 0, -12, 0, -300, 0), "receiver: with no drawn velocity the heading decides, and that bump is refused");
ok(!bumpPush(cur(0, 6.5), 0, 0, 300, 0, 0, 0, 12, 0, 0, -300), "receiver: we slide backwards (+z) and a still rider 6.5 m in our path pushes: refused");
ok(!bumpPush(cur(0, 6.5, { speed: 0 }), 0, -12, 300, 0, 0, 0, 12, 0, 0, -300), "receiver: a velocity without speed gives a still sender no reach");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
