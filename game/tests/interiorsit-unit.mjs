// Node unit checks for the sim's walk-in-venue commands: sit on a seat (and stand up), and leave by the door. The
// Tuikkuu E2E that covered them was deleted; this runs the same commands without a browser.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { applyCommand } from "./src/sim/commands.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { newState, applyCommand } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const room = { seats: [{ x: -7.5, z: -4.6, y: 0.47, yaw: 0, type: "chair" }], door: { x: 0, z: 8, yaw: 2.5 } };
const W = { interior: (id) => (id === "v22" ? room : null) };
const inside = () => {
  const s = newState(900, 400, 7);
  s.player.mode = "inside";
  s.player.venueId = "v22";
  s.interior = { id: "v22", x: -7.5, y: 0, z: -3.6, yaw: 0, seat: -1 };
  return s;
};

let s = inside();
applyCommand(s, { type: "sit", seat: 0 }, W);
ok(s.interior.seat === 0, "sit on a chair a step away seats you");
applyCommand(s, { type: "sit", seat: -1 }, W);
ok(s.interior.seat === -1, "sit -1 stands you up again");
s.interior.x = 5;
applyCommand(s, { type: "sit", seat: 0 }, W);
ok(s.interior.seat === -1, "a chair across the room does not seat you");
s = inside();
applyCommand(s, { type: "sit", seat: 3 }, W);
ok(s.interior.seat === -1, "a seat index the room does not have is ignored");

s = inside();
applyCommand(s, { type: "leave" }, W);
ok(s.interior === null && s.player.mode === "walk" && s.player.venueId === null, "leave puts you outside on foot");
ok(s.player.yaw === room.door.yaw, "leave turns you to face away from the door");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
