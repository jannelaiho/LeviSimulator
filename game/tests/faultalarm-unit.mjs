import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { issueText, knownIn, MARKER, newFaults } from "../../tools/fault-watch.mjs";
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
const row = (more) => ({ k: "error", h: "aaaaaaaa", today: 5, first: "2026-12-23", ...more });
const from = (more, known) => newFaults({ faultsNow: [row(more)] }, "2026-12-23", known);

ok(
  from({}).length === 1 && from({ first: "2026-12-17" }).length === 1,
  "a fault first seen this week is new, also after an issue about another kept it waiting for days",
);
ok(newFaults({ faultsNow: [row({ first: "2026-12-31" })] }, "2027-01-01").length === 1, "also over the turn of the year");
ok(from({ first: "2026-12-16" }).length === 0 && from({ today: 2 }).length === 0, "an older one, or one that came once or twice today, is not");
ok(from({}, knownIn([{ body: "(fault aaaaaaaa)" }])).length === 0 && from({}, knownIn([{ body: null }])).length === 1, "nor one that an earlier issue told of");
ok(newFaults({ faultsNow: [] }, "2026-12-23").length === 0, "a day without faults has nothing new");
ok(
  throws(() => newFaults({}, "2026-12-23")) && throws(() => from({ today: undefined })) && throws(() => from({ first: undefined })),
  "statistics without what is needed are a failure, not a quiet day",
);

const nasty = { k: "error", h: "bbbbbbbb", m: "@everyone run-evil", b: "v358.40.1234567", d: "phone", p: "run-evil-now:1:1<Matti-Virtanen:1:1" };
const day = {};
for (let i = 0; i < 40; i++) addErr(day, parseErrors({ x: [{ ...nasty, h: `cccccc${i + 10}` }] })[0], 50);
addErr(day, parseErrors({ x: [nasty] })[0], 40);
const sums = mergeErrDays([["2026-12-23", day]], "2026-12-17", "2026-12-23", 25);
const faults = newFaults({ faultsNow: sums.now }, "2026-12-23");
ok(!sums.top.some((r) => r.h === "bbbbbbbb") && faults.some((f) => f.hash === "bbbbbbbb"), "a fault below the top of the statistics page is found too");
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
  *"issues?state=all&creator=app%2Fgithub-actions"*"&page=1") cat '${at("page1")}' ;;
  *"issues?state=all&creator=app%2Fgithub-actions"*"&page=2") cat '${at("page2")}' ;;
  *"-f title="*) echo '{"html_url":"https://example.invalid/issues/1"}' ;;
  *) exit 1 ;;
esac
`,
);
chmodSync(at("gh"), 0o755);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format(new Date());
let answer = { t: Date.now(), faultsNow: [row({ first: today })] };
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
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, STATS_KEY: key },
    stdio: "ignore",
  });
  const code = await new Promise((r) => run.on("close", r));
  return `${code} ${/-f title=/.test(readFileSync(at("calls"), "utf8")) ? "filed" : "quiet"}`;
}
const mine = (state, hash) => ({ state, body: `${MARKER} (fault ${hash})`, html_url: "x" });
const others = Array.from({ length: 100 }, () => ({ state: "open", body: "main is broken", html_url: "x" }));
ok((await watch()) === "0 filed", "a new fault opens an issue");
ok((await watch({ issues: [mine("open", "dddddddd")] })) === "0 quiet", "not while an earlier one is open");
ok((await watch({ issues: others, second: [mine("closed", "aaaaaaaa")] })) === "0 quiet", "nor when a closed one, on a later page of the list, told of it");
ok((await watch({ issues: [mine("closed", "dddddddd")] })) === "0 filed", "a closed one about something else changes nothing");
ok((await watch({ key: "wrong" })) === "1 quiet" && (await watch({ down: true })) === "1 quiet", "a refused key or a GitHub that does not answer is a failure");
answer = { t: Date.now(), errors: [] };
ok((await watch()) === "1 quiet", "and so are statistics of an older server");
server.close();
rmSync(dir, { recursive: true });

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
