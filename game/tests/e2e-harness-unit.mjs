// Node unit checks for the e2e harness (tests/e2e/lib.mjs), no browser: a test that throws or leaves a promise
// rejected ends with a FAIL line and a non-zero exit, never "ALL OK"; every e2e test routes a top-level catch to the
// shared handler.   node tests/e2e-harness-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = new URL("..", import.meta.url).pathname;
const lib = new URL("e2e/lib.mjs", import.meta.url).href;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "levi-harness-"));
/** Run a fake e2e test (its body after the lib import); returns its exit code and output lines. */
const fake = (name, body) => {
  const file = path.join(dir, `${name}.mjs`);
  fs.writeFileSync(file, `import { check, exception, finish, skip } from ${JSON.stringify(lib)};\n${body}\n`);
  const r = spawnSync(process.execPath, [file], { encoding: "utf8", timeout: 30000, env: { ...process.env, E2E_OUT: dir } });
  return { rc: r.status, lines: `${r.stdout}${r.stderr}`.split("\n") };
};
const has = (r, re) => r.lines.some((l) => re.test(l));

const pass = fake("pass", `check(true, "fine");\nawait finish();`);
ok(pass.rc === 0 && has(pass, /^ALL OK$/), `a test whose checks hold exits 0 with ALL OK (rc ${pass.rc})`);

const assert = fake("assert", `check(false, "wrong");\nawait finish();`);
ok(assert.rc === 1 && has(assert, /^FAIL wrong$/) && has(assert, /^SOME FAILED$/), `a failed check exits 1 (rc ${assert.rc})`);

const thrown = fake("throw", `check(true, "before");\nthrow new Error("boom");`);
ok(thrown.rc === 1, `an uncaught throw exits non-zero (rc ${thrown.rc})`);
ok(has(thrown, /^FAIL exception: Error: boom$/), "an uncaught throw prints a FAIL line naming the error");
ok(has(thrown, /at .*throw\.mjs:\d+/), "an uncaught throw prints its stack");
ok(!has(thrown, /^ALL OK$/) && has(thrown, /^SOME FAILED$/), "an uncaught throw never ends with ALL OK");

const awaited = fake("await", `check(true, "before");\nawait new Promise((_, no) => setTimeout(() => no(new Error("late")), 10));`);
ok(awaited.rc === 1 && has(awaited, /^FAIL exception: Error: late$/), `a rejected top-level await fails (rc ${awaited.rc})`);

const floating = fake(
  "reject",
  `check(true, "before");\nPromise.reject(new Error("nobody waits"));\nawait new Promise((r) => setTimeout(r, 200));\nawait finish();`,
);
ok(floating.rc === 1 && has(floating, /^FAIL exception: Error: nobody waits$/), `an unhandled rejection fails (rc ${floating.rc})`);
ok(!has(floating, /^ALL OK$/), "an unhandled rejection never ends with ALL OK");

const wrapped = fake(
  "wrapped",
  `try {\n  check(true, "before");\n  throw new Error("inside");\n} catch (e) {\n  await exception(e);\n} finally {\n  await finish();\n}`,
);
ok(
  wrapped.rc === 1 && has(wrapped, /^FAIL exception: Error: inside$/) && has(wrapped, /^SOME FAILED$/),
  `try / catch exception / finally finish fails (rc ${wrapped.rc})`,
);

const skipped = fake("skip", `await skip(undefined, "no GPU here");`);
ok(skipped.rc === 0 && has(skipped, /^SKIP no GPU here$/) && !has(skipped, /^ALL OK$/), `a skip exits 0 with a SKIP line and no ALL OK (rc ${skipped.rc})`);

fs.rmSync(dir, { recursive: true, force: true });

// A top-level `finally { await finish() }` exits before an exception it did not catch can surface, so every e2e test
// with a top-level try hands the exception to the shared handler first.
const testsDir = path.join(root, "tests/e2e/tests");
for (const f of fs.readdirSync(testsDir).filter((f) => f.endsWith(".mjs"))) {
  const lines = fs.readFileSync(path.join(testsDir, f), "utf8").split("\n");
  const arms = lines.flatMap((l, i) => (/^\} (catch|finally)\b/.test(l) ? [i] : []));
  const catches = arms.filter((i) => lines[i].startsWith("} catch"));
  const handled = catches.every((i) => /^\s+await exception\(e\);$/.test(lines[i + 1] ?? ""));
  const finallyCaught = arms.filter((i) => lines[i].startsWith("} finally")).every((i) => catches.some((c) => c < i));
  if (arms.length) ok(handled && finallyCaught, `${f}: its top-level try hands exceptions to exception()`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
