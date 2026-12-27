import * as THREE from "three";
import { bundleWorld } from "./helpers/world.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { phoneMast, DISH_UP } = await bundleWorld(`export { phoneMast, DISH_UP } from "./src/world/phoneMast.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const H of [30, 62]) {
  const { parts } = phoneMast(H);
  const boxes = parts.map(({ geo }) => new THREE.Box3().setFromBufferAttribute(geo.getAttribute("position")));
  const whole = boxes.reduce((a, b) => a.union(b), new THREE.Box3());
  const reach = Math.max(-whole.min.x, whole.max.x, -whole.min.z, whole.max.z);
  ok(reach < 1.5, `nothing of the ${H} m mast is far from it (${reach.toFixed(2)} m)`);
  const size = new THREE.Vector3();
  const dishes = boxes.filter((b) => Math.abs(b.getSize(size).y - 0.9) < 0.05);
  ok(dishes.length === 1, `the ${H} m mast has one dish (${dishes.length})`);
  const up = dishes[0]?.getCenter(size).y / H;
  ok(Math.abs(up - DISH_UP) < 0.01, `the dish hangs ${(up * 100).toFixed(0)} % up the ${H} m mast`);
}

process.exit(bad ? 1 : 0);
