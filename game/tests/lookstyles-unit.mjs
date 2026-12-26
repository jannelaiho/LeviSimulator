import { spawnSync } from "node:child_process";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { STYLE_IDS } from "./e2e/look-styles.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [fileURLToPath(new URL("../src/art/styles.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false" },
  external: ["./painted", "./kunta"],
});
const { ART_STYLES, NO_STYLE } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (pass, what) => {
  console.log(`${pass ? "PASS" : "FAIL"} ${what}`);
  if (!pass) bad++;
};

const want = [...ART_STYLES.map((s) => s.id), NO_STYLE];
ok(STYLE_IDS.join() === want.join(), `look.mjs knows the game's styles (${STYLE_IDS.join(", ")})`);

const look = fileURLToPath(new URL("./e2e/look.mjs", import.meta.url));
for (const args of [["--style", "default"], ["--style="], ["--style"], ["--query", "style=default"]]) {
  const run = spawnSync(process.execPath, [look, "http://127.0.0.1:9", os.tmpdir(), ...args], { encoding: "utf8", timeout: 60000 });
  ok(run.status === 1 && run.stderr.includes(`--style is one of ${want.join(", ")}`), `look.mjs ${args.join(" ")} stops and lists the ids`);
}
process.exit(bad ? 1 : 0);
