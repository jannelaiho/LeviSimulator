import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export * from "./src/drive/leftCars.ts";
export { standLeftCars } from "./src/drive/leftCarStand.ts";
export { ParkedSync } from "./src/drive/parkedSync.ts";
export { propsRegistry } from "./src/world/props.ts";
export { validQuest, validParked } from "./src/net/protocol.ts";
export { applyDriveCommand, driveOf, makeVehicle, tickDrive, stepDrive } from "./src/sim/vehicle.ts";
export { isMoving } from "./src/sim/vehicleBase.ts";
export { newState } from "./src/sim/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const flat = {
  heightAt: () => 0,
  normalAt: (_x, _z, n) => Object.assign(n, { x: 0, y: 1, z: 0 }),
  collide: () => false,
  isOnRoad: () => true,
  pisteAt: () => null,
  venueNear: () => null,
  features: { spawns: [], lakes: [] },
};
const idle = { forward: 0, right: 0, strafe: 0 };
const DT = 1 / 60;

const player = (id) => {
  const s = g.newState();
  s.player.mode = "walk";
  s.player.x = s.player.z = 0;
  g.driveOf(s).seeded = true;
  return { id, s, d: g.driveOf(s) };
};
const drive = (p, v) => {
  Object.assign(p.s.player, { x: v.x + 1.8, z: v.z, mode: "walk" });
  g.applyDriveCommand(p.s, { a: "enterOwn", id: v.id }, flat);
};

{
  let now = 0;
  const room = [1, 2, 3].map(player);
  const online = new Set([1, 2, 3]);
  let sent = 0;
  const wrong = [];
  const connect = (p) => {
    p.cars = new g.LeftCars(
      (op, data) => {
        sent++;
        const q = g.validQuest(op, g.LEFTCAR_QID, JSON.parse(JSON.stringify(data)));
        if (!q || JSON.stringify(q.data) !== JSON.stringify(data)) wrong.push([op, data]);
        for (const o of room) {
          if (o === p || !online.has(o.id) || !o.cars) continue;
          const lost = o.cars.receive(p.id, o.id, q.op, q.data, now);
          if (lost !== null && lost !== o.d.current) o.d.vehicles = o.d.vehicles.filter((v) => v.id !== lost || v.propId >= 0);
        }
        return true;
      },
      () => 0,
    );
    p.cars.welcome();
  };
  const run = (n = 12) => {
    for (let i = 0; i < n; i++) {
      now += 400;
      for (const p of room) {
        if (!online.has(p.id) || !p.cars) continue;
        p.cars.forget((id) => online.has(id));
        g.standLeftCars(p.s, p.cars, flat);
        p.cars.tick(p.d.vehicles, p.d.current, now);
      }
    }
  };
  const [A, B, C] = room;
  connect(A);
  connect(B);
  const v = g.makeVehicle(A.s, "car", 10, 5, Math.PI, "#F4F6FB", flat);
  drive(A, v);
  run();
  ok(B.d.vehicles.length === 0, "a car somebody drives is not left standing");
  g.applyDriveCommand(A.s, { a: "exit" }, flat);
  v.damage = 41.4;
  v.dent = [0.31, 0, 1, 0.07];
  v.bumper = [2, 1];
  v.flip = { roll: Math.PI, pitch: 0, vr: 0, vp: 0, rest: true, push: 0, q: 0 };
  v.loose = true;
  run();
  const w = B.d.vehicles[0];
  ok(
    B.d.vehicles.length === 1 && w.kind === "car" && w.color === "#f4f6fb" && w.x === 10 && w.z === 5 && w.name === v.name,
    "the friend sees the car standing where the driver left it",
  );
  ok(
    w.damage === 41 && w.flip?.rest && Math.abs(w.flip.roll) > 3.1 && w.bumper.join() === "2,1" && Math.abs(w.dent[2] - 1) < 0.01,
    "it is the same wreck, on its roof",
  );
  const quiet = sent;
  run(30);
  ok(sent === quiet && B.d.vehicles.length === 1, "nothing more is sent while it stands there");

  online.add(3);
  connect(C);
  run();
  ok(C.d.vehicles.length === 1, "a player who comes in later sees it too");

  w.flip = null;
  v.flip = null;
  run();
  ok(!w.leftBy && w.entered, "a friend who turns it over has it from then on");
  ok(
    room.every((p) => p.d.vehicles.length === 1),
    "every player still has exactly one of it",
  );
  drive(B, w);
  run();
  ok(B.d.current === w.id && A.d.vehicles.length === 0 && C.d.vehicles.length === 0, "it is gone from its place when the friend drives it away");
  w.x = 60;
  B.s.player.x = 60;
  g.applyDriveCommand(B.s, { a: "exit" }, flat);
  run();
  ok(A.d.vehicles[0]?.x === 60 && C.d.vehicles[0]?.x === 60, "both others see it where the friend left it");
  A.s.player.x = 5000;
  run();
  ok(A.d.vehicles.length === 0, "it is not kept for a player far away");
  A.s.player.x = 0;
  run();
  ok(A.d.vehicles.length === 1, "and stands there again on the way back");
  online.delete(2);
  run();
  ok(A.d.vehicles.length === 0 && C.d.vehicles.length === 0, "it goes with the player who left it");
  online.add(2);
  const groomers = [A, C].map((p) => g.makeVehicle(p.s, "snowcat", 0, 0, 0, "#d22020", flat));
  drive(A, groomers[0]);
  groomers[0].x = 2;
  g.applyDriveCommand(A.s, { a: "exit" }, flat);
  run();
  ok(C.d.vehicles.length === 1 && C.d.vehicles[0].x === 2, "a groomer moved a little does not stand inside the untouched one of the friend");
  drive(A, groomers[0]);
  run();
  ok(C.d.vehicles.length === 1 && C.d.vehicles[0] === groomers[1], "the untouched one is back when the other has gone");
  ok(wrong.length === 0, `every message passes the server unchanged ${JSON.stringify(wrong[0] ?? "")}`);

  const D = player(9);
  const prop = g.makeVehicle(D.s, "car", 0, 0, 0, "#112233", flat, 77);
  const own = g.makeVehicle(D.s, "snowmobile", 9, 0, 0, "#112233", flat);
  prop.entered = own.entered = own.own = true;
  g.makeVehicle(D.s, "snowcat", 20, 0, 0, "#112233", flat);
  let said = 0;
  const cars = new g.LeftCars(() => ++said > 0);
  cars.tick(D.d.vehicles, -1, 0);
  ok(said === 0, "parked world cars, the own snowmobile and an untouched groomer are not reported");
}

{
  const good = [4, "car:f4f6fb", 100, 100, 0, 0, 0, "0:0:0"];
  ok(!!g.decodeLeft(2, good), "a good report is read");
  const broken = [
    [1, "tank:f4f6fb"],
    [1, "car:red"],
    [1, "constructor:f4f6fb"],
    [2, 1e9],
    [4, 999],
    [5, -1],
    [6, 65536],
    [7, "0:0"],
    [0, 0],
  ];
  ok(
    broken.every(([i, x]) => !g.decodeLeft(2, good.with(i, x))),
    "a broken report is refused",
  );
}

{
  const boxes = [];
  const takeables = [
    { id: 0, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" },
    { id: 1, kind: "kicksled", x: 8, z: 0, yaw: 0, color: "#ffffff" },
    { id: 2, kind: "mound", x: 16, z: 0, yaw: 0, color: "#ffffff" },
  ];
  g.propsRegistry.current = { takeables: () => takeables };
  const [A, B] = [1, 2].map((id) => {
    const p = player(id);
    const net = { client: { isOnline: true } };
    p.system = { netTaken: new Set(), queueDrive: (cmd) => g.applyDriveCommand(p.s, cmd, flat) };
    p.sync = new g.ParkedSync(net, flat, p.system);
    p.net = net;
    boxes.push(p);
    return p;
  });
  for (const p of boxes)
    p.net.sendParked = (w) => {
      for (const o of boxes) if (o !== p) o.net.onParked(p.id, g.validParked([...w]));
      return true;
    };
  const run = (sec = 3) => {
    for (let t = 0; t < sec; t += DT) for (const p of boxes) p.sync.update(p.s, DT);
  };
  const at = (p, prop) => p.d.vehicles.filter((v) => v.propId === prop);
  for (const t of takeables) {
    Object.assign(A.s.player, { x: t.x + 1.8, z: 0, mode: "walk" });
    g.applyDriveCommand(A.s, { a: "enterProp", propId: t.id, kind: t.kind === "mound" ? "car" : t.kind, x: t.x, z: 0, yaw: 0, color: t.color }, flat);
    run(1);
    const v = at(A, t.id)[0];
    v.x += 30;
    ok(at(B, t.id).length === 0 && B.system.netTaken.has(t.id), `${t.kind}: gone from its place while the friend drives it`);
    A.s.player.x = v.x;
    g.applyDriveCommand(A.s, { a: "exit" }, flat);
    run();
    ok(Math.abs(at(B, t.id)[0]?.x - v.x) < 0.02, `${t.kind}: stands where the friend got out`);
  }
  const theirs = at(B, 0)[0];
  drive(B, theirs);
  run(1);
  ok(at(A, 0).length === 0 && A.system.netTaken.has(0), "no ghost stays behind when a friend takes the car I drove before");
  theirs.x += 20;
  B.s.player.x = theirs.x;
  g.applyDriveCommand(B.s, { a: "exit" }, flat);
  run();
  ok(at(A, 0).length === 1 && Math.abs(at(A, 0)[0].x - theirs.x) < 0.02, "and I see it where the friend left it");
  g.propsRegistry.current = null;
}

{
  const p = player(1);
  const v = g.makeVehicle(p.s, "car", 0, 0, 0, "#112233", flat);
  Object.assign(v, { entered: true, air: true, y: 1.5, vx: 6, vz: 1, speed: 1 });
  p.s.player.x = 100;
  for (let i = 0; i < 600; i++) g.tickDrive(p.s, idle, flat, DT);
  ok(!v.air && !v.flip && !g.isMoving(v) && v.speed === 0, "a car whose driver jumped out in the air lands and comes to a stop");
}

{
  const p = player(1);
  const v = g.makeVehicle(p.s, "snowcat", 0, 0, 0, "#112233", flat);
  drive(p, v);
  for (let i = 0; i < 240; i++) g.stepDrive(p.s, { ...idle, forward: 1 }, flat, DT);
  const moving = v.speed;
  for (let i = 0; i < 180; i++) g.stepDrive(p.s, idle, flat, DT);
  ok(moving > 2 && Math.abs(v.speed) < 0.05, `the groomer stops when the driver lets go (${moving.toFixed(1)} to ${v.speed.toFixed(2)} m/s)`);
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
