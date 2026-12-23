import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { applyDriveCommand, driveOf, tickDrive, makeVehicle } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const flat = { heightAt: () => 0, collide: () => false, isOnRoad: () => false, features: { spawns: [] } };
const still = { fwd: 0, turn: 0, strafe: 0, jump: false, run: false };
const start = () => {
  const s = g.newState();
  s.player.mode = "walk";
  s.player.x = s.player.z = 0;
  g.driveOf(s).seeded = true;
  return s;
};
const tick = (s) => g.tickDrive(s, still, flat, 0.05);
const at = (s, x) => {
  s.player.mode = "walk";
  s.player.x = x;
  s.player.z = 0;
  tick(s);
};
const hijack = (s, x) => {
  at(s, x);
  g.applyDriveCommand(s, { a: "enterNpc", kind: "car", x, z: 0, yaw: 0, color: "#b02a2a" }, flat);
  const id = g.driveOf(s).current;
  s.player.mode = "walk";
  tick(s);
  return id;
};
const ids = (s) => g.driveOf(s).vehicles.map((v) => v.id);

{
  const s = start();
  const taken = Array.from({ length: 30 }, (_, i) => hijack(s, i * 500));
  ok(new Set(taken).size === 30 && taken.every((id) => id >= 0), "thirty cars were taken");
  ok(ids(s).join() === taken.slice(-8).join(), `the last eight stay (${ids(s).length})`);
}
{
  const s = start();
  const first = Array.from({ length: 8 }, (_, i) => hijack(s, i * 500));
  at(s, 0);
  g.applyDriveCommand(s, { a: "enterOwn", id: first[0] }, flat);
  ok(g.driveOf(s).current === first[0], "the first car is driven again");
  at(s, 0);
  hijack(s, 9000);
  ok(ids(s).includes(first[0]) && !ids(s).includes(first[1]), "the car driven longest ago goes, not the one taken first");
}
{
  const s = start();
  const near = Array.from({ length: 12 }, (_, i) => hijack(s, i * 10));
  ok(
    near.every((id) => ids(s).includes(id)),
    "none goes while the player is near",
  );
}
{
  const s = start();
  const d = g.driveOf(s);
  const keep = [
    Object.assign(g.makeVehicle(s, "car", 0, 0, 0, "#ffffff", flat, 77), { entered: true }),
    Object.assign(g.makeVehicle(s, "snowmobile", 0, 0, 0, "#ffffff", flat), { entered: true, own: true }),
    Object.assign(g.makeVehicle(s, "car", 0, 0, 0, "#ffffff", flat), { entered: true, leftBy: { key: "2:1", said: "" } }),
    Object.assign(g.makeVehicle(s, "snowcat", 0, 0, 0, "#ffffff", flat), { entered: true, fixture: true }),
    g.makeVehicle(s, "snowcat", 0, 0, 0, "#ffffff", flat),
  ].map((v) => v.id);
  for (let i = 0; i < 12; i++) hijack(s, 5000 + i * 500);
  ok(
    keep.every((id) => ids(s).includes(id)) && d.vehicles.length === keep.length + 8,
    "a parked car, my own snowmobile, a friend's car, the village's groomer and an untouched one stay",
  );
}
{
  const s = start();
  const towed = hijack(s, 0);
  g.driveOf(s).tow = { id: towed, t: 25, fee: 109 };
  for (let i = 1; i <= 9; i++) hijack(s, i * 500);
  ok(ids(s).includes(towed) && g.driveOf(s).tow, "a car the tow truck is coming for stays");
  g.driveOf(s).tow = null;
  tick(s);
  ok(!ids(s).includes(towed), "and goes once the truck is done with it");
}
for (const [mark, name] of [
  [{ impounded: true }, "an impounded car"],
  [{ flip: { roll: 1, pitch: 0, vr: 0, vp: 0, rest: false, push: 0, q: 0 } }, "a tumbling car"],
]) {
  const s = start();
  const d = g.driveOf(s);
  for (let i = 0; i < 9; i++) Object.assign(g.makeVehicle(s, "car", 300, 0, 0, "#ffffff", flat), { entered: true });
  Object.assign(d.vehicles[0], mark);
  d.vehicles[1].x = d.vehicles[0].x = 450;
  const [marked, plain] = ids(s);
  hijack(s, 0);
  ok(ids(s).includes(marked) && !ids(s).includes(plain), `${name} is left alone`);
}
process.exit(bad ? 1 : 0);
