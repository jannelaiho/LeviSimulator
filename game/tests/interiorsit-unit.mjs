import { build } from "./helpers/build.mjs";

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

const room = { seats: [{ x: -7.5, z: -4.6, y: 0.47, yaw: 0, type: "chair" }], door: { x: 0, z: 8, yaw: 2.5 }, collide: () => false, floorAt: () => 0 };
const W = { interior: (id) => (id === "v22" ? room : null), collide: () => false, heightAt: () => 0 };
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
const fromSeat = () => [s.interior.x + 7.5, s.interior.z + 4.6];
let [aside, back] = fromSeat();
ok(back < -0.5 && Math.abs(aside) < 0.01, "in front of the chair, not in it");
room.collide = (at) => at.z < -4.95;
applyCommand(s, { type: "sit", seat: 0 }, W);
Object.assign(s.interior, { x: -7.5, z: -4.6 });
applyCommand(s, { type: "sit", seat: -1 }, W);
[aside, back] = fromSeat();
ok(Math.abs(aside) >= 0.5 && back > -0.35, "at a table, beside the chair");
room.collide = () => true;
applyCommand(s, { type: "sit", seat: 0 }, W);
Object.assign(s.interior, { x: -7.5, z: -4.6 });
applyCommand(s, { type: "sit", seat: -1 }, W);
ok(s.interior.seat === -1 && Math.hypot(...fromSeat()) < 0.01, "with no room anywhere you still get up, where you sat");
room.collide = () => false;
s.interior.x = 5;
applyCommand(s, { type: "sit", seat: 0 }, W);
ok(s.interior.seat === -1, "a chair across the room does not seat you");
s = inside();
applyCommand(s, { type: "sit", seat: 3 }, W);
ok(s.interior.seat === -1, "a seat index the room does not have is ignored");

room.seats.push({ ...room.seats[0], x: -6.3 });
s = inside();
applyCommand(s, { type: "sit", seat: 0 }, W);
Object.assign(s.interior, { x: -7.5, z: -4.6 });
applyCommand(s, { type: "sit", seat: 1 }, W);
ok(s.interior.seat === 1 && Math.hypot(...fromSeat()) < 0.01, "moving to the next chair does not stand you up beside the first");

s = inside();
applyCommand(s, { type: "leave" }, W);
ok(s.interior === null && s.player.mode === "walk" && s.player.venueId === null, "leave puts you outside on foot");
ok(s.player.yaw === room.door.yaw, "leave turns you to face away from the door");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
