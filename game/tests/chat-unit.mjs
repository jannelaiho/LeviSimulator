// (chatfade) Node unit checks for worker/chatKeep.ts: stored room chat expires after CHAT_KEEP_MS.
//   node tests/chat-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { pruneChat, CHAT_KEEP_MS } from "../worker/chatKeep.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const now = 1_800_000_000_000;
const H = 3_600_000;

ok(CHAT_KEEP_MS === 2 * H, "retention is 2 h");
let h = [
  ["a", "old", now - 3 * H],
  ["b", "edge", now - 2 * H],
  ["c", "fresh", now - 2 * H + 1],
  ["d", "new", now],
];
ok(pruneChat(h, now) === true && h.map((l) => l[1]).join() === "fresh,new", "drops lines 2 h or older, keeps newer");
ok(pruneChat(h, now) === false && h.length === 2, "nothing to drop -> false (no storage write)");
h = [
  ["a", "x", now - 5 * H],
  ["b", "y", now - 4 * H],
];
ok(pruneChat(h, now) && h.length === 0, "an idle room's history empties");
h = [
  ["a", "nostamp", undefined],
  ["b", "bad", "x"],
  ["c", "ok", now - 1000],
];
ok(pruneChat(h, now) && h.length === 1 && h[0][1] === "ok", "lines without a timestamp count as old");
ok(pruneChat([], now) === false, "empty history ok");
h = [
  ["a", "fresh", now - 1000],
  ["b", "old", now - 3 * H],
  ["c", "new", now],
];
ok(pruneChat(h, now) && h.map((l) => l[1]).join() === "fresh,new", "an old line behind a newer one (clock step) still goes, order kept");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
