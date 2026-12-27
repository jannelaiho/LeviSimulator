import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs({ noisyPixels: true });
const M = await bundleWorld(`
export { untouched } from "./src/drive/untouched.ts";
export { DriveSystem } from "./src/drive/index.ts";
export { quality } from "./src/render/quality.ts";
export { propsRegistry } from "./src/world/propsRegistry.ts";
export { applyDriveCommand, driveOf } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { q, props } = buildWorld(M);
M.propsRegistry.current = props;
const homes = props.takeables();
const flat = { heightAt: () => 7, features: { spawns: [], lakes: [] } };

function woken(kind) {
  const it = homes.find((t) => t.kind === kind && t.x < 1e4);
  const s = M.newState();
  const d = M.driveOf(s);
  d.seeded = true;
  Object.assign(s.player, { x: it.x + 5, z: it.z });
  M.applyDriveCommand(s, { a: "wakeProp", propId: it.id, kind, x: it.x, z: it.z, yaw: it.yaw + Math.PI, color: it.color }, flat);
  return { d, it, v: d.vehicles.find((v) => v.propId === it.id) };
}

for (const kind of ["car", "van", "pickup", "snowmobile"]) {
  const { d, it, v } = woken(kind);
  ok(v && M.untouched(v, d, homes[it.id]), `a ${kind} that was only driven past stands as it was parked`);
}

const changes = {
  pushed: (v) => (v.x += 0.1),
  turned: (v) => (v.yaw += 0.05),
  "still moving": (v) => (v.loose = true),
  "rolling away": (v) => (v.speed = 0.5),
  "on its roof": (v) => (v.flip = { roll: 3, pitch: 0, rest: true }),
  damaged: (v) => (v.damage = 3),
  dented: (v) => (v.dent = [0, 0.2, 0, 0]),
  "without a bumper": (v) => (v.bumper = [1, 0]),
  "with a cracked window": (v) => (v.cracked = true),
  "blinking its alarm": (v) => (v.alarm = 4),
  "sunk into the snow": (v) => (v.sink = 0.1),
  "brushed clean": (v) => (v.snow = 0.1),
  "with a scraped window": (v) => (v.screen = 0),
  "one somebody has sat in": (v) => (v.entered = true),
  "the one I drive": (v, d) => (d.current = v.id),
  "the one I brush": (v, d) => (d.brushing = v.id),
};
for (const [what, change] of Object.entries(changes)) {
  const { d, it, v } = woken("car");
  change(v, d);
  ok(!M.untouched(v, d, homes[it.id]), `not so a car ${what}`);
}
{
  const { d, it, v } = woken("car");
  Object.assign(v, { snow: 1, screen: 1, dent: [0, 0, 0, 0], bumper: [0, 0], damage: 0, yaw: v.yaw - 2 * Math.PI });
  ok(M.untouched(v, d, homes[it.id]), "more snow and a whole turn make no difference");
  ok(!M.untouched(v, d, undefined), "a car with no place of its own is never one");
}

{
  const { d, it, v } = woken("car");
  const rec = props.takeRecs[it.id];
  const mesh = props.meshOf.get(rec.b);
  const low = () => mesh.geometry.getAttribute("position").getY(rec.v0 + 1);
  const solid = () => q.obstacleAt(rec.obs).hw > 0;
  const drive = Object.assign(Object.create(M.DriveSystem.prototype), {
    hidden: new Set(),
    hiddenNext: new Set(),
    asParked: new Set(),
    netTaken: new Set(),
    heardAway: new Set(),
    models: new Map(),
    remoteCars: { zoom: 1 },
    d: { camera: { position: { x: it.x + 150, y: 0, z: it.z } } },
  });
  const eye = drive.d.camera.position;
  props.setTakeableHidden(it.id, true);
  props.setTakeableHidden(it.id, false);
  const y = low();
  ok(solid(), "a parked car is solid");
  const sync = () => (drive.syncTakeables(d), [low() === y, solid()].join());
  ok(sync() === "true,false", "made loose it stays in the far picture, and only the loose car is solid");
  eye.x = it.x + 10;
  ok(sync() === "false,false", "close by the loose car is drawn itself");
  const { tier } = M.quality;
  for (const [t, far] of Object.entries({ low: 62, medium: 62, high: 92 })) {
    M.quality.tier = t;
    eye.x = it.x + far;
    ok(sync() === "false,false", `and stays so ${far} m away on ${t}`);
  }
  M.quality.tier = tier;
  eye.x = it.x + 150;
  ok(sync() === "true,false", "until it is far away again");
  const swung = { doors: { moving: true } };
  drive.models.set(v.id, swung);
  ok(sync() === "false,false", "a door that opens takes it out of the village's mesh");
  swung.doors.moving = false;
  ok(sync() === "true,false", "and it is back when the door is shut");
  v.x += 1;
  ok(sync() === "false,false", "pushed, it leaves the village's mesh");
  v.x -= 1;
  drive.netTaken.add(it.id);
  ok(sync() === "false,false", "so it does when a friend drives it");
  drive.netTaken.clear();
  ok(sync() === "true,false", "and it is back when the friend has not moved it");
  d.taken = [];
  d.vehicles.splice(d.vehicles.indexOf(v), 1);
  ok(sync() === "true,true", "a car given back stands there again, solid as before");
  drive.heardAway.add(it.id);
  ok(
    sync() === "false,false" && drive.isTaken(d, it.id),
    "a car heard to stand elsewhere is not drawn at home, is not solid there and cannot be got into there",
  );
  drive.heardAway.clear();
  ok(sync() === "true,true" && !drive.isTaken(d, it.id), "and is back when it is heard at home again");
}

process.exit(bad ? 1 : 0);
