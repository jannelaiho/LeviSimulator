// Node unit checks for the Quests app's travel choice (src/quests/travel.ts): when a teleport is worth offering.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/quests/travel.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const spots = [
  { id: "a", name: "Village", x: 0, z: 0 },
  { id: "b", name: "Summit", x: 2000, z: 0 },
];
check(m.nearestHop({ x: 0, z: 0 }, { x: 1900, z: 0 }, spots)?.id === "b", "picks the hotspot nearest the place");
check(m.nearestHop({ x: 1850, z: 0 }, { x: 1900, z: 0 }, spots) === null, "none when you are already about as close");
check(m.nearestHop({ x: 0, z: 0 }, { x: 100, z: 0 }, spots) === null, "none when the hotspot saves less than the gain");
check(m.nearestHop({ x: 0, z: 0 }, { x: 100, z: 0 }, []) === null, "none with no hotspots");
process.exit(failures ? 1 : 0);
