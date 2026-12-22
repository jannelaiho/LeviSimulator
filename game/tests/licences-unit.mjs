import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const shipped = read("../public/licences.txt");

for (const path of ["../../LICENSE", "../node_modules/three/LICENSE"])
  assert.ok(shipped.includes(read(path)), `game/public/licences.txt does not hold ${path} as it is now`);

assert.deepEqual(Object.keys(JSON.parse(read("../package.json")).dependencies), ["three"], "a new dependency needs its notice in licences.txt");

console.log("LICENCES PASSED");
