import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { issueText, knownIn, MARKER, MODEL_MARKER, modelIssueText, newFaults, silentModel } from "../../tools/fault-watch.mjs";
import { parseErrors } from "../src/telemetry/errors.ts";
import { addErr, mergeErrDays } from "../worker/statsAgg.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const throws = (fn) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};
const row = (more) => ({ k: "error", h: "aaaaaaaa", lately: 5, first: "2026-12-23", ...more });
const from = (more, known) => newFaults({ faultsNow: [row(more)] }, "2026-12-23", known);

ok(
  from({}).length === 1 && from({ first: "2026-12-10" }).length === 1,
  "a fault first seen in the last two weeks is new, also after an issue about another kept it waiting",
);
ok(newFaults({ faultsNow: [row({ first: "2026-12-31" })] }, "2027-01-01").length === 1, "also over the turn of the year");
ok(
  from({ first: "2026-12-09" }).length === 0 && from({ lately: 2 }).length === 0,
  "one as old as what the server still keeps, or that came only once or twice, is not",
);
ok(from({}, knownIn([{ body: "(fault aaaaaaaa)" }])).length === 0 && from({}, knownIn([{ body: null }])).length === 1, "nor one that an earlier issue told of");
ok(newFaults({ faultsNow: [] }, "2026-12-23").length === 0, "a day without faults has nothing new");
ok(
  throws(() => newFaults({}, "2026-12-23")) && throws(() => from({ lately: undefined })) && throws(() => from({ first: undefined })),
  "statistics without what is needed are a failure, not a quiet day",
);

const night = (n) => ({ aaaaaaaa: { k: "error", m: "x", n, b: {}, d: {} } });
const midnight = mergeErrDays(
  [
    ["2026-12-22", night(2)],
    ["2026-12-23", night(1)],
  ],
  "2026-12-17",
  "2026-12-23",
  25,
);
ok(newFaults({ faultsNow: midnight.now }, "2026-12-23").length === 1, "three reports around midnight count together");

const nasty = { k: "error", h: "bbbbbbbb", m: "@everyone run-evil", b: "v358.40.1234567", d: "phone", p: "run-evil-now:1:1<Matti-Virtanen:1:1" };
const day = {};
for (let i = 0; i < 40; i++) addErr(day, parseErrors({ x: [{ ...nasty, h: `cccccc${i + 10}` }] })[0], 50);
addErr(day, parseErrors({ x: [nasty] })[0], 40);
const sums = mergeErrDays([["2026-12-23", day]], "2026-12-17", "2026-12-23", 25);
const faults = newFaults({ faultsNow: sums.now }, "2026-12-23");
ok(
  sums.top.findIndex((r) => r.h === "bbbbbbbb") >= 25 && faults.some((f) => f.hash === "bbbbbbbb"),
  "a fault below the most common ones is found, and the statistics page lists it too",
);
const { title, body } = issueText(faults);
ok(
  !/everyone|evil|Matti|Virtanen|358|1234567/.test(title + body),
  "nothing free-form from a report reaches the public issue, not even in the form of a place or a release",
);
ok(from({ h: "run-evil" }).length === 0 && from({ k: "constructor" }).length === 0, "a fault with a made-up number or kind is left out");
ok(body.startsWith(MARKER) && knownIn([{ body }]).has("bbbbbbbb"), "the issue can be recognised and names its faults");

const dir = mkdtempSync(join(tmpdir(), "fault-watch-"));
const at = (name) => join(dir, name);
writeFileSync(
  at("gh"),
  `#!/bin/sh
echo "$*" >>'${at("calls")}'
[ ! -e '${at("down")}' ] || exit 1
case "$*" in
  *"type=Bug"*) [ ! -e '${at("notype")}' ] || { echo "gh: HTTP 422" >&2; exit 1; } ;;
esac
case "$*" in
  *issue-field-values*) cat >/dev/null; echo High ;;
  *"issues?state=all&creator=app%2Fgithub-actions"*"&page=1") cat '${at("page1")}' ;;
  *"issues?state=all&creator=app%2Fgithub-actions"*"&page=2") cat '${at("page2")}' ;;
  *"-f title="*) echo '{"number":1,"html_url":"https://example.invalid/issues/1"}' ;;
  *) exit 1 ;;
esac
`,
);
chmodSync(at("gh"), 0o755);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date());
let answer = { t: Date.now(), hours: [], faultsNow: [row({ first: today })] };
const server = createServer((q, r) => {
  r.statusCode = q.headers.authorization === "Bearer key" ? 200 : 401;
  r.end(JSON.stringify(answer));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const script = fileURLToPath(new URL("../../tools/fault-watch.mjs", import.meta.url));
async function watch({ key = "key", issues = [], second = [], down = false } = {}) {
  writeFileSync(at("calls"), "");
  writeFileSync(at("page1"), JSON.stringify(issues));
  writeFileSync(at("page2"), JSON.stringify(second));
  rmSync(at("down"), { force: true });
  if (down) writeFileSync(at("down"), "");
  const url = `http://127.0.0.1:${server.address().port}`;
  const run = spawn(process.execPath, [script, "--url", url, "--file", "--repo", "a/b"], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, STATS_KEY: key, PRIORITY_FIELD_ID: "1" },
    stdio: "ignore",
  });
  const code = await new Promise((r) => run.on("close", r));
  return `${code} ${/-f title=/.test(readFileSync(at("calls"), "utf8")) ? "filed" : "quiet"}`;
}
const mine = (state, hash) => ({ state, body: `${MARKER} (fault ${hash})`, html_url: "x" });
const others = Array.from({ length: 100 }, () => ({ state: "open", body: "main is broken", html_url: "x" }));
const calls = () => readFileSync(at("calls"), "utf8");
ok((await watch()) === "0 filed", "a new fault opens an issue");
ok(/type=Bug/.test(calls()) && /issues\/1\/issue-field-values/.test(calls()), "with a type and a priority");
writeFileSync(at("notype"), "");
ok((await watch()) === "0 filed" && calls().match(/-f title=/g).length === 2, "and without a type when GitHub does not let one be set");
rmSync(at("notype"));
ok((await watch({ issues: [mine("open", "dddddddd")] })) === "0 quiet", "not while an earlier one is open");
ok((await watch({ issues: others, second: [mine("closed", "aaaaaaaa")] })) === "0 quiet", "nor when a closed one, on a later page of the list, told of it");
ok(!/since=/.test(calls()), "however long ago that was");
ok((await watch({ issues: [mine("closed", "dddddddd")] })) === "0 filed", "a closed one about something else changes nothing");
ok((await watch({ key: "wrong" })) === "1 quiet" && (await watch({ down: true })) === "1 quiet", "a refused key or a GitHub that does not answer is a failure");
{
  const t = Date.UTC(2026, 11, 27, 14, 30);
  const hour = (ago, f) => ({ t: t - 30 * 60_000 - ago * 3_600_000, f });
  const model = (...hours) => silentModel({ t, hours });
  const since = (ago, ...hours) => silentModel({ t, hours }, t - ago * 3_600_000);
  const dead = model(hour(0, { "villager:fault": 2 }), hour(5, { "villager:fault": 1, "villager:day": 40, "villager:pace": 9 }));
  ok(dead?.faults === 3 && dead.answers === 0, "a language model that only fails is noticed");
  ok(model(hour(0, { "villager:fault": 2 })) === null, "two failures are not enough");
  ok(model(hour(0, { "villager:fault": 3, "villager:answer": 3 })) === null, "nor a model that answers as often as it fails");
  ok(model(hour(1, { "villager:fault": 9, "villager:answer": 2 }))?.answers === 2, "one that mostly fails is");
  ok(model(hour(25, { "villager:fault": 9 }), hour(2, { chat: 4 }), hour(1, {})) === null, "what failed more than a day ago is over");
  ok(model(hour(23, { "villager:fault": 9 }))?.faults === 9, "what failed within the day is not");
  ok(since(3, hour(11, { "villager:fault": 30 }), hour(2, { "villager:answer": 5 })) === null, "nor is what failed before the last issue about it was closed");
  ok(since(3, hour(11, { "villager:fault": 30 }), hour(1, { "villager:fault": 3 }))?.faults === 3, "what fails after that is new");
  ok(throws(() => silentModel({ t })) && throws(() => silentModel({ hours: [] })), "statistics without the hours are a failure, not a model that works");
  ok(model(hour(0, { "villager:fault": "9" }), hour(1, { "villager:fault": -4 }), null) === null, "counts that are no numbers are not believed");
  const text = modelIssueText(dead);
  ok(text.body.startsWith(MODEL_MARKER) && /failed 3 times and answered 0 times/.test(text.body) && !knownIn([text]).size, "its issue can be recognised");
  ok(/or the day's counter/.test(text.body), "and says what else may have failed");
  const model1 = (state, closedAgo) => ({
    state,
    body: text.body,
    html_url: "x",
    ...(closedAgo !== undefined && { closed_at: new Date(Date.now() - closedAgo * 60_000).toISOString() }),
  });
  const hours = [{ t: Date.now() - 3_600_000, f: { "villager:fault": 4 } }];
  answer = { t: Date.now(), faultsNow: [], hours };
  ok((await watch()) === "0 filed" && /-f title=Lift-Lauri/.test(calls()), "and is opened");
  ok((await watch({ issues: [model1("open")] })) === "0 quiet", "once");
  ok((await watch({ issues: [model1("closed", 5)] })) === "0 quiet", "nor again for the same failures when that one is closed");
  ok((await watch({ issues: [model1("closed", 110)] })) === "0 quiet", "nor for those of the hour in which the fix was released");
  ok((await watch({ issues: [model1("closed", 180)] })) === "0 filed", "but again when it fails after that");
  ok((await watch({ issues: [mine("open", "dddddddd")] })) === "0 filed", "an open issue about a fault does not hide it");
  answer = { t: Date.now(), faultsNow: [row({ first: today })], hours };
  ok((await watch({ issues: [model1("open")] })) === "0 filed" && !/Lift-Lauri/.test(calls()), "nor does it hide a fault");
  ok((await watch()) === "0 filed" && calls().match(/-f title=/g).length === 2, "both can be told on the same day");
  answer = { t: Date.now(), faultsNow: [row({ first: today })] };
  ok((await watch()) === "1 filed" && !/Lift-Lauri/.test(calls()), "statistics without the hours fail the run, after the fault is told");
}
answer = { t: Date.now(), errors: [] };
ok((await watch()) === "1 quiet", "and so are statistics of an older server");
server.close();
rmSync(dir, { recursive: true });

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
