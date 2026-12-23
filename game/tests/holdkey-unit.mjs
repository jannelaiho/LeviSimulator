import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: ["src/boot/holdKey.ts"], bundle: true, format: "esm", write: false, logLevel: "silent" });
const { HoldKey } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};
const k = new HoldKey(0.6);
const hold = (s) => {
  let n = 0;
  for (let t = 0; t < s; t += 0.05) if (k.tick(0.05, true)) n++;
  return n;
};
ok(hold(2) === 0, "nothing happens before a press");
k.press();
ok(hold(0.3) === 0 && k.release(), "a tap does nothing and says it was too short");
ok(hold(2) === 0, "nor does it act after the release");
k.press();
ok(hold(3) === 1 && !k.release(), "a hold acts once, and its release is not too short");
k.press();
hold(0.3);
k.tick(0.05, false);
ok(hold(2) === 0 && !k.release(), "a cancelled hold neither acts nor speaks");
ok(
  /callHold\.tick\(dt, g\.controls\.down\("KeyL"\) && !overlayOpen\(g\)\)/.test(fs.readFileSync("src/boot/input.ts", "utf8")),
  "the call is given up when a menu takes the controls",
);
if (failed) process.exit(1);
