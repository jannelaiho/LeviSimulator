import { issueText, knownIn, MARKER, newFaults } from "../../tools/fault-watch.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const row = (more) => ({ k: "error", m: "x", h: "aaaaaaaa", n: 9, today: 5, first: "2026-12-23", b: { "v1.0.130": 5 }, d: {}, ...more });
const from = (more, known) => newFaults({ errors: [row(more)] }, "2026-12-23", known);

ok(from({}).length === 1 && from({ first: "2026-12-22" }).length === 1, "a fault first seen today or yesterday is new");
ok(newFaults({ errors: [row({ first: "2026-12-31" })] }, "2027-01-01").length === 1, "also over the turn of the year");
ok(from({ first: "2026-12-21" }).length === 0 && from({ today: 2 }).length === 0, "an older one, or one that came once or twice, is not");
ok(from({ k: "caught" }).length === 0, "nor what the game carried on from");
ok(from({}, knownIn([{ body: "(fault aaaaaaaa)" }])).length === 0 && from({}, knownIn([{ body: null }])).length === 1, "nor one that an earlier issue told of");
ok(newFaults({}, "2026-12-23").length === 0, "no errors, no fault");

const nasty = "@everyone `rm -rf` <b>Matti</b>";
const { title, body } = issueText(from({ m: nasty, p: nasty, pb: nasty, b: { [nasty]: 5 }, d: { [nasty]: 5 } }));
ok(!/everyone|rm -rf|Matti/.test(title + body), "nothing that a report says reaches the public issue");
ok(from({ h: nasty }).length === 0 && from({ k: "constructor" }).length === 0, "a fault with a made-up number or kind is left out");
ok(body.startsWith(MARKER) && knownIn([{ body }]).has("aaaaaaaa"), "the issue can be recognised and names its faults");
const placed = issueText(from({ p: "app-Ab12Cd34.js:3:1200<sim-Ef56Gh78.js:1:98", pb: "v1.0.130" })).body;
ok(
  placed.includes("node tools/where.mjs v1.0.130 'app-Ab12Cd34.js:3:1200<sim-Ef56Gh78.js:1:98'"),
  "a fault with a place comes with the command that finds its line",
);
ok(
  newFaults({ errors: Array.from({ length: 30 }, (_, i) => row({ h: `aaaaaa${i + 10}`, today: i + 3 })) }, "2026-12-23").length === 10,
  "an issue lists ten at most",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
