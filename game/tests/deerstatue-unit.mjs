import * as THREE from "three";
import { bundleWorld } from "./helpers/world.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { deerStatueParts } = await bundleWorld(`export { deerStatueParts } from "./src/world/deerStatue.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const boxes = deerStatueParts().map(({ geo }) => {
  geo.computeBoundingBox();
  return geo.boundingBox;
});

const joined = new Set([0]);
for (const i of joined) boxes.forEach((b, j) => b.intersectsBox(boxes[i]) && joined.add(j));
ok(joined.size === boxes.length, `all ${boxes.length} parts of the reindeer statue join (${joined.size} do)`);

const whole = boxes.reduce((a, b) => a.union(b), new THREE.Box3());
ok(Math.abs(whole.min.y) < 0.05, `it stands on its feet (${whole.min.y.toFixed(2)} m)`);
ok(whole.max.y > 2.4 && whole.max.y < 3, `it is as tall as a big reindeer with antlers (${whole.max.y.toFixed(2)} m)`);

process.exit(bad ? 1 : 0);
