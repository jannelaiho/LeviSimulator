import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { bumpReaction } from "./src/npc/bumpReaction.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { bumpReaction } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const kinds = ["person", "kid", "bouncer", "patrol", "deer"];
let bad = 0;
for (const kind of kinds) {
  const body = { x: 0, y: 0, z: 0, yaw: 0, r: 0.4, h: 1.7, role: "local", kind, fight: null, drunk: 1 };
  const ok = bumpReaction(body) === "flee";
  console.log(`${ok ? "PASS" : "FAIL"} ${kind} bump reaction stays non-aggressive`);
  if (!ok) bad++;
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
