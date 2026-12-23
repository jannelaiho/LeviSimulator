import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/hotelstay/model.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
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

check(m.startsFor("helicopter", undefined, true), "a helicopter arrival starts the errand");
check(!m.startsFor("helicopter", undefined, false), "a veteran save flying in does not get it");
check(m.startsFor("bus", undefined, true) && m.startsFor("taxi", undefined, true), "bus and taxi arrivals start it too");
check(
  m.begin("bus").step === "desk" && m.begin("helicopter").step === "ski" && m.begin().step === "ski",
  "bus and taxi start at the desk, a helicopter on the fell",
);
check(!m.startsFor("helicopter", { v: 1, step: "done" }, true), "it never starts twice");
const st = m.begin();
check(st.step === "ski" && m.active(st), "it begins on the walk down");
check(m.next(st, { inHotel: false, distToHotel: 900, inRoom: false }) === null, "far from the hotel nothing moves");
check(m.next(st, { inHotel: false, distToHotel: m.HOTEL_NEAR_M, inRoom: false }) === "desk", "reaching the hotel door moves to the desk");
check(m.next(st, { inHotel: true, distToHotel: 900, inRoom: false }) === "desk", "being inside the hotel does too");
check(!m.canCheckIn(st), "no check-in row before the hotel");
st.step = "desk";
check(m.canCheckIn(st) && !m.canOpenBasket(st, true), "at the desk only check-in is offered");
st.step = "room";
check(!m.canCheckIn(st) && !m.canOpenBasket(st, false) && m.canOpenBasket(st, true), "the basket opens only in the room after check-in");
st.step = "done";
check(!m.active(st) && !m.canOpenBasket(st, true), "done offers nothing");
check(m.inRoomBox(10, 0, 10) && !m.inRoomBox(14, 0, 10) && !m.inRoomBox(10, 3, 10), "the room box");
check(m.LINES.ski(true) !== m.LINES.ski(false), "the walk-down line depends on having skis");
const huts = [
  { x: 0, z: 0, name: "village" },
  { x: 920, z: 0, name: "far" },
  { x: 1023, z: 0, name: "top" },
];
check(m.hutNear(huts, 1000, 0)?.name === "top", "a player who lands without skis is sent to the nearest hut");
check(m.hutNear(huts, 400, 0) === null, "but not to one a long walk away");
const waiting = { v: 1, step: "room" };
check(m.remindOutside(waiting) === m.LINES.roomOutside, "a trip resumed after check-in is told of the room");
check(m.remindOutside(JSON.parse(JSON.stringify(waiting))) === null, "but not again on the next return");
const unchecked = { v: 1, step: "desk" };
check(m.remindOutside(unchecked) && m.remindOutside(unchecked) === m.LINES.deskOutside, "check-in is told of on every return");
check(m.remindOutside({ v: 1, step: "ski" }) === null, "the walk down has its own line");
if (failures) process.exit(1);
