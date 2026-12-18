import { build } from "esbuild";
import { installStorageStub } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `export { footSpec } from "./src/props/footKnock.ts";`,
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
const { footSpec } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")).catch((e) => {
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

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
