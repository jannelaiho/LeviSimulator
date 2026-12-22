import { build } from "esbuild";
import { installStorageStub } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { footSpec, FootKnock } from "./src/props/footKnock.ts"; export { propPhysicsRegistry } from "./src/world/propPhysics.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
installStorageStub();
const { footSpec, FootKnock, propPhysicsRegistry } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
).catch((e) => {
  console.log("FAIL import: " + String(e.message).slice(0, 300));
  process.exit(1);
});

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(footSpec("lamp").need === Infinity, "a lamp post cannot be kicked over");
ok(
  footSpec("sledge").need < footSpec("bin").need && footSpec("bin").need < footSpec("bench").need,
  "the harder the thing, the faster you must hit it: sledge < bin < bench",
);
ok(footSpec("snowman").heavy === false && footSpec("fence").heavy === true, "a snowman flies light, a fence is heavy");
ok(footSpec("sign").bend === 2 && footSpec("heater").bend === 2, "signs and heaters bend before they fall");
ok(footSpec("bench").bend === undefined, "a bench does not bend");
const other = footSpec("not-a-kind");
ok(other.need === 3.5 && other.heavy === true, "an unlisted kind gets the default spec");
ok(footSpec("not-a-kind-either") === other, "and it is the same shared default");
ok(footSpec("snowman").h > footSpec("sledge").h, "a snowman stands taller than a sledge");

{
  const hits = [];
  propPhysicsRegistry.current = { near: () => [], partial: () => [] };
  const foot = Object.assign(Object.create(FootKnock.prototype), {
    runV: 0,
    peakV: 0,
    snowmen: { near2: () => [] },
    builtForts: { strike: (...a) => hits.push(a) > 0 },
  });
  const swing = (move) => foot.meleeHitProps({ x: 1, y: 2, z: 3 }, { x: 0, z: -1 }, 1, 1, move);
  ok(swing("lowkick") && swing("jab"), "a blow that meets no prop goes on to the snow forts");
  ok(hits[0][7] === true && hits[1][7] === false, "and says whether it was a kick");
  ok(hits[0][6] >= 2 && hits[1][6] < 2, "a kick lands firmly, a jab does not");
  ok(hits[0].slice(0, 3).join() === "1,2,3", "from where the player stands");
}

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
