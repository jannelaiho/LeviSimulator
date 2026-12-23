import fs from "node:fs";
import path from "node:path";
import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { LightPool } from "./src/world/lights.ts"; export * as THREE from "three";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false" },
});
const { installBrowserStubs } = await import("./helpers/browser.mjs");
installBrowserStubs();
const { LightPool, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const lamp = (x) => ({ x, y: 2, z: 0, color: new THREE.Color(1, 1, 1), intensity: 5, distance: 10 });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const pool = new LightPool(scene, [lamp(0), lamp(10), lamp(20)], 2);
const shining = () =>
  scene.children
    .filter((l) => l.intensity > 0)
    .map((l) => l.position.x)
    .sort((a, b) => a - b)
    .join();
pool.update(1, camera);
ok(shining() === "0,10", "the nearest lamps shine");
pool.add(lamp(500));
camera.position.set(495, 0, 0);
pool.update(1, camera);
ok(shining() === "500", "a lamp added later shines when the player is near it");
const torch = lamp(1000);
const lantern = lamp(2000);
const pinned = () => {
  pool.update(1, camera);
  return shining();
};
pool.pin(torch);
pool.pin(lantern, true);
ok(pinned() === "500,1000", "a torch in the hand keeps its light beside a lantern");
pool.pin(null);
ok(pinned() === "500,2000", "the lantern shines when the torch is out");
pool.pin(torch);
pool.pin(null, true);
ok(pinned() === "500,1000", "a lantern carried away leaves the torch alone");
pool.pin(null);
pinned();
ok(pinned() === "500", "and nothing stays behind");
ok(scene.children.length === 2, "the number of lights in the scene stays the same");

const MAY_MAKE_LIGHTS = ["src/world/lights.ts", "src/season/fireworks.ts", "src/interiors/build.ts"];
const files = [path.join(root, "src"), path.join(root, "../places")].flatMap((dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => path.join(dir, f)),
);
const makers = files.filter((f) => /new (THREE\.)?(PointLight|SpotLight)\(/.test(fs.readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
ok(
  makers.every((f) => MAY_MAKE_LIGHTS.includes(f)),
  `outdoor lamps go through world.addLight, since a new number of lights rebuilds every shader: ${makers.filter((f) => !MAY_MAKE_LIGHTS.includes(f)).join(", ") || "none does otherwise"}`,
);

process.exit(failed ? 1 : 0);
