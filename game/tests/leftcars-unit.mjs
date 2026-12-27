import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export * from "./src/drive/leftCars.ts";
export { standLeftCars } from "./src/drive/leftCarStand.ts";
export { ParkedSync } from "./src/drive/parkedSync.ts";
export { propsRegistry } from "./src/world/props.ts";
export { PK, validQuest, validParked } from "./src/net/protocol.ts";
export { applyDriveCommand, driveOf, makeVehicle, tickDrive, stepDrive } from "./src/sim/vehicle.ts";
export { isMoving, VEHICLE_SPECS } from "./src/sim/vehicleBase.ts";
export { newState } from "./src/sim/state.ts";
export { featureAnchor } from "./src/place/anchors.ts";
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
  const deaf = new Set();
  const connect = (p) => {
    p.cars = new g.LeftCars(
      (op, data) => {
        if (deaf.has(p.id)) return false;
        sent++;
        const q = g.validQuest(op, g.LEFTCAR_QID, JSON.parse(JSON.stringify(data)));
        if (!q || JSON.stringify(q.data) !== JSON.stringify(data)) wrong.push([op, data]);
        for (const o of room) {
          if (o === p || !online.has(o.id) || !o.cars) continue;
          o.cars.receive(p.id, o.id, q.op, q.data, now, o.d.current);
        }
        return true;
      },
      () => 0,
      (from, at) => {
        const car = "mine" in at ? p.d.vehicles.find((v) => v.id === at.mine) : at;
        return !car || Math.hypot(room[from - 1].s.player.x - car.x, room[from - 1].s.player.z - car.z) < 150;
      },
    );
    p.cars.welcome(false);
  };
  const run = (n = 12) => {
    for (let i = 0; i < n; i++) {
      now += 400;
      for (const p of room) {
        if (!online.has(p.id) || !p.cars) continue;
        p.cars.forget((id) => online.has(id), true);
        g.standLeftCars(p.s, p.cars, flat, now);
        p.cars.tick(p.d.vehicles, p.d.current, p.id, now);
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

  for (const p of room) {
    p.d.vehicles = [];
    p.d.current = -1;
    online.add(p.id);
    connect(p);
  }
  const each = (n) => room.every((p) => p.d.vehicles.length === n);
  const out = (p, x) => {
    const car = p.d.vehicles.find((o) => o.id === p.d.current);
    car.x = p.s.player.x = x;
    car.vx = car.vz = car.speed = 0;
    g.applyDriveCommand(p.s, { a: "exit" }, flat);
  };
  const fresh = (owner, x) => {
    for (const p of room) p.d.vehicles = [];
    run();
    drive(owner, g.makeVehicle(owner.s, "car", x, 5, 0, "#334455", flat));
    out(owner, x);
    run();
    for (const p of room) p.s.player.x = 0;
  };
  fresh(B, 20);
  for (const p of [A, C]) drive(p, p.d.vehicles[0]);
  run();
  out(C, 40);
  run();
  out(A, 30);
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 30), "two friends who take the same car at once end with one car, the lower id's");

  fresh(C, 20);
  for (const p of [A, C]) drive(p, p.d.vehicles[0]);
  run();
  out(A, 40);
  out(C, 30);
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 30), "an owner who gets in at the same moment as a friend keeps the car");

  fresh(A, 20);
  drive(C, C.d.vehicles[0]);
  g.standLeftCars(C.s, C.cars, flat, now);
  B.cars.receive(3, 2, "leave", [A.d.vehicles[0].id, 1], now, -1);
  drive(B, B.d.vehicles[0]);
  run();
  out(B, 50);
  out(C, 30);
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 30), "one who gets in just after hearing that it was taken does not keep a second one");

  fresh(A, 20);
  online.delete(1);
  drive(B, B.d.vehicles[0]);
  const held = B.cars.forget;
  B.cars.forget = C.cars.forget = () => {};
  run();
  out(B, 40);
  run();
  online.add(1);
  A.cars.welcome(true);
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 40), "an owner who was cut off while a friend took the car hears it on return");

  fresh(A, 20);
  deaf.add(2);
  drive(B, B.d.vehicles[0]);
  run(4);
  B.cars.welcome(true);
  run(4);
  deaf.delete(2);
  B.d.vehicles[0].x = B.s.player.x = 900;
  run();
  out(B, 900);
  for (const p of room) p.s.player.x = 900;
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 900), "a take whose message was refused is told after the connection comes back");
  B.cars.forget = C.cars.forget = held;

  fresh(A, 20);
  connect(C);
  g.standLeftCars(C.s, C.cars, flat, now);
  C.cars.tick(C.d.vehicles, -1, 3, now);
  now += 1000;
  drive(A, A.d.vehicles[0]);
  run();
  ok(B.d.vehicles.length === 0 && C.d.vehicles.length === 0, "getting in while a newcomer waits for the answer leaves no ghost");
  out(A, 20);
  run();

  A.d.vehicles[0].damage = 70;
  run();
  ok(B.d.vehicles[0].damage === 70 && !!B.d.vehicles[0].leftBy, "a car that is hit while it stands is brought up to date and stays the owner's");
  const nudged = B.d.vehicles[0];
  const older = { ...nudged, id: 9999, propId: 5, leftBy: undefined };
  B.d.vehicles.push(older);
  Object.assign(nudged, { loose: true, vx: 1, speed: 1 });
  run();
  ok(!nudged.leftBy && B.d.vehicles.at(-1) === nudged, "a friend's car I knock becomes the newest of mine");
  B.d.vehicles = B.d.vehicles.filter((v) => v !== older);
  ok(A.d.vehicles.length === 1, "it does not vanish for the others while it still slides");
  Object.assign(nudged, { loose: false, vx: 0, speed: 0, x: 22 });
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 22), "and stands where it came to rest");

  fresh(A, 20);
  const wanted = A.d.vehicles[0];
  drive(B, B.d.vehicles[0]);
  g.standLeftCars(B.s, B.cars, flat, now);
  B.cars.tick(B.d.vehicles, B.d.current, 2, now);
  drive(A, wanted);
  A.cars.receive(3, 1, "leave", [wanted.id, 1], now, wanted.id);
  run();
  out(A, 60);
  out(B, 30);
  run();
  ok(each(1) && room.every((p) => p.d.vehicles[0].x === 30), "an owner who has lost the car does not refuse it to the next one");

  const one = (x) => each(1) && room.every((p) => p.d.vehicles[0].x === x);
  const hold = (fn) => {
    const forget = room.map((p) => p.cars.forget);
    for (const p of room) p.cars.forget = () => {};
    fn();
    room.forEach((p, i) => (p.cars.forget = forget[i]));
  };
  const act = (p) => {
    g.standLeftCars(p.s, p.cars, flat, now);
    p.cars.tick(p.d.vehicles, p.d.current, p.id, now);
  };

  fresh(A, 20);
  drive(B, B.d.vehicles[0]);
  online.delete(1);
  act(B);
  online.add(1);
  A.d.vehicles[0].damage = 9;
  act(A);
  run();
  out(B, 40);
  run();
  ok(one(40), "a report of the owner's that crosses the claim leaves one car");

  fresh(A, 20);
  A.cars.welcome(true);
  A.cars.tick(A.d.vehicles, -1, 1, now);
  ok(!B.cars.others.size, "somebody back in the room has not told of their car yet");
  drive(B, B.d.vehicles[0]);
  act(B);
  run();
  out(B, 40);
  run();
  ok(one(40), "a car taken in that moment is claimed all the same");

  fresh(A, 20);
  drive(A, A.d.vehicles[0]);
  A.cars.receive(2, 1, "leave", [A.d.current, 1], now, A.d.current);
  run(3);
  out(A, 45);
  act(A);
  A.cars.receive(2, 1, "leave", [A.d.vehicles[0].id, 1], now, -1);
  run();
  ok(one(45), "a second claim sent before the owner's refusal was heard does not take the car");

  hold(() => {
    fresh(A, 20);
    drive(B, B.d.vehicles[0]);
    online.delete(1);
    run(4);
    drive(A, A.d.vehicles[0]);
    online.add(1);
    A.cars.welcome(true);
    online.delete(2);
    run(4);
    online.add(2);
    B.cars.welcome(true);
    run();
    out(B, 40);
    run();
    out(A, 30);
    run();
    ok(one(30), "a refusal that got lost with the connection is heard after it comes back");

    fresh(A, 20);
    drive(B, B.d.vehicles[0]);
    online.delete(1);
    run(4);
    drive(A, A.d.vehicles[0]);
    out(A, 50);
    online.add(1);
    A.cars.welcome(true);
    run();
    out(B, 40);
    run();
    ok(one(40), "an owner who moved the car while cut off leaves it to the friend who took it meanwhile");

    fresh(A, 20);
    online.delete(3);
    drive(C, C.d.vehicles[0]);
    g.standLeftCars(C.s, C.cars, flat, now);
    drive(B, B.d.vehicles[0]);
    run();
    online.add(3);
    C.cars.welcome(true);
    run();
    out(C, 60);
    out(B, 40);
    run();
    ok(one(40), "one who took it out of touch hears that somebody else has it");
  });

  fresh(A, 20);
  online.delete(1);
  drive(B, B.d.vehicles[0]);
  hold(() => run(4));
  run();
  A.id = 7;
  online.add(7);
  A.cars.welcome(false);
  run();
  out(B, 40);
  run();
  ok(one(40), "an owner who comes back as another player hears that the car was taken");
  online.delete(7);
  A.id = 1;
  online.add(1);
  A.cars.welcome(false);
  run();

  const reload = (p) => {
    Object.assign(p, player(p.id));
    connect(p);
  };
  const spots = (p) =>
    p.d.vehicles
      .map((o) => o.x)
      .sort((a, b) => a - b)
      .join();

  reload(A);
  fresh(A, 20);
  drive(B, B.d.vehicles[0]);
  run();
  online.delete(1);
  hold(() => run(3));
  online.add(1);
  reload(A);
  drive(A, g.makeVehicle(A.s, "car", 20, 5, 0, "#334455", flat));
  out(A, 20);
  run();
  out(B, 40);
  run();
  for (const p of room) p.s.player.x = 0;
  run();
  ok(
    room.every((p) => spots(p) === "20,40"),
    `an owner who reloads the page keeps the next car with the same number and look ${room.map(spots).join(" | ")}`,
  );

  reload(A);
  fresh(A, 20);
  drive(B, B.d.vehicles[0]);
  run();
  online.delete(1);
  run();
  out(B, 40);
  reload(C);
  drive(C, g.makeVehicle(C.s, "car", 20, 5, 0, "#334455", flat));
  out(C, 20);
  run();
  for (const p of room) p.s.player.x = 0;
  run();
  ok(
    spots(B) === "20,40" && spots(C) === "20,40",
    `another player's car of the same number and look is not taken for the one whose owner left ${spots(B)} | ${spots(C)}`,
  );

  const [first, , last] = room;
  first.id = 3;
  last.id = 1;
  online.add(1).add(3);
  reload(A);
  reload(C);
  fresh(A, 20);
  drive(C, C.d.vehicles[0]);
  run();
  online.delete(1);
  hold(() => run(2));
  hold(() => {
    online.delete(3);
    run(2);
    online.add(3);
    reload(A);
    drive(A, g.makeVehicle(A.s, "car", 50, 5, 0, "#0000ff", flat));
    out(A, 50);
    run();
    drive(
      B,
      B.d.vehicles.find((o) => o.x === 50),
    );
    run();
    online.add(1);
    C.cars.welcome(true);
    run();
    out(B, 60);
    run();
  });
  ok(
    room.filter((p) => p.d.vehicles.some((o) => o.color === "#0000ff")).length === 3,
    `a late claim to a car from before the reload does not take the next one of that number ${room.map(spots).join(" | ")}`,
  );
  first.id = 1;
  last.id = 3;
  reload(C);

  online.add(1);
  reload(A);
  fresh(A, 20);
  online.delete(1);
  drive(B, B.d.vehicles[0]);
  hold(() => run(4));
  run();
  drive(A, A.d.vehicles[0]);
  out(A, 25);
  A.id = 7;
  online.add(7);
  A.cars.welcome(false);
  run();
  out(B, 40);
  run();
  ok(one(40), "an owner who moved the car while away and comes back as another player gives it up too");
  online.delete(7);
  A.id = 1;
  online.add(1);
  A.cars.welcome(false);
  run();

  for (const p of room) p.d.vehicles = [];
  run();
  for (let i = 0; i < 6; i++) {
    drive(B, g.makeVehicle(B.s, "car", 200 + i * 10, 5, 0, "#334455", flat));
    run(2);
    out(B, 200 + i * 10);
    run();
  }
  drive(A, g.makeVehicle(A.s, "car", 100, 5, 0, "#abcdef", flat));
  out(A, 100);
  run();
  B.s.player.x = 100;
  run();
  B.d.vehicles.find((o) => o.leftBy).damage = 50;
  run(30);
  A.s.player.x = 100;
  run();
  ok(
    A.d.vehicles.some((o) => o.color === "#abcdef" && o.damage === 50),
    "the car touched last is shown to the others even by one who left six before",
  );
  for (const p of room) {
    p.d.vehicles = [];
    p.s.player.x = 0;
  }
  run(30);

  const mine = g.makeVehicle(A.s, "snowmobile", 9, 0, 0, "#112233", flat);
  mine.own = mine.entered = true;
  A.cars.receive(2, 1, "leave", [mine.id, 1], now, -1);
  g.standLeftCars(A.s, A.cars, flat, now);
  ok(A.d.vehicles.includes(mine), "nobody can take away a vehicle that was never reported");
  A.d.vehicles = A.d.vehicles.filter((o) => o !== mine);
  for (let i = 100; i < 120; i++) A.cars.receive(2, 1, "mark", [i, "car:f4f6fb", 100, 100, 0, 0, 0, "0:0:0"], now, -1);
  ok(A.cars.others.size <= 6, "at most six cars are kept for one friend");
  ok(wrong.length === 0, `every message passes the server unchanged ${JSON.stringify(wrong[0] ?? "")}`);

  const D = player(9);
  const prop = g.makeVehicle(D.s, "car", 0, 0, 0, "#112233", flat, 77);
  const own = g.makeVehicle(D.s, "snowmobile", 9, 0, 0, "#112233", flat);
  prop.entered = own.entered = own.own = true;
  g.makeVehicle(D.s, "snowcat", 20, 0, 0, "#112233", flat);
  let said = 0;
  const cars = new g.LeftCars(() => ++said > 0);
  cars.tick(D.d.vehicles, -1, 9, 0);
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
    const net = { client: { isOnline: true }, remotes: { map: new Map() } };
    p.system = { netTaken: new Set(), heardAway: new Set(), queueDrive: (cmd) => g.applyDriveCommand(p.s, cmd, flat) };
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

{
  const sent = [];
  let here = false;
  const cars = new g.LeftCars(
    (op, data) => (sent.push([op, ...data]), true),
    () => 0,
    () => here,
  );
  const hear = (from, op, data, now) => cars.receive(from, 1, op, data, now, -1);
  const v = { ...g.makeVehicle(player(1).s, "car", 5, 5, 0, "#112233", flat), entered: true };
  const tick = (now) => cars.tick([v], -1, 1, now);
  cars.welcome(false);
  for (let i = 0; i < 5; i++) tick(i * 400);
  hear(2, "mark", g.encodeLeft({ ...v, id: 77 }), 90_000);
  hear(3, "leave", [v.id, 1], 90_000);
  hear(3, "leave", [77, 2], 90_000);
  ok(!cars.lost.size && cars.others.size === 1, "a stranger far away can take neither my car nor a friend's");
  here = true;
  hear(3, "leave", [v.id, 1], 90_000);
  hear(3, "leave", [77, 2], 90_000);
  ok(cars.lost.has(v.id) && !cars.others.size, "who stands by it can");
  cars.lost.clear();
  sent.length = 0;
  for (let i = 0; i < 100; i++) {
    hear(4, "join", [], 100_000 + i * 400);
    tick(100_000 + i * 400);
  }
  const heard = sent.map((q) => q[0]);
  ok(heard.includes("mark") && heard.length <= 10, `somebody who keeps asking does not keep me answering (${heard.length} messages)`);
  for (let i = 0; i < 100; i++) {
    if (i < 5) hear(4, "join", [], 300_000 + i * 10);
    tick(300_100 + i * 400);
  }
  sent.length = 0;
  hear(4, "join", [], 341_000);
  hear(5, "join", [], 341_100);
  for (let i = 0; i < 10; i++) tick(341_200 + i * 400);
  ok(
    sent.some((q) => q[0] === "mark"),
    "nor keeps an answer from somebody new",
  );
}

{
  g.propsRegistry.current = { takeables: () => [{ id: 0, kind: "car", x: 0, z: 0, yaw: 0, color: "#ffffff" }] };
  const p = player(1);
  const net = { client: { isOnline: true }, remotes: { map: new Map() }, sendParked: () => true };
  const system = { netTaken: new Set(), heardAway: new Set(), queueDrive: (cmd) => g.applyDriveCommand(p.s, cmd, flat) };
  const sync = new g.ParkedSync(net, flat, system);
  const x = () => {
    for (let i = 0; i < 200; i++) sync.update(p.s, DT);
    return p.d.vehicles.find((v) => v.propId === 0)?.x;
  };
  const pose = (m, flags = 0, id = 0) => [id, m * 100, 0, 0, 0, 0, 0, 0, flags];
  const at = (id, m) => net.remotes.map.set(id, { cur: { x: m, z: 0, interior: "" } });
  p.s.player.x = 480;
  at(2, 0);
  net.onParked(2, pose(3, g.PK.taken));
  at(2, 300);
  net.onParked(3, pose(480));
  ok(system.netTaken.has(0), "a stranger far away cannot park the car another player drives");
  net.onParked(2, pose(500));
  ok(Math.abs(x() - 500) < 0.1, "who drove it there can");
  net.onParked(3, pose(500, g.PK.taken));
  net.onParkedLeave(3);
  net.onParked(3, pose(520));
  ok(Math.abs(x() - 520) < 0.1, "so can a driver who was away for so long that the room gave the car back");
  g.propsRegistry.current = null;
}

for (const [kind, color, spawn] of [
  ["pickup", "#9e2020", "village"],
  ["snowcat", "#d22020", g.featureAnchor("lift.southChair")],
]) {
  const village = { ...flat, features: { spawns: [{ id: spawn, x: 0, z: 0 }], lakes: [] } };
  let now = 0;
  const [A, B] = [1, 2].map(player);
  const both = [A, B];
  for (const p of both) {
    p.cars = new g.LeftCars(
      (op, data) => {
        const q = g.validQuest(op, g.LEFTCAR_QID, data);
        for (const o of both) if (o !== p) o.cars?.receive(p.id, o.id, q.op, q.data, now, o.d.current);
        return true;
      },
      () => 0,
    );
    p.cars.welcome(false);
  }
  const run = (n = 40) => {
    for (let i = 0; i < n; i++) {
      now += 400;
      for (const p of both) {
        g.standLeftCars(p.s, p.cars, flat, now);
        p.cars.tick(p.d.vehicles, p.d.current, p.id, now);
      }
    }
  };
  const seed = (p) => {
    p.d.seeded = false;
    p.s.player.x = 0;
    g.tickDrive(p.s, idle, village, DT);
    return p.d.vehicles.at(-1);
  };
  const theirs = (p) => p.d.vehicles.filter((v) => v.kind === kind && v.x > 90);
  const move = (p, v, x) => {
    drive(p, v);
    run();
    v.x = p.s.player.x = x;
    g.applyDriveCommand(p.s, { a: "exit" }, flat);
    for (const o of both) o.s.player.x = x;
    run();
  };
  const hijack = (p, x, paint = "#b02a2a") => {
    drive(p, g.makeVehicle(p.s, kind, x, 0, 0, paint, flat));
    run(3);
    g.applyDriveCommand(p.s, { a: "exit" }, flat);
    g.tickDrive(p.s, idle, village, DT);
    run();
  };
  const first = seed(A);
  ok(first.kind === kind && first.color === color && first.fixture, `${kind}: stands in the village from the start`);
  move(A, first, 100);
  move(B, theirs(B)[0], 130);
  move(A, theirs(A)[0], 160);
  for (let i = 1; i <= 9; i++) hijack(A, -i * 500);
  ok(theirs(A).length === 1 && theirs(B).length === 1, `${kind}: stays for both after a friend had it and I took nine others far away`);
  ok(A.d.vehicles.length === 9, `${kind}: the others are forgotten beyond eight (${A.d.vehicles.length})`);

  for (let i = 0; i < 8; i++) {
    B.d.vehicles = [];
    B.cars.tick([], -1, 2, now);
    const v = seed(B);
    move(B, v, 200 + i * 20);
    move(A, theirs(A).find((o) => o.leftBy) ?? theirs(A).at(-1), 210 + i * 20);
  }
  B.s.player.x = 5000;
  run();
  hijack(A, 5000, "#1133aa");
  ok(
    B.d.vehicles.some((v) => v.color === "#1133aa"),
    `${kind}: a friend sees the car I just left, however many of the village's I was handed`,
  );
  for (let i = 1; i <= 9; i++) hijack(A, -i * 500);
  ok(A.d.vehicles.length <= 11, `${kind}: those handed to me do not pile up (${A.d.vehicles.length})`);
  B.d.vehicles = [];
  const own = seed(A);
  move(A, own, 1000);
  const other = seed(B);
  move(B, other, 2000);
  move(
    A,
    A.d.vehicles.find((o) => o.leftBy),
    3000,
  );
  for (let i = 1; i <= 9; i++) hijack(A, -i * 500);
  ok(A.d.vehicles.includes(own), `${kind}: my own is not forgotten for a newer one from a friend`);
}

for (const speed of [0.2, 0.3, 0.38, 0.6, 2]) {
  const p = player(1);
  const v = g.makeVehicle(p.s, "car", 0, 0, 0, "#112233", flat);
  const q = g.makeVehicle(p.s, "car", 0, -g.VEHICLE_SPECS.car.len - 0.001, 0, "#445566", flat);
  let pushed = 0;
  Object.assign(v, { entered: true, loose: true, vz: -speed, speed });
  for (let i = 0; i < 900; i++) {
    g.tickDrive(p.s, idle, flat, DT);
    pushed = Math.max(pushed, Math.abs(q.speed));
  }
  ok(
    pushed > 0.02 && !g.isMoving(q) && !g.isMoving(v),
    `a parked car nudged at ${speed} m/s comes to rest (pushed at ${pushed.toFixed(2)}, ends at ${q.speed.toFixed(2)})`,
  );
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
