import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { newState, serialize, deserialize, leaveUnknownRoom } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { newState, serialize, deserialize, leaveUnknownRoom } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const savedIn = (id) => {
  const s = newState(900, 400, 7);
  s.stats.money = 4321;
  s.player.mode = "inside";
  s.player.venueId = id;
  s.interior = { id, x: 1, y: 0, z: 2, yaw: 0, seat: -1 };
  return deserialize(serialize(s));
};
const known = (id) => id === "v12";

const kept = savedIn("v12");
leaveUnknownRoom(kept, known);
ok(serialize(kept) === serialize(savedIn("v12")), "a trip saved in a room of this version stays there");

const gone = savedIn("sauna-of-tomorrow");
leaveUnknownRoom(gone, known);
ok(!gone.interior && gone.player.mode === "walk" && gone.player.venueId === null, "a trip saved in a room this version lacks goes on outside, on foot");
ok(gone.player.x === 900 && gone.player.z === 400 && gone.stats.money === 4321, "at the same door and with the same money");

const outside = deserialize(serialize(newState(900, 400, 7)));
leaveUnknownRoom(outside, () => false);
ok(outside.player.mode === "walk" && outside.player.x === 900, "a trip saved outdoors is left alone");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
