import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { DriveSystem } from "./src/drive/index.ts";
    export { InteriorSystem } from "./src/interiors/index.ts";
    export { BusLine } from "./src/bus/line.ts";
    export { HOTEL_ROOM_X, makeLayout } from "./src/interiors/layout.ts";
    export { ActionKeys, focusEKind, focusEStanding, isStanding, promptFor, registerAction } from "./src/player/actions.ts";
    export { raceActions } from "./src/events/raceActions.ts";
    export { needsConfirm } from "./src/player/actionKind.ts";
    export { newState } from "./src/sim/state.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const as = (Class, fields) => Object.assign(Object.create(Class.prototype), fields);

const s = M.newState(0, 0, 1);
const at = (target) => as(M.DriveSystem, { time: 1, lastTargetT: 1, lastTarget: target });
const parked = (v) => ({ t: "own", v: { kind: "car", name: "Lada", damage: 0, propId: 7, ...v } });
const prop = (kind, pkind = "car") => ({ t: "prop", kind, p: { id: "p1", kind: pkind } });
for (const [target, kind, what] of [
  [{ t: "taxi", fee: 20 }, "taxi", "the taxi you ordered"],
  [prop("car"), "theft", "a parked car"],
  [prop("snowmobile", "snowmobile"), "theft", "a parked snowmobile"],
  [{ t: "npc", kind: "car" }, "theft", "a car somebody drives"],
  [{ t: "steal", p: { id: "r1", kind: "skis" } }, "theft", "skis on a rack"],
  [prop("kicksled", "kicksled"), null, "a borrowed kick sled"],
  [prop("car", "mound"), "unearth", "a snowed-in car"],
  [{ t: "own", v: { kind: "car", name: "Lada", damage: 0 } }, null, "your own car"],
  [{ t: "own", v: { kind: "car", name: "Lada", damage: 0, snow: 1 } }, "danger", "your own car under snow"],
  [parked({ entered: true }), null, "a parked car you have driven"],
  [parked({ entered: true, snow: 1 }), "danger", "a parked car you have driven, under new snow"],
  [parked({}), "theft", "a parked car you only brushed off"],
  [parked({ snow: 0.5 }), "theft", "a parked car you brushed off half way"],
  [parked({ buried: true, snow: 1 }), "unearth", "a car you are digging out"],
  [parked({ flip: { rest: true } }), "unearth", "a parked car on its roof"],
  [parked({ kind: "kicksled" }), null, "a kick sled that was bumped into"],
  [null, null, "nothing"],
]) {
  const drive = at(target);
  ok(drive.eKind(s) === kind, `${what} is ${kind ?? "nothing special"}`);
}
for (const [target, label] of [
  [parked({}), "Steal the car"],
  [parked({ kind: "pickup" }), "Steal the car"],
  [parked({ kind: "snowmobile", snow: 0.5 }), "Steal the snowmobile anyway"],
  [parked({ damage: 100 }), "Steal the car (wrecked)"],
  [parked({ entered: true }), "Drive the Lada"],
  [parked({ buried: true, snow: 1 }), ""],
]) {
  const said = at(target).eLabel(s);
  ok(said === label, `E says "${label}" (${said})`);
}

const wheel = (v, ride) => {
  s.player.mode = "drive";
  s.drive = { v: 1, current: v ? 0 : -1, vehicles: v ? [{ id: 0, kind: "car", stuckT: 0, speed: 0, ...v }] : [], ride };
  const kind = at({ t: "exit" }).eKind(s);
  s.player.mode = "walk";
  s.drive = undefined;
  return kind;
};
ok(wheel({}) === "leave" && wheel({ speed: 12 }) === "bail" && wheel({ speed: -5 }) === "bail", "a driver leaves a slow car and bails out of a fast one");
ok(wheel({ stuckT: 3 }) === "danger" && wheel({ flip: { rest: true } }) === null, "abandoning a stuck car needs care, crawling out of a rolled one does not");
ok(wheel(null, { speed: 1 }) === "leave" && wheel(null, { speed: 9 }) === "bail", "a passenger does the same");
ok(
  ["theft", "bail", "danger"].every(M.needsConfirm) && ["taxi", "leave", null].every((k) => !M.needsConfirm(k)),
  "what cannot be undone asks for a held button on touch",
);

const giveUp = M.raceActions({ giveUpLabel: () => "anything", giveUp: () => {}, inSleigh: () => true });
ok(M.isStanding(giveUp[0], s) && !M.isStanding(giveUp[1], s) && !M.isStanding(null, s), "giving up a race stands on the prompt line, whatever its words");

const bus = (ride, door = -1) => as(M.BusLine, { ride, coaches: [{ door }] }).canGetOff();
ok(bus({ ci: 0, want: false }) && bus({ ci: 0, want: true }, 2), "getting off the bus stands");
ok(!bus({ ci: 0, want: true }) && !bus({ ci: -1, want: false }) && !bus(null), "staying on, or asking the driver to stop, does not");

const inside = (target) => as(M.InteriorSystem, { busy: false, target: () => target });
const room = (seat, target) => inside(target).standing({ interior: { id: "v1", seat } });
ok(room(-1, { kind: "point", p: { leaves: true } }), "the way out of the VIP gallery stands");
ok(
  inside({ kind: "point", p: { leaves: true } }).eKind({}) === "danger" && inside({ kind: "point", p: {} }).eKind({}) === null,
  "and needs a held button on touch",
);
ok(!room(-1, { kind: "point", p: {} }) && !room(-1, null) && !room(2, { kind: "stand" }), "other things in a room do not");
ok(room(2, null), "the reminder that a seated player can walk off stands");

const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const rooms = venues.map((v) => ({ v, points: M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: 200, own: /your hotel/i.test(v.name) }).points }));
const upstairs = (points) => points.filter((p) => p.kind === "lift" && p.to?.x === M.HOTEL_ROOM_X);
ok(
  rooms.some(({ v }) => v.kind === "hotel") && rooms.every(({ v, points }) => upstairs(points).length === (v.kind === "hotel" ? 1 : 0)),
  "each hotel has one lift up to the room, and no other place has one",
);
const waysOut = rooms.flatMap(({ points }) => points.filter((p) => p.leaves));
ok(waysOut.length > 0 && waysOut.every((p) => p.kind === "lift"), `the VIP galleries mark their way out (${waysOut.length})`);

{
  let near = true;
  let now = 5_000;
  performance.now = () => now;
  const off = M.registerAction({
    id: "test:car",
    priority: 500,
    label: () => (near ? "Steal it" : null),
    kind: () => (near ? "theft" : null),
    standing: () => near,
    run: () => {},
  });
  const seen = (ms) => {
    now += ms;
    return [M.promptFor("E", s).includes("Steal it"), M.focusEKind(), M.focusEStanding()].join();
  };
  globalThis.document ??= {};
  const { timeline } = document;
  Object.defineProperty(document, "timeline", {
    value: {
      get currentTime() {
        return now;
      },
    },
    configurable: true,
    writable: true,
  });
  seen(0);
  ok(seen(200) === "true,theft,true", "a prompt on show says what it is");
  near = false;
  let same = true;
  let held = 0;
  for (; held < 60; held++) {
    const shown = seen(16);
    if (shown.startsWith("false")) break;
    same &&= shown === "true,theft,true";
  }
  ok(
    held > 9 && held < 60 && same,
    `a prompt held on after its target is gone keeps its kind to the last frame, so a held button is not cut off (${held} frames)`,
  );
  ok(seen(500) === "false,,false", "and then both are gone");
  off();
  document.timeline = timeline;
}

const registered = (file, id) => {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const start = text.indexOf(`id: "${id}"`);
  const end = text.indexOf("id: ", start + 4);
  return start < 0 ? "" : text.slice(start, end < 0 ? undefined : end);
};
for (const [file, id, ...fields] of [
  ["src/player/liftExit.ts", "liftexit", "kind"],
  ["src/sledhill/index.ts", "sled:off", "kind", "standing"],
  ["src/player/reindeerRide.ts", "ride:off", "kind", "standing"],
  ["../places/levi/content/tours/index.ts", "tours:husky", "kind", "standing"],
  ["src/player/sit.ts", "sit:stand", "standing"],
  ["src/tow/index.ts", "tow:release", "standing"],
])
  ok(
    fields.every((f) => new RegExp(`\\b${f}: `).test(registered(file, id))),
    `${id} says its ${fields.join(" and ")}`,
  );

{
  const realNow = performance.now;
  let ms = 1e6;
  performance.now = () => ms;
  const keys = new M.ActionKeys([]);
  let done = "";
  let friendly = true;
  const offs = [
    M.registerAction({ id: "test:friendly", priority: 900, label: () => (friendly ? "Chat" : null), run: () => void ((friendly = false), (done = "chat")) }),
    M.registerAction({ id: "test:steal", priority: 800, label: () => "Steal it", kind: () => "theft", run: () => void (done = "steal") }),
  ];
  const tap = () => {
    done = "";
    ms += 400;
    keys.press("E", s);
    keys.release("E", s);
    return done;
  };
  const afterB = (target) => {
    friendly = true;
    const first = tap();
    at(target).onKey("KeyB", s, []);
    return `${first}, ${tap()}`;
  };
  s.player.mode = "walk";
  ok(afterB(parked({ snow: 1 })) === "chat, steal", "brushing a parked car with B, then getting in, does not wait");
  ok(afterB(parked({ buried: true, snow: 1 })) === "chat, steal", "nor does digging one out");
  ok(afterB(parked({ entered: true, snow: 1 })) === "chat, ", "brushing your own car does not free the theft of another");
  ok(afterB(parked({})) === "chat, " && afterB(null) === "chat, ", "nor does B with nothing to brush");
  for (const off of offs) off();
  performance.now = realNow;
}

process.exit(bad ? 1 : 0);
