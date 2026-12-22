import { LinkTurns } from "../src/voice/linkTurns.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const turns = new LinkTurns();
ok(turns.next() === null, "a free link with nothing waiting stays quiet");

turns.hold("first");
turns.hold("second");
turns.want("offer");
ok(turns.outdated, "an answer to an offer that was followed by another is not sent");
ok(turns.next()?.theirs === "second", "of a burst of offers only the newest is answered");
ok(!turns.outdated, "the newest one gets its answer");
ok(turns.next()?.ours === "offer", "our own offer comes after it");
ok(turns.next() === null, "each waits once");

turns.want("restart");
turns.want("offer");
ok(turns.next()?.ours === "restart" && turns.next() === null, "a waiting restart is not lost to a plain offer");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
