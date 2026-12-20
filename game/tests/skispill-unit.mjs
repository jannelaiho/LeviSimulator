import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { skisPillShown } from "./src/ui/skisPill.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { skisPillShown } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
ok(skisPillShown("walk", "Skis on", false), "walking with skis on snow shows the pill");
ok(skisPillShown("walk", "XC skis on", false), "XC skis too");
ok(skisPillShown("walk", "Snowboard on", false), "snowboard too");
ok(!skisPillShown("walk", "Butt-slide", false), "no pill for the butt slide while walking");
ok(!skisPillShown("walk", "", false), "no pill without a label");
ok(!skisPillShown("walk", "Skis on", true), "no pill when E already says it");
ok(skisPillShown("ski", "Skis off", false), "skiing keeps the pill");
ok(!skisPillShown("drive", "Skis on", false), "not while driving");
process.exit(failed ? 1 : 0);
