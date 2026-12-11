// Node unit checks for the known-failures list (tests/e2e/known.mjs, known-failures.txt), no browser: a test counts as
// a known failure only when every FAIL line it printed is listed for that test, and the list itself names real tests.
import fs from "node:fs";
import { failLines, knownIssues, parseKnown, unseen } from "./e2e/known.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const list = parseKnown(`
# a comment
touch    #336  ^driving \\[drive\\]:
touch    #366  ^karaoke pad
sweepfix #341  ^watchdog:
`);
ok(list.length === 3 && list[0].issue === 336 && list[2].test === "sweepfix", "the list parses, comments and blank lines left out");
let threw = false;
try {
  parseKnown("touch driving");
} catch {
  threw = true;
}
ok(threw, "a line without an issue number is an error, not ignored");

const log = (...lines) => lines.map((l, i) => `[${i}.5s] ${l}`).join("\n");
ok(failLines(log("PASS a", "FAIL b", "FAIL c")).join("|") === "b|c", "FAIL lines are read past the elapsed-time prefix");

const both = log("PASS start", "FAIL driving [drive]: 9 buttons, >= 44 px (b x3)", "FAIL karaoke pad: ", "SOME FAILED");
ok(knownIssues(list, "touch", both)?.join(",") === "336,366", "a test that failed only in listed checks is a known failure");
const extra = log("FAIL driving [drive]: 9 buttons", "FAIL mounted layout", "SOME FAILED");
ok(knownIssues(list, "touch", extra) === null, "one unlisted FAIL line makes it a real failure");
ok(knownIssues(list, "sit", log("FAIL karaoke pad: ")) === null, "a check is known only for the test it is listed under");
ok(knownIssues(list, "touch", log("PASS fine", "ALL OK")) === null, "a passing test is not a known failure");
ok(knownIssues(list, "touch", "") === null, "a crash with no FAIL line is not a known failure");

const left = unseen(list, "touch", log("PASS a", "FAIL karaoke pad: ", "SOME FAILED")).map((e) => e.issue);
ok(left.join(",") === "336", "a listed check that held is reported as not seen");
ok(unseen(list, "touch", log("SKIP no WebGL")).length === 0, "a skipped test says nothing about its listed checks");
ok(unseen(list, "touch", "").length === 0, "a test with no log says nothing about its listed checks");

const both2 = `x #1 ^a\ny #2 software ^b`;
ok(parseKnown(both2, true).length === 2, "an entry marked software counts where WebGL is drawn in software");
ok(
  parseKnown(both2, false)
    .map((e) => e.test)
    .join() === "x",
  "and is left out on a GPU machine",
);
ok(parseKnown(both2, true)[1].source === "^b", "the software mark is not part of the pattern");

const here = new URL("e2e/", import.meta.url);
const real = parseKnown(fs.readFileSync(new URL("known-failures.txt", here), "utf8"), true);
const jobs = new Set(
  fs
    .readFileSync(new URL("run.sh", here), "utf8")
    .split("<<'JOBS'\n")[1]
    .split("\nJOBS")[0]
    .split("\n")
    .map((l) => l.split(/\s+/)[0]),
);
const strays = real.filter((e) => !jobs.has(e.test)).map((e) => e.test);
ok(strays.length === 0, `every entry of known-failures.txt names a test in run.sh (${strays.join(",") || "ok"})`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
