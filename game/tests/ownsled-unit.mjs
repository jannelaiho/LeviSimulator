import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld, buildWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export * from "./src/ownsled/rules.ts";
export * from "./src/ownsled/paints.ts";
export * from "./src/ownsled/spot.ts";
export * from "./src/ownsled/share.ts";
export { standClear } from "./src/ownsled/parked.ts";
export { ownersKit } from "./src/ownsled/kit.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { CABINS, BUY_PRICE } from "./src/cabins/catalogue.ts";
export { drawnDoor } from "./src/cabins/door.ts";
export { validQuest } from "./src/net/protocol.ts";
export { applyDriveCommand, driveOf, currentVehicle } from "./src/sim/vehicle.ts";
export { newState, serialize, deserialize, day } from "./src/sim/state.ts";
export { Color } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const flat = { heightAt: () => 0, collide: () => false, isOnRoad: () => false, features: { spawns: [] } };
const HOME = { x: 0, z: 0, yaw: 0 };
const OTHER = { x: 300, z: 0, yaw: 1 };
const spotOf = (c) => (c === "cabin1" ? HOME : c === "cabin2" ? OTHER : null);
const fresh = (money = 10000) => {
  const s = g.newState();
  s.stats.money = money;
  s.player.mode = "walk";
  s.player.x = s.player.z = 0;
  return s;
};
const owner = () => {
  const s = fresh();
  g.buySled(s, "cabin1", 1, HOME, flat);
  return s;
};
const tomorrow = (s) => {
  s.time += 1440;
};
const away = (s) => {
  s.player.x = 5000;
};

{
  const s = fresh(g.SLED_PRICE - 1);
  ok(g.buySled(s, "cabin1", 0, HOME, flat).why === "money" && s.stats.money === g.SLED_PRICE - 1 && !g.sledOf(s), "too little money buys nothing");
  s.stats.money = g.SLED_PRICE + 5;
  ok(
    g.buySled(s, "cabin1", 9, HOME, flat).why === "unknown" && g.buySled(s, "nowhere", 0, HOME, flat).why === "unknown",
    "an unknown paint or cabin is refused",
  );
  ok(g.buySled(s, "cabin1", 0, HOME, flat).ok && s.stats.money === 5, "buying takes the price once");
  s.stats.money = 99999;
  ok(g.buySled(s, "cabin1", 1, HOME, flat).why === "owned" && s.stats.money === 99999, "a second one is not sold");
  ok(g.SLED_PRICE > 2 * g.BUY_PRICE, "it is the dearest thing in the village");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  ok(v.kind === "snowmobile" && v.color === g.SLED_PAINTS[1].hex && g.standsAt(s, HOME), "the new sled stands on its place in the chosen paint");
  g.applyDriveCommand(s, { a: "enterOwn", id: v.id }, flat);
  ok(s.player.mode === "drive" && g.currentVehicle(s) === v, "the owner can ride it");
  ok(g.driveOf(s).heat === 0 && !v.stolen, "riding your own sled is no theft");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  v.x = 900;
  away(s);
  g.keepSled(s, spotOf, flat);
  ok(v.x === 900, "a sled left somewhere stays there the same day");
  tomorrow(s);
  s.player.x = 900;
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "it does not vanish while the player looks at it");
  s.player.x = 20;
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "nor appear in front of the player");
  away(s);
  ok(g.keepSled(s, spotOf, flat) && g.standsAt(s, HOME), "the next day it is back at the cabin");
  ok(g.driveOf(s).vehicles.filter((q) => q.own).length === 1, "there is only one of it");
}
{
  const s = owner();
  const v = g.ownVehicle(s);
  g.driveOf(s).current = v.id;
  v.x = 900;
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  g.driveOf(s).current = -1;
  away(s);
  g.keepSled(s, spotOf, flat);
  ok(g.ownVehicle(s).x === 900, "a sled ridden past midnight counts as used today");
}
for (const [what, lose] of [
  ["sunk", (s) => (g.driveOf(s).vehicles = [])],
  ["impounded", (s) => (g.ownVehicle(s).impounded = true)],
]) {
  const s = owner();
  lose(s);
  away(s);
  s.events = [];
  g.keepSled(s, spotOf, flat);
  g.keepSled(s, spotOf, flat);
  ok(g.sledOf(s).gone && s.events.length === 1, `${what}: the player is told once when it will be back`);
  ok(g.fetchPrice(s) === g.RESCUE_PRICE, `${what}: having it back at once costs more than a ride home`);
  tomorrow(s);
  g.keepSled(s, spotOf, flat);
  ok(g.standsAt(s, HOME) && !g.sledOf(s).gone && !g.ownVehicle(s).impounded, `${what}: it is back the next morning`);
}
{
  const s = owner();
  Object.assign(g.ownVehicle(s), { x: 900, damage: 80 });
  ok(g.fetchPrice(s) === g.RESCUE_PRICE, "a wreck costs the higher fee");
  g.ownVehicle(s).damage = 0;
  s.stats.money = 10;
  ok(g.fetchSled(s, "cabin1", HOME, flat).why === "money" && g.ownVehicle(s).x === 900, "without money nobody fetches it");
  s.stats.money = 100;
  ok(g.fetchSled(s, "cabin2", OTHER, flat).ok && g.standsAt(s, OTHER) && s.stats.money === 100 - g.FETCH_PRICE, "it can be brought to another cabin");
  ok(!g.fetchSled(s, "cabin2", OTHER, flat).ok && s.stats.money === 100 - g.FETCH_PRICE, "a sled that stands there is not paid for again");
  tomorrow(s);
  away(s);
  g.ownVehicle(s).x = 900;
  g.keepSled(s, spotOf, flat);
  ok(g.standsAt(s, OTHER), "and that cabin is its home from then on");
}
{
  const s = fresh();
  g.driveOf(s).vehicles.push({ id: 99, kind: "car", x: 1, z: 1 });
  ok(g.buySled(s, "cabin1", 0, HOME, flat).why === "blocked" && s.stats.money === 10000, "a car on the place blocks the delivery and takes no money");
}
{
  const s = owner();
  const back = g.deserialize(g.serialize(s));
  g.cleanSled(back);
  ok(g.sledOf(back).paint === 1 && g.standsAt(back, HOME), "the sled survives saving and loading");
  back.drive.vehicles.push({ ...g.ownVehicle(back), id: 77 });
  g.cleanSled(back);
  ok(back.drive.vehicles.filter((v) => v.own).length === 1, "a doubled sled in a save is thrown out");
  for (const junk of [{ v: 1, paint: 44, cabin: "cabin1", day: 1 }, { v: 1, paint: 0, cabin: "x", day: 1 }, { v: 1, paint: 0, cabin: "cabin1" }, 7, null]) {
    const q = owner();
    q.ownSled = junk;
    g.cleanSled(q);
    ok(!g.sledOf(q) && !g.ownVehicle(q), `a broken save field is dropped: ${JSON.stringify(junk)}`);
  }
  const old = fresh();
  delete old.drive;
  g.cleanSled(old);
  ok(!("ownSled" in old) && !old.drive, "a save from before the sled is left as it was");
}
{
  const p = { x: 123.45, z: -678.9, yaw: 7, paint: 2 };
  const wire = g.validQuest("prog", g.OWNSLED_QID, g.encodeSled(p));
  const d = g.decodeSled(wire?.data);
  ok(
    wire && Math.abs(d.x - p.x) < 0.01 && Math.abs(d.z - p.z) < 0.01 && Math.abs(Math.sin(d.yaw - p.yaw)) < 0.01 && d.paint === 2,
    "a parked place passes the server's check and comes back the same",
  );
  for (const junk of [null, [], [1, 2, 3], [1, 2, 3, 99], ["a", 2, 3, 0], [1e9, 0, 0, 0], [0, 0, 999, 0], [0.5, 0, 0, 0]])
    ok(g.decodeSled(junk) === null, `junk is refused: ${JSON.stringify(junk)}`);
  for (const q of g.SLED_PAINTS)
    ok(g.isSledPaint(`#${new g.Color(q.hex).getHex().toString(16).padStart(6, "0")}`), `${q.name} keeps its exact colour on the wire`);
}
{
  const sent = [];
  let open = true;
  const share = new g.SledShare(
    (op, data) => open && !!sent.push([op, ...data]),
    () => 0,
  );
  const here = { x: 1, z: 2, yaw: 0, paint: 0 };
  share.welcome();
  share.tick(null, 0);
  ok(sent.length === 1 && sent[0][0] === "join", "a player without a sled only asks for the others'");
  sent.length = 0;
  open = false;
  share.tick(here, 10);
  open = true;
  share.tick(here, 20);
  share.tick(here, 30);
  ok(sent.length === 1 && sent[0][0] === "prog", "a refused message is tried again, a sent one is not repeated");
  share.receive(5, "join", [], 1000);
  share.tick(here, 1100);
  ok(sent.length === 1, "a newcomer's question is answered after a moment");
  share.tick(here, 1400);
  share.tick(here, 1500);
  ok(sent.length === 2, "and answered once");
  share.tick(null, 1600);
  ok(sent.at(-1)[0] === "leave", "riding off takes the parked sled away");
  share.tick(here, 1700);
  sent.length = 0;
  share.welcome();
  share.tick(null, 1800);
  ok(sent.map((m) => m[0]).join() === "join,leave", "a sled ridden off during a dropout is taken away afterwards");
  share.receive(5, "prog", g.encodeSled(here), 0);
  share.receive(6, "prog", [1, 2], 0);
  ok(share.others.size === 1 && share.others.get(5).x === 1, "a friend's place is kept, a broken one is not");
  share.receive(6, "prog", g.encodeSled(here), 0);
  share.receive(6, "leave", [], 0);
  share.forget((id) => id !== 5);
  ok(share.others.size === 0, "it goes when the friend rides off or leaves");
}
{
  const p = { x: 0, z: 0, yaw: 0, paint: 0 };
  const taken = [{ x: 0, z: 0 }];
  const a = g.standClear(p, taken);
  const b = g.standClear(p, [...taken, a]);
  ok(Math.hypot(a.x, a.z) > 1.5 && Math.hypot(b.x - a.x, b.z - a.z) > 1.5, "sleds of friends who share a cabin stand side by side");
}
{
  const kit = g.ownersKit();
  const tris = (kit.body.getAttribute("position").count + kit.bar.getAttribute("position").count) / 3;
  console.log(`kit: ${tris} triangles`);
  ok(tris < 1600, "the owner's kit stays light");
  const meshes = (hex) => {
    let n = 0;
    g.makeVehicleModel("snowmobile", hex).root.traverse((o) => (n += o.isMesh ? 1 : 0));
    return n;
  };
  ok(meshes(g.SLED_PAINTS[0].hex) === meshes("#d12a2a") + 2, "only an own sled carries it");
}
{
  const { world, f, town } = buildWorld(g);
  const sp = f.spawns.find((q) => q.id === "village");
  for (const c of g.CABINS) {
    const b = f.buildings.find((q) => q.id === c.building);
    const d = g.drawnDoor(b.points, town.doors, (p, r) => world.collide(p, r));
    const at = d && g.findSledSpot(world, d.door, d.yaw);
    console.log(
      c.id,
      d?.door.map(Math.round),
      at && [at.x.toFixed(1), at.z.toFixed(1), at.yaw.toFixed(2)],
      sp && Math.round(Math.hypot(d.door[0] - sp.x, d.door[1] - sp.z)),
    );
    ok(!!at, `${c.name} has room for a sled`);
  }
}
console.log(bad ? `${bad} failed` : "ownsled ok");
process.exit(bad ? 1 : 0);
