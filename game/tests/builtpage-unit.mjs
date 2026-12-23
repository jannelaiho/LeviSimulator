// tools/check.sh refuses a build whose page a release would refuse.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pageFault } from "./helpers/builtPage.mjs";

const dist = mkdtempSync(path.join(tmpdir(), "built-page-"));
const page = (body) => writeFileSync(path.join(dist, "index.html"), body);
const look = () => spawnSync(process.execPath, [path.join(import.meta.dirname, "helpers/builtPage.mjs"), dist], { encoding: "utf8" });
const refused = (why) => {
  const { status, stdout } = look();
  assert.equal(status, 1, why);
  assert.match(stdout, /^built page: FAILED: /, why);
};
try {
  refused("no build");
  mkdirSync(path.join(dist, "assets"));
  const map = '<script type="importmap">{"imports":{"/assets/old.js":"/assets/later.js"}}</script>';
  const scripts = '<script type="module" src="/assets/a.js"></script><link rel="modulepreload" href="/assets/b.js">';
  page(map + scripts);
  writeFileSync(path.join(dist, "assets/a.js"), "import './b.js'");
  writeFileSync(path.join(dist, "assets/b.js"), "start()");
  writeFileSync(path.join(dist, "assets/later.js"), '"Unreleased build"');
  refused("only a script that comes later names the release");
  assert.equal(pageFault(dist, { preview: true }), "", "a branch preview names no release");
  for (const text of ["Unreleased build", "Version v1.0.99"]) {
    writeFileSync(path.join(dist, "assets/b.js"), `say("${text}")`);
    assert.equal(look().status, 0, text);
  }
  page(`${scripts}<link rel="modulepreload" href="/assets/lost.js">`);
  refused("a script that was not built");
  page("<p>no script</p>");
  refused("a page without scripts");
  assert.notEqual(pageFault(dist, { preview: true }), "", "a preview without scripts");
} finally {
  rmSync(dist, { recursive: true, force: true });
}
console.log("PASS a built page that does not name its release is refused");
