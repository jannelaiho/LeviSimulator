// A daily challenge listens for what the game says when a reindeer throws you off or you slide off (src/player/rideLines.ts).
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/player/rideLines.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const check = (ok, name) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) bad++;
};
check(m.metresRidden(m.slidOff(137)) === 137, "the length of a ride is read back from its message");
check(m.metresRidden("You slide off. The reindeer goes back to being a reindeer.") === null, "a short ride has no length");
check(
  m.THROWN.every((line) => m.metresRidden(line) === null),
  "being thrown off is not sliding off",
);
process.exit(bad ? 1 : 0);
