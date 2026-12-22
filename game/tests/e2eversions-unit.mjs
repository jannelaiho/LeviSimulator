import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildFile } from "./e2e/helpers/versions.mjs";

const root = mkdtempSync(path.join(tmpdir(), "levi-versions-unit-"));
const dist = path.join(root, "dist");
mkdirSync(path.join(dist, "assets"), { recursive: true });
for (const file of ["index.html", "assets/main-Ab1.js", "assets/å b.json"]) writeFileSync(path.join(dist, file), "");
writeFileSync(path.join(root, "secret"), "");

assert.equal(buildFile(dist, "/"), path.join(dist, "index.html"));
assert.equal(buildFile(dist, "/assets/main-Ab1.js"), path.join(dist, "assets/main-Ab1.js"));
assert.equal(buildFile(dist, "/assets/%C3%A5%20b.json"), path.join(dist, "assets/å b.json"));
assert.equal(buildFile(dist, "/assets/main-Old.js"), null, "a file of another build is missing");
assert.equal(buildFile(dist, "/assets"), null, "a folder is not a file");
assert.equal(buildFile(dist, "/%2e%2e/secret"), null, "nothing outside the build is served");
assert.equal(buildFile(dist, "/%zz"), null, "a broken address is missing, not an error");

rmSync(root, { recursive: true });
console.log("e2e versions unit: ALL OK");
