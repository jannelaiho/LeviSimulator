// Node unit checks for src/sim/hop.ts (the big map's teleport to a hotspot): it is refused for every reason the
import fs from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export * from "./src/sim/hop.ts"; export { hotelStartBlock } from "./src/sim/hotelStart.ts"; export { applyCommand } from "./src/sim/commands.ts"; export { driveOf } from "./src/sim/vehicle.ts"; export { setCarried } from "./src/sim/stolenSkis.ts"; export { hopSpots, hotspotById } from "./src/sim/hopSpots.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { newState, hopBlock, hopWait, hopStart, HOP_BLOCK_TEXT, HOP_COOLDOWN, hotelStartBlock, applyCommand, driveOf, setCarried, hopSpots, hotspotById } = M;

const features = JSON.parse(fs.readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const W = { features, heightAt: () => 12, pisteAt: () => null, isOnRoad: () => false, collide: () => false, normalAt: (x, z, o) => o, liftPath: () => null };

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const st = (edit = () => {}) => {
  const s = newState(900, 400, 7);
  s.time = 600;
  edit(s);
  return s;
};

ok(hopBlock(st()) === null, "on foot, nothing going on: the teleport may go");
ok(hopBlock(st((s) => (s.player.mode = "ski"))) === null, "on skis: allowed");

const wanted = st((s) => {
  s.wanted = { phase: "chase", level: 1, unseen: 0, lx: 0, lz: 0, t: 1, reason: "", driveHeat: 0, msgCd: 0, liftMsg: false, handoff: null, arrests: 0 };
});
ok(hopBlock(wanted) === "wanted", "chased by the poliisi: refused");
ok(hopBlock(st((s) => (s.player.mode = "drive"))) === "vehicle", "driving: refused");
ok(hopBlock(st((s) => (s.player.mode = "lift"))) === "vehicle", "on a lift: refused");
ok(hopBlock(st((s) => setCarried(s, { itemId: 5, label: "Fizzer pair" }))) === null, "carrying stolen skis: allowed");
ok(hopBlock(st((s) => (driveOf(s).skis = { itemId: 6, label: "Atomik pair" }))) === null, "wearing stolen skis: allowed");
ok(hopBlock(st((s) => (driveOf(s).chaser = { x: 0, z: 0, t: 1, itemId: 5, shout: "" }))) === "chased", "the skis' owner chasing you: refused");
ok(hopBlock(st((s) => (s.ice = { swim: { t: 4 }, rescue: null }))) === "ice", "in an ice hole: refused");
ok(
  hopBlock(
    st((s) => {
      s.coat = { at: "v3", name: "Club", ticket: 12, day: 1, chill: 0, sweat: 0, warned: false, was: null, stage: 0, cd: 0 };
      s.player.mode = "inside";
      s.interior = { id: "v3" };
    }),
  ) === "coat",
  "inside the venue holding your jacket: refused",
);
ok(hopBlock(st((s) => (s.player.mode = "crashed"))) === "down", "crashed: refused, and the card says you are down");
ok(hopBlock(st((s) => (s.brawl = { ...(s.brawl ?? {}), heat: 0, putka: { applied: true } }))) === "putka", "in the putka: refused");
ok(hopBlock(st((s) => (s.shotski = { run: { t: 1 }, seq: 0, nearT: 0, near: false }))) === "shotski", "mid shot-ski: refused");

const brawl = (extra) => (s) => (s.brawl = { ...(s.brawl ?? {}), heat: 0, downT: 0, ...extra });
ok(hopBlock(st(brawl({ downT: 2.5, downTotal: 3 }))) === "down", "knocked down in a fight (still on foot): refused");
const carried = st((s) => {
  s.player.mode = "inside";
  s.interior = { id: "v3" };
  brawl({ eject: { id: "v3", t: 1, why: "for throwing punches" } })(s);
});
ok(hopBlock(carried) === "carried", "carried out by the bouncer: refused");
applyCommand(carried, { type: "hop", id: "summit" }, W);
ok(carried.brawl.eject && carried.interior?.id === "v3", "and a hop sent anyway leaves the carry-out (and its ban) as it was");
ok(hopBlock(st(brawl({ swing: { kind: "punch", t: 0.1, dur: 0.4, hitAt: 0.2, miss: false, fell: false } }))) === "fight", "mid-swing: refused");
ok(hopBlock(st(brawl({ dodge: { t: 0.1, dx: 1, dz: 0 } }))) === "fight", "mid-dodge: refused");
const bust = st((s) => {
  s.wanted = {
    phase: "idle",
    level: 0,
    unseen: 0,
    lx: 0,
    lz: 0,
    t: 1,
    reason: "",
    driveHeat: 0,
    msgCd: 0,
    liftMsg: false,
    handoff: null,
    arrests: 0,
    bust: { stage: "cuff", t: 1, tx: null, tz: null },
  };
});
ok(hopBlock(bust) === "wanted", "being cuffed and booked: refused");
ok(hopBlock(st((s) => (s.player.fall = { t: 0.3 }))) === "down", "falling or sliding after a fall: refused");
ok(hopBlock(st((s) => (s.player.liftDrop = { t: 0.2 }))) === "air", "dropping off a lift: refused (the landing would be skipped)");
ok(hopBlock(st((s) => (s.player.grounded = false))) === "air", "in mid-air: refused");
ok(
  hopBlock(
    st((s) => {
      s.player.grounded = false;
      s.player.trick = { t: 0.1 };
    }),
  ) === "air",
  "mid-trick: refused",
);
ok(hopBlock(st((s) => (s.player.trick = { t: 0.1 }))) === null, "a trick left over on the ground: allowed (it is not a jump in progress)");
ok(
  hopBlock(
    st((s) => {
      s.player.mode = "inside";
      s.interior = { id: "v7" };
      s.player.grounded = false;
    }),
  ) === null,
  "indoors the airborne flag means nothing: allowed (the door is outside)",
);
ok(hopBlock(st((s) => (s.player.bench = { id: "b1", seat: 0 }))) === "seated", "sitting on a bench: refused");
ok(hopBlock(st((s) => (s.player.pee = { t: 1 }))) === "busy", "mid-pee: refused");

const hotelCases = [wanted, st((s) => (s.player.mode = "drive")), st((s) => (s.player.mode = "crashed")), st((s) => (driveOf(s).ride = { host: 3 }))];
ok(
  hotelCases.every((s) => hotelStartBlock(s) !== null && hopBlock(s) !== null),
  "whatever stops the hotel start stops the teleport",
);

ok(hopBlock(st((s) => (s.blackout = { t: 1, applied: false }))) === "busy", "mid-blackout: refused");
ok(
  hopBlock(st((s) => (s.happenings = { v: 1, done: [], kinds: [], ach: [], run: { id: "s", t: 3, next: 2, missed: 0, still: 0 } }))) === "race",
  "in a slalom run: refused",
);
ok(hopBlock(st((s) => (s.happenings = { v: 1, done: [], kinds: [], ach: [], sled: { done: false } }))) === "race", "in a sled derby heat: refused");
ok(hopBlock(st((s) => (s.happenings = { v: 1, done: [], kinds: [], ach: [], sled: { done: true } }))) === null, "after the heat is over: allowed");
ok(hopBlock(st((s) => (s.happenings = { v: 1, done: [], kinds: [], ach: [], air: { phase: "ready" } }))) === "race", "on the big-air in-run: refused");
ok(hopBlock(st((s) => (s.happenings = { v: 1, done: [], kinds: [], ach: [], air: { phase: "result" } }))) === null, "waiting on the result: allowed");
ok(hopBlock(st((s) => (s.xc = { race: { t: 4 } }))) === "race", "on a cross-country time trial: refused");
ok(
  Object.keys(HOP_BLOCK_TEXT).every((k) => HOP_BLOCK_TEXT[k].length > 0),
  "every refusal has a reason for the card",
);

const c = st((s) => (s.cooldown.hop = s.time - 5));
ok(hopBlock(c) === "cooldown" && hopWait(c) === HOP_COOLDOWN - 5, `recharging: ${HOP_COOLDOWN - 5} seconds to go`);
ok(HOP_COOLDOWN === 7.5, "free, and 15 seconds to recharge");
ok(hopBlock(st((s) => (s.cooldown.hop = s.time - HOP_COOLDOWN))) === null, "ready again once it has recharged");
ok(hopWait(st((s) => (s.cooldown.hop = s.time + 500))) === 0, "a clock that went back (a new world clock) does not lock it");

const hotel = hotspotById(W, "hotel");
ok(
  hopSpots(W).length >= 10 && hopSpots(W).length <= 20 && !!hotel,
  `the sim holds the list (${hopSpots(W)
    .map((h) => h.id)
    .join(", ")})`,
);
const s = st((q) => (q.stats.money = 50));
applyCommand(s, { type: "hop", id: "hotel" }, W);
ok(s.player.x === hotel.x && s.player.z === hotel.z && s.player.y === 12, "allowed: the player is put down at the hotspot");
ok(s.stats.money === 50, "it costs nothing");
ok(s.cooldown.hop === s.time && hopBlock(s) === "cooldown", "and starts the recharge");
const n = s.events.length;
applyCommand(s, { type: "hop", id: "summit" }, W);
ok(s.player.x === hotel.x && s.events.length === n + 1 && /recharging/.test(s.events[n].text), "a second one straight away is refused, with the reason");
const r = st((q) => (q.player.mode = "lift"));
applyCommand(r, { type: "hop", id: "summit" }, W);
ok(r.player.x === 900 && r.player.mode === "lift" && r.cooldown.hop === undefined, "refused on a lift: nothing moves and no recharge starts");
const u = st();
applyCommand(u, { type: "hop", id: "anywhere-i-like" }, W);
ok(u.player.x === 900 && u.cooldown.hop === undefined && u.events.length === 0, "an id that is no hotspot goes nowhere: no free x/z teleport");
const car = st((q) => (driveOf(q).vehicles = [{ id: 1, x: hotel.x, z: hotel.z }]));
applyCommand(car, { type: "hop", id: "hotel" }, W);
ok(Math.hypot(car.player.x - hotel.x, car.player.z - hotel.z) >= 3.2, "a car parked on the spot: you land beside it, not inside it");
const t = st();
applyCommand(t, { type: "teleport", x: 5, z: 6 }, W);
ok(t.player.x === 5 && t.cooldown.hop === undefined, "the debug teleport is untouched: no refusal, no recharge");
const mid = st((q) => {
  q.player.grounded = false;
  q.player.trick = { flip: 1, spin: 0, fv: 0, sv: 0, armF: true, armR: true };
});
applyCommand(mid, { type: "teleport", x: 5, z: 6 }, W);
ok(
  mid.player.grounded && mid.player.trick === null && hopBlock(mid) === null,
  "teleported mid-jump: set down with no trick left over, so a teleport is not refused as in the air",
);
for (const [id, lift] of [
  ["glacier", "lift1101784316"],
  ["rakka", "lift23480539"],
  ["sixtop", "lift23480526"],
  ["suntop", "lift23480533"],
]) {
  const h = hotspotById(W, id);
  const pts = features.lifts.find((l) => l.id === lift).points;
  const top = pts[pts.length - 1],
    bottom = pts[0];
  const down = (bottom[0] - top[0]) * -Math.sin(h?.yaw ?? NaN) + (bottom[1] - top[1]) * -Math.cos(h?.yaw ?? NaN);
  ok(!!h && h.x === top[0] && h.z === top[1] && down > 0, `${id}: at the top of ${lift}, facing down the slope`);
}
for (const [id, piste] of [
  ["southpark", "piste23490796"],
  ["slope13", "piste33513170"],
  ["slope7b", "piste23490817"],
  ["slope8", "piste854933534"],
]) {
  const h = hotspotById(W, id);
  const pts = features.pistes.find((p) => p.id === piste).points;
  const start = pts[0],
    next = pts[Math.min(3, pts.length - 1)];
  const down = (next[0] - start[0]) * -Math.sin(h?.yaw ?? NaN) + (next[1] - start[1]) * -Math.cos(h?.yaw ?? NaN);
  ok(!!h && Math.hypot(h.x - start[0], h.z - start[1]) < 25 && down > 0, `${id}: at the top of ${piste}, facing down the slope`);
}
{
  const h = hotspotById(W, "worldcup");
  const pts = features.pistes.find((p) => p.id === "piste1222956566").points;
  const start = pts[0],
    end = pts[pts.length - 1];
  const down = (end[0] - start[0]) * -Math.sin(h?.yaw ?? NaN) + (end[1] - start[1]) * -Math.cos(h?.yaw ?? NaN);
  ok(!!h && Math.hypot(h.x - start[0], h.z - start[1]) < 25 && down > 0, "worldcup: at the start of Levi Black, facing down the slope");
  const t = hotspotById(W, "tuikku");
  const door = features.venues.find((v) => v.name === "Tuikkuu").door;
  ok(!!t && Math.hypot(t.x - door[0], t.z - door[1]) < 25, "tuikku: by the fell restaurant's door");
}
const ids = hopSpots(W).map((h) => h.id);
ok(new Set(ids).size === ids.length, "hotspot ids are unique");
const top = st();
applyCommand(top, { type: "hop", id: "suntop" }, W);
ok(top.player.yaw === hotspotById(W, "suntop").yaw, "a slope-top teleport leaves you facing down the slope");
ok(hopStart(st()) === true, "hopStart says go when nothing stops it");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
