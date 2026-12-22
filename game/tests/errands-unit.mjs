import { Errands } from "../src/events/errands.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const mark = (label) => ({ x: 0, z: 0, label, icon: "" });
const errands = new Errands();
const seen = (hold) =>
  errands
    .shown(hold)
    .map((m) => m.label)
    .join();

errands.set("fusebox", mark("Fuse box"), true);
errands.set("lost", mark("Hotel"), false);
ok(seen(true) === "Hotel", "a new player sees only the mark of what they take part in");
ok(seen(false) === "Fuse box,Hotel", "all marks show once the hold ends");

errands.set("whiteout", mark("Shouts"), true);
errands.set("whiteout", mark("Shelter"), false);
ok(seen(true) === "Hotel,Shelter", "taking part shows the mark during the hold");

errands.set("whiteout", null, false);
errands.set("lost", null, false);
ok(seen(true) === "" && seen(false) === "Fuse box", "a finished errand leaves no mark");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
