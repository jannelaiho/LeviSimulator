import { installBody } from "./helpers/body.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { FriendScreen, friendClock } = await import("./helpers/friend.mjs");
const M = await bundleWorld(`
export { installBody } from "./src/npc/body/mesh.ts";
export { cutPart, geometryOf } from "./src/drive/doorCut.ts";
export { carAt } from "./src/drive/carSeat.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { DriveSystem } from "./src/drive/index.ts";
export { setPrefs } from "./src/ui/prefs.ts";
export { applyDamageLook } from "./src/drive/crash.ts";
export { vehicleShape, N_CAR_VARIANTS } from "./src/drive/vehicleLook.ts";
export { RemoteCars } from "./src/drive/remoteCars.ts";
export { ClimbIn, CLIMB_S } from "./src/player/climbIn.ts";
export { newSeated, onTilted, seatAt, seatUpOf } from "./src/player/vehicleSeat.ts";
export { idlePose } from "./src/npc/anim.ts";
export { ridePose } from "./src/player/ridePose.ts";
export { newPose } from "./src/npc/rig.ts";
export { applyDriveCommand, driveOf, makeVehicle, RIDE_SEATS, tickDrive } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
export { RemotePlayers, remoteCarModel, remoteDoors } from "./src/net/remotes.ts";
export { F, rideCode } from "./src/net/protocol.ts";
export * as THREE from "three";
`);
installBody(M);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const { Vector3 } = M.THREE;

const area = (g) => {
  const p = g.getAttribute("position");
  let sum = 0;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    sum += b.cross(c).length() / 2;
  }
  return sum;
};
const areaOf = (faces) => {
  const g = M.geometryOf(faces);
  return g ? area(g) : 0;
};

const shapes = [...Array.from({ length: M.N_CAR_VARIANTS }, (_, v) => ["car", v]), ["taxi", 1], ["van", 1], ["police", 1], ["pickup", 1]].map(([kind, v]) => ({
  name: `${kind} ${v}`,
  shape: M.vehicleShape(kind, v),
}));

{
  const lost = [],
    empty = [],
    crossing = [];
  for (const { name, shape } of shapes) {
    let gone = 0;
    const skin = shape.doors.map(() => 0);
    for (const part of shape.parts) {
      const { stays, pieces } = M.cutPart(part, shape.doors);
      if (part.atDoor !== "floor") {
        const whole = area(part.geo.index ? part.geo.toNonIndexed() : part.geo);
        gone += Math.abs(whole - areaOf(stays) - pieces.reduce((n, p) => n + areaOf(p), 0));
      }
      pieces.forEach((p, i) => {
        if (part.role === "paint") skin[i] += areaOf(p);
        for (const f of p) for (const c of f) if (c[0] * shape.doors[i].side < 0.5) crossing.push(name);
      });
    }
    if (gone > 1e-3) lost.push(`${name} ${gone.toFixed(4)}`);
    if (skin.some((a) => a < 0.4)) empty.push(`${name} ${skin.map((a) => a.toFixed(2))}`);
  }
  ok(!lost.length, `cutting a door out loses nothing of the body ${lost.slice(0, 3)}`);
  ok(!empty.length, `every door has a painted skin of its own ${empty.slice(0, 3)}`);
  ok(!crossing.length, `no door takes a piece from the middle of the car ${crossing.slice(0, 3)}`);
}

{
  const m = M.makeVehicleModel("car", "#b02a2a");
  const drawn = () => {
    let n = 0;
    m.root.traverse((o) => {
      if (o.isMesh) n++;
    });
    return n;
  };
  const geos = m.parts.map((p) => p.geometry);
  const shut = drawn();
  m.doors.update(m.body, m.paint);
  ok(drawn() === shut, "a car with its doors shut draws nothing more");
  m.doors.swing(0, 0.5);
  m.doors.update(m.body, m.paint);
  const open = drawn();
  ok(open > shut && open <= shut + 5, `an open door costs at most five draws (${open - shut})`);
  m.doors.swing(0, 1);
  m.doors.update(m.body, m.paint, true);
  ok(drawn() === shut, "a car far away keeps its door shut");
  m.doors.update(m.body, m.paint);
  ok(drawn() === shut && m.parts.every((p, i) => p.geometry === geos[i]), "a door nobody holds is shut again, and the body is whole");
}

const free = () => false;
const spot = () => ({ x: 0, y: 0, z: 0 });
function carHere(kind = "car", yaw = 0.7) {
  return M.carAt(kind, "#b02a2a", { x: 100, y: 5, z: -40, yaw });
}
const beside = (c, right, back, yaw = 0) => ({ ...M.onTilted({ ...c, y: 5 }, right, 0, back, spot()), yaw });
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

for (const kind of ["car", "taxi", "van", "police", "pickup"])
  for (const seat of [0, 1, 2, 3]) {
    const c = carHere(kind);
    const who = beside(c, seat % 2 ? 1.6 : -1.6, 0.4);
    const way = new M.ClimbIn();
    if (!way.start(c, c.doors, seat, who, false, free)) {
      ok(false, `${kind}, seat ${seat}: the door opens`);
      continue;
    }
    let widest = 0,
      most = 0,
      t = 0;
    let last = { ...way.place(c, null) };
    const first = apart(last, who);
    while (way.moving && t < 3) {
      way.step(DT, c, 0, null);
      t += DT;
      widest = Math.max(widest, way.open);
      const at = way.place(c, null);
      most = Math.max(most, apart(at, last) / DT);
      last = { ...at };
    }
    const seatThere = M.seatAt(c, seat, spot());
    const doorShutsAfter = way.open;
    while (way.active && t < 3) {
      way.step(DT, c, 0, null);
      t += DT;
    }
    ok(first < 1.2, `${kind}, seat ${seat}: starts beside where they stood (${first.toFixed(2)} m)`);
    ok(apart(last, seatThere) < 0.02 && Math.abs(last.yaw - c.yaw) < 0.02, `${kind}, seat ${seat}: ends in the seat, facing ahead`);
    ok(
      widest > 0.98 && doorShutsAfter > 0.5 && t <= M.CLIMB_S + 2 * DT && way.open === 0,
      `${kind}, seat ${seat}: the door opens wide and shuts within ${t.toFixed(2)} s`,
    );
    ok(most < 9, `${kind}, seat ${seat}: nobody flies (${most.toFixed(1)} m/s)`);
  }

{
  const c = carHere();
  const time = (speed) => {
    const way = new M.ClimbIn();
    way.start(c, c.doors, 0, beside(c, -1.6, 0.4), false, free);
    let t = 0;
    while (way.active && t < 3) {
      way.step(DT, c, speed, null);
      t += DT;
    }
    return t;
  };
  ok(time(8) < 0.5, `a car that drives off at once shuts its door in a hurry (${time(8).toFixed(2)} s)`);
  const way = new M.ClimbIn();
  ok(!way.start(c, c.doors, 0, beside(c, -30, 0), false, free) && !way.active, "somebody put into a car from afar opens no door");
  ok(!way.start(c, c.doors, 0, { x: Number.NaN, y: 0, z: 0, yaw: 0 }, false, free), "nor does somebody who never stood anywhere");
  ok(!way.start(c, c.doors, 0, beside(c, -1.6, 0.4), false, () => true), "nor is a door opened into a wall");
  way.start(c, c.doors, 0, beside(c, 1.6, 0.4), false, free);
  ok(way.door === 1, "from the other side they use the door they stand at");
}

{
  const c = carHere();
  const way = new M.ClimbIn();
  const who = beside(c, -1.6, 0.75, c.yaw);
  way.start(c, c.doors, 0, who, true, free);
  way.step(0, c, 0, who);
  ok(apart(way.place(c, who), M.seatAt(c, 0, spot())) < 0.02, "getting out starts in the seat");
  let jump = 0,
    last = { ...way.at };
  while (way.moving) {
    who.x += 5 * DT;
    way.step(DT, c, 0, who);
    const at = way.place(c, who);
    jump = Math.max(jump, apart(at, last));
    last = { ...at };
  }
  ok(apart(last, who) < 0.05, `whoever runs off is caught up with (${apart(last, who).toFixed(2)} m)`);
  ok(jump < 0.4, `without a jump (${jump.toFixed(2)} m in one frame)`);
}

{
  const c = carHere();
  const way = new M.ClimbIn();
  way.start(c, c.doors, 0, beside(c, -1.6, 0.4), false, free);
  let wrong = 0,
    biggest = 0,
    before = null;
  while (way.moving) {
    way.step(DT, c, 0, null);
    if (!way.moving) break;
    const p = M.newPose(),
      sat = M.newPose();
    M.idlePose(p, 1, 5, 0);
    M.ridePose(sat, "car", 0, 1, 0.9, 1, 1);
    way.pose(p, sat, 1);
    const legs = [p.hipL, p.hipR, p.kneeL, p.kneeR, p.crouch, p.torsoPitch];
    if (!legs.every(Number.isFinite)) wrong++;
    if (before) biggest = Math.max(biggest, ...legs.map((v, i) => Math.abs(v - before[i])));
    before = legs;
  }
  ok(!wrong, "the body never gets a broken joint");
  ok(biggest < 0.6, `and no joint snaps (${biggest.toFixed(2)} rad in one frame)`);
}

{
  const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, features: {} };
  const crowded = [];
  for (const kind of ["car", "taxi", "van", "police", "pickup"]) {
    const s = M.newState();
    const v = M.makeVehicle(s, kind, 0, 0, 0, "#b02a2a", world, -1);
    Object.assign(s.player, { mode: "drive", x: 0, z: 0, yaw: 0 });
    M.driveOf(s).current = v.id;
    M.applyDriveCommand(s, { a: "exit" }, world);
    const c = M.carAt(kind, "#b02a2a", { x: 0, y: 0, z: 0, yaw: 0 });
    const d = c.doors[0];
    const reach = Math.hypot(s.player.x + d.outside, s.player.z - d.front);
    if (s.player.mode !== "walk" || s.player.x > -d.outside || reach < d.back - d.front + 0.2) crowded.push(`${kind} ${reach.toFixed(2)}`);
  }
  ok(!crowded.length, `whoever gets out stands clear of the door as it shuts ${crowded}`);
}

{
  const remotes = new M.RemotePlayers(new M.THREE.Scene(), { heightAt: () => 0, collide: () => false });
  const cam = new M.THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
  cam.position.set(0, 2, 10);
  cam.updateMatrixWorld(true);
  const [DRIVER, PASSENGER] = [2, 3];
  const { doors, seatZ } = M.vehicleShape("car", 1);
  M.remoteCarModel.fn = () => ({ y: 0, pitch: 0, roll: 0, seatY: 0.9, seatZ, doors });
  const swung = new Set();
  M.remoteDoors.swing = (_c, door) => swung.add(door);
  const driving = { id: DRIVER, mode: "drive", vehicle: "car", vcol: 0xb03020 };
  const riding = { id: PASSENGER, mode: "ride", vcol: M.rideCode(DRIVER, 1) };
  const beside = (id, side) => ({ id, mode: "walk", x: side * 1.9, z: 0.6 });
  for (const id of [DRIVER, PASSENGER]) remotes.add(id, "x", [0xff0000, 0x0000ff, 0, 0, 0xffffff, 0, 0]);
  const clock = friendClock();
  const screen = new FriendScreen(remotes, cam, clock);
  const show = (friends) => {
    swung.clear();
    screen.keep(friends, 3);
    return [...swung].join();
  };
  show([beside(DRIVER, -1), beside(PASSENGER, 1)]);
  ok(show([driving, beside(PASSENGER, 1)]) === "0", "a friend's screen: the driver goes in by the driver's door");
  ok(show([driving, riding]) === "1", "and a passenger by the other one");
  ok(show([driving, beside(PASSENGER, 1)]) === "1", "which opens again when the passenger gets out");
  ok(show([beside(DRIVER, -1), beside(PASSENGER, 1)]) === "0", "and the driver's when the driver does");

  {
    show([driving, beside(PASSENGER, 1)]);
    const { climb } = remotes.map.get(PASSENGER);
    screen.keep([driving, riding], 0.4);
    const first = [climb.moving, climb.seat].join();
    swung.clear();
    const seats = new Set();
    screen.keep([driving, { ...riding, vcol: M.rideCode(DRIVER, 2) }], 3, DT, () => climb.moving && seats.add(climb.seat));
    ok(
      first === "true,1" && [...seats].at(-1) === 2 && [...swung].at(-1) === 3,
      `a friend moved to the back on the way in goes in by the back door (${[...seats]} by ${[...swung]})`,
    );
  }

  {
    const cab = M.vehicleShape("taxi", 1);
    const { fn } = M.remoteCarModel;
    M.remoteCarModel.fn = () => ({ y: 0, pitch: 0, roll: 0, seatY: cab.seatY, seatZ: cab.seatZ, doors: cab.doors });
    const drawn = [];
    const { batch } = remotes;
    const add = batch.add;
    batch.add = function (x, y, z, ...rest) {
      drawn.push([x, z]);
      return add.call(this, x, y, z, ...rest);
    };
    const hailed = { id: DRIVER, mode: "drive", vehicle: "taxi", vcol: 0x111214, flags: M.F.taxiRide };
    const out = { id: PASSENGER, mode: "walk", x: 30 };
    show([beside(DRIVER, 1), out]);
    ok(show([hailed, out]) === "3", "a friend's screen: a taxi's passenger gets in behind, by the door they stand at");
    drawn.length = 0;
    show([hailed, out]);
    const near = drawn.slice(-3).filter(([x]) => Math.abs(x) < 2);
    ok(
      near.length === 2 && near.some(([x, z]) => x > 0.3 && z > 0.5) && near.some(([x, z]) => x < -0.3 && z < 0.5),
      `and somebody else drives it ${JSON.stringify(near)}`,
    );
    ok(show([beside(DRIVER, -1), out]) === "2", "they get out on the side they are let out");
    const nearNow = (hide = false) => {
      drawn.length = 0;
      clock.pass(DT * 1000);
      remotes.update(DT, 1, cam, 12, hide);
      return drawn.filter(([x]) => Math.abs(x) < 2.5).length;
    };
    show([beside(DRIVER, -1), out]);
    ok(nearNow() === 1, "and the driver goes when the taxi does");
    show([hailed, out]);
    ok(nearNow() === 2, "a taxi's driver is there while it is");
    for (let i = 0; i < 180; i++) {
      if (i % 6 === 0) screen.hear([beside(DRIVER, -1), out]);
      nearNow(true);
    }
    screen.hear([beside(DRIVER, -1), out]);
    ok(nearNow() === 1, "and is not left hanging in the air when the taxi goes while one is indoors");
    delete batch.add;
    M.remoteCarModel.fn = fn;
  }

  for (const kind of ["snowmobile", "kicksled", "snowcat"]) {
    const { fn } = M.remoteCarModel;
    const place = (m, x, z, yaw) => {
      m.root.position.set(x, 0, z);
      m.root.rotation.y = yaw;
    };
    const cars = new M.RemoteCars(new M.THREE.Group(), place, () => false);
    M.remoteCarModel.fn = (...a) => cars.draw(...a);
    const poses = new Map();
    const { batch } = remotes;
    const add = batch.add;
    batch.add = function (x, y, z, yaw, pose, look, ...rest) {
      poses.set(look, [pose.hipL, pose.kneeL, pose.legOutL]);
      return add.call(this, x, y, z, yaw, pose, look, ...rest);
    };
    const side = kind === "snowcat" ? 2.8 : 1.1;
    const by = (id, s) => ({ id, mode: "walk", x: s * side, z: 0.4 });
    const drives = { id: DRIVER, mode: "drive", vehicle: kind, vcol: 0xc8141e };
    const still = new FriendScreen(remotes, cam, clock, { idleTime: 1 });
    const climbs = (friends) => {
      const seen = new Set();
      still.keep(friends, 3, DT, () => {
        for (const id of [DRIVER, PASSENGER]) if (remotes.map.get(id).climb.moving) seen.add(id);
      });
      return [...seen].join();
    };
    const sits = (id, seat) => {
      const r = remotes.map.get(id);
      const want = M.ridePose(M.newPose(), kind, seat, 1, r.seed, r.look.scale, r.look.bulk, 0);
      const legs = [want.hipL, want.kneeL, want.legOutL];
      const { satPose: aimed } = r;
      const climbedInto = [aimed.hipL, aimed.kneeL, aimed.legOutL];
      return Math.max(...legs.map((v, i) => Math.max(Math.abs(v - poses.get(r.look)[i]), Math.abs(v - climbedInto[i]))));
    };
    climbs([by(DRIVER, -1), by(PASSENGER, 1)]);
    const on = [climbs([drives, by(PASSENGER, 1)]), climbs([drives, riding])];
    const off = [sits(DRIVER, 0), sits(PASSENGER, 1)];
    on.push(climbs([drives, by(PASSENGER, 1)]), climbs([by(DRIVER, -1), by(PASSENGER, 1)]));
    ok(on.join("|") === "2|3|3|2", `a friend's screen: ${kind}, driver and passenger climb on and off (${on.join("|")})`);
    ok(Math.max(...off) < 0.05, `and each sits there as on one's own (${off.map((v) => v.toFixed(2))} rad off)`);
    batch.add = add;
    M.remoteCarModel.fn = fn;
  }

  const friend = remotes.map.get(DRIVER);
  const SUNK = 0.2;
  let lowest = 0;
  const { batch } = remotes;
  const add = batch.add;
  batch.add = function (x, y, ...rest) {
    if (friend.climb.moving && friend.climb.k < 0.05) lowest = Math.min(lowest, y);
    return add.call(this, x, y, ...rest);
  };
  friend.sink.update = () => SUNK;
  show([driving]);
  lowest = 0;
  show([beside(DRIVER, -1)]);
  ok(Math.abs(lowest + SUNK) < 0.02, `whoever gets out in deep snow stands in it, not on it (${lowest.toFixed(2)} m)`);
  batch.add = add;

  const told = [];
  M.remoteCarModel.leave = () => told.push("leave");
  M.remoteCarModel.drop = () => told.push("drop");
  M.setPrefs({ calm: "on" });
  show([driving]);
  show([beside(DRIVER, -1)]);
  ok(told.join() === "leave", `with calmer motion the car still waits for the message about it (${told})`);
  M.setPrefs({ calm: "off" });
  told.length = 0;
  show([driving]);
  show([{ ...beside(DRIVER, -1), mode: "crashed" }]);
  ok(told.join() === "drop", `the car of whoever is thrown off does not (${told})`);
  const between = (from, to) => {
    clock.pass(5000);
    screen.hear([{ id: DRIVER, mode: from }]);
    clock.pass(100);
    screen.hear([{ id: DRIVER, mode: to, x: 1 }]);
    const { samples } = friend;
    return friend.sampleAt((samples.at(-1).t + samples.at(-2).t) / 2).x;
  };
  ok(between("drive", "walk") === 0, "nobody slides from the seat to the ground");
  ok(Math.abs(between("drive", "crashed") - 0.5) < 0.01, "but whoever is thrown off flies on evenly");
}

{
  const m = M.makeVehicleModel("car", "#b03020");
  const car = { id: 1, kind: "car", x: 0, z: 0, yaw: 0, speed: 0, flip: null };
  const drive = Object.assign(Object.create(M.DriveSystem.prototype), { models: new Map([[1, m]]), climbIn: new M.ClimbIn(), turnLag: 0, atWheel: false });
  const doorsOf = () => {
    drive.placeAvatar({ current: 1 }, { mode: "drive", yaw: 0 }, car, new Vector3(), new M.THREE.Object3D());
    return drive.ownPose.doors;
  };
  ok(doorsOf()?.length === 4, "my own car has doors to climb through");
  car.flip = { roll: Math.PI, pitch: 0 };
  ok(!doorsOf(), "but not while it lies on its roof");
}

{
  const off = [];
  for (const dent of [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0.4, 0.2, 1, 0],
  ]) {
    const m = M.makeVehicleModel("car", "#b03020");
    const shut = m.body.children.length;
    M.applyDamageLook(m, { id: 1, kind: "car", dent, bumper: null, flip: null }, 0, DT);
    const meshes = m.body.children.filter((o) => o.isMesh && o.material === m.paint);
    const long = (o) => {
      o.geometry.computeBoundingBox();
      return o.geometry.boundingBox.max.z - o.geometry.boundingBox.min.z;
    };
    const shell = meshes.reduce((a, b) => (long(b) > long(a) ? b : a));
    const whole = shell.geometry;
    m.doors.swing(0, 0.02);
    m.doors.update(m.body, m.paint);
    ok(m.body.children.length > shut && shell.geometry !== whole, `dent ${dent}: the door of a dented car opens`);
    const group = m.body.children.at(-1);
    m.root.updateMatrixWorld(true);
    const edgeOf = (o, geo, x) => {
      const p = geo.getAttribute("position"),
        v = new Vector3();
      let best = Infinity;
      for (let i = 0; i < p.count; i++) best = Math.min(best, v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).distanceTo(x));
      return best;
    };
    const hinge = group.children.find((c) => !c.isMesh);
    const paint = hinge.children.find((c) => c.material === m.paint);
    const corner = new Vector3();
    const pos = paint.geometry.getAttribute("position");
    let lowest = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const v = new Vector3().fromBufferAttribute(pos, i);
      if (v.z + v.y < lowest) {
        lowest = v.z + v.y;
        corner.copy(v);
      }
    }
    off.push(edgeOf(shell, shell.geometry, corner.applyMatrix4(paint.matrixWorld)));
  }
  ok(Math.max(...off) < 0.03, `and it stays in its doorway (${Math.max(...off).toFixed(3)} m off)`);
}

for (const [kind, seats] of [
  ["snowmobile", 2],
  ["kicksled", 2],
  ["snowcat", 2],
])
  for (let seat = 0; seat < seats; seat++)
    for (const side of [-1, 1])
      for (const leaving of [false, true]) {
        const name = `${kind}, seat ${seat}, ${side < 0 ? "left" : "right"}, ${leaving ? "off" : "on"}`;
        const c = carHere(kind);
        const there = M.seatAt(c, seat, spot());
        const who = beside(c, side * (kind === "snowcat" ? 2.8 : 1.1), M.seatAt({ ...c, x: 0, y: 0, z: 0, yaw: 0 }, seat, spot()).z, c.yaw);
        const way = new M.ClimbIn();
        if (!way.start(c, c.doors, seat, who, leaving, free)) {
          ok(false, `${name}: starts`);
          continue;
        }
        const whoNow = leaving ? who : null;
        let t = 0,
          most = 0,
          snap = 0,
          broken = 0,
          before = null;
        let last = { ...way.place(c, whoNow) };
        const first = last;
        while (way.moving && t < 3) {
          way.step(DT, c, 0, whoNow);
          t += DT;
          if (!way.moving) break;
          const at = way.place(c, whoNow);
          most = Math.max(most, apart(at, last) / DT);
          last = { ...at };
          const p = M.idlePose(M.newPose(), 1, 5, 0);
          way.pose(p, M.ridePose(M.newPose(), kind, seat, 1, 0.9, 1, 1), 1);
          const legs = [p.hipL, p.hipR, p.kneeL, p.kneeR, p.legOutL, p.legOutR];
          if (![...legs, p.shL, p.shR].every(Number.isFinite)) broken++;
          if (before) snap = Math.max(snap, ...legs.map((v, i) => Math.abs(v - before[i])));
          before = legs;
        }
        const [from, to] = leaving ? [there, who] : [who, there];
        while (way.active && t < 3) {
          way.step(DT, c, 0, whoNow);
          t += DT;
        }
        ok(
          apart(first, from) < 1.2 && apart(last, to) < 0.15,
          `${name}: from ${apart(first, from).toFixed(2)} m to ${apart(last, to).toFixed(2)} m of where they belong`,
        );
        ok(t <= 1 + 2 * DT && most < 13, `${name}: takes ${t.toFixed(2)} s, at most ${most.toFixed(1)} m/s`);
        ok(!broken && snap < 1.3, `${name}: no joint breaks or snaps (${snap.toFixed(2)} rad in one frame)`);
      }

{
  const astray = [];
  for (const side of [-1, 1])
    for (const seat of [0, 1]) {
      const c = carHere("snowcat");
      const who = beside(c, side * 2.45, 0.4);
      const way = new M.ClimbIn();
      way.start(c, c.doors, seat, who, false, free);
      const jump = apart(way.place(c, null), who);
      if (way.door !== (side < 0 ? 0 : 1) || jump > 0.6) astray.push(`${side} ${seat}: door ${way.door}, ${jump.toFixed(2)} m`);
    }
  ok(!astray.length, `whoever stands right against a piste machine uses the door on that side ${astray}`);
}

{
  const spun = [];
  for (const kind of ["car", "van", "snowcat", "snowmobile", "kicksled"])
    for (const side of [-1, 1])
      for (let deg = -180; deg < 180; deg += 5) {
        const c = carHere(kind);
        const way = new M.ClimbIn();
        way.start(c, c.doors, 0, beside(c, side * (kind === "snowcat" ? 2.8 : 1.6), 0.4, c.yaw + (deg * Math.PI) / 180), false, free);
        let turned = 0,
          yaw = way.place(c, null).yaw;
        while (way.moving) {
          way.step(DT, c, 0, null);
          const now = way.place(c, null).yaw;
          turned += Math.abs(now - yaw);
          yaw = now;
        }
        if (turned > 5.5) spun.push(`${kind} ${side} ${deg}`);
      }
  ok(!spun.length, `nobody spins round on the way in, whichever way they looked (${spun.length}: ${spun.slice(0, 4)})`);
}

{
  const m = M.makeVehicleModel("van", "#b02a2a");
  const leafAt = (open) => {
    m.doors.swing(2, open);
    m.doors.update(m.body, m.paint);
    const hinge = m.body.children.at(-1).children.find((o) => !o.isMesh);
    return { z: hinge.position.z, turn: hinge.rotation.y };
  };
  const [ajar, wide] = [leafAt(0.1), leafAt(1)];
  ok(wide.z - ajar.z > 0.5 && wide.turn === 0, `a van's back door slides back (${(wide.z - ajar.z).toFixed(2)} m)`);
}

{
  const low = [];
  for (const scale of [0.9, 1, 1.1])
    for (const seat of [0, 1])
      for (const side of [-1, 1]) {
        const c = M.carAt("snowmobile", "#c8141e", { x: 0, y: 0, z: 0, yaw: 0 });
        const way = new M.ClimbIn();
        way.start(c, c.doors, seat, { x: side, y: 0, z: 0.4, yaw: 0 }, false, free);
        while (way.moving) {
          way.step(DT, c, 0, null);
          if (!way.moving) break;
          const at = way.place(c, null);
          const p = M.idlePose(M.newPose(), 1, 5, 0);
          way.pose(p, M.ridePose(M.newPose(), "snowmobile", seat, 1, 0.9, scale, 1), scale);
          const far = side < 0 ? ["hipR", "kneeR", "legOutR", 1] : ["hipL", "kneeL", "legOutL", -1];
          const [hip, shin, out] = [p[far[0]], p[far[0]] - p[far[1]], far[3] * p[far[2]]];
          const down = 0.42 * Math.cos(hip) + 0.42 * Math.cos(shin);
          const x = at.x + scale * (far[3] * 0.1 + down * Math.sin(out)),
            y = at.y + scale * (0.92 - p.crouch - down * Math.cos(out));
          if (Math.abs(x) < 0.15 && y < 0.92) low.push(`${scale} ${seat} ${side}: ${y.toFixed(2)}`);
        }
      }
  ok(!low.length, `the leg goes over the seat of a snowmobile, not through it ${low.slice(0, 4)}`);
}

{
  const m = M.makeVehicleModel("snowmobile", "#c8141e");
  const sled = { id: 1, kind: "snowmobile", x: 0, z: 0, yaw: 0, speed: 0, flip: null };
  const drive = Object.assign(Object.create(M.DriveSystem.prototype), { models: new Map([[1, m]]), climbIn: new M.ClimbIn(), turnLag: 0, atWheel: false });
  const wayIn = () => {
    drive.placeAvatar({ current: 1 }, { mode: "drive", yaw: 0 }, sled, new Vector3(), new M.THREE.Object3D());
    return drive.climbIn.start(drive.ownPose, drive.ownPose.doors, 0, { x: -1, y: 0, z: 0, yaw: 0 }, true, free);
  };
  ok(wayIn(), "one gets off a snowmobile that stands");
  sled.flip = { roll: Math.PI, pitch: 0 };
  ok(!wayIn(), "but not upright off one that lies on its side");
}

{
  const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, pisteAt: () => null, features: { spawns: [] } };
  const s = M.newState();
  const d = M.driveOf(s);
  const tick = () => M.tickDrive(s, { forward: 0, right: 0 }, world, DT);
  s.stats.money = 100;
  Object.assign(s.player, { mode: "walk", x: -2, z: 0, yaw: 0 });
  d.taxi = { phase: "waiting", x: 0, z: 0, yaw: 0, speed: 0, t: 0, dest: { name: "Hotel", x: 900, z: 0 }, fee: 10 };
  M.applyDriveCommand(s, { a: "boardTaxi" }, world);
  ok(s.player.mode === "drive" && d.taxi.yaw === 0, "a taxi does not turn round on the spot as its passenger gets in");
  const run = (until) => {
    for (let t = 0; t < 8 && !until(); t += DT) tick();
  };
  run(() => d.taxi.t > 0.95);
  ok(Math.hypot(d.taxi.x, d.taxi.z) === 0, "it stands until they sit");
  run(() => d.taxi.t > 1.9);
  ok(Math.hypot(d.taxi.x, d.taxi.z) > 0.5, "and drives off before the picture fades");
  run(() => s.player.mode === "walk");
  const { x, z, yaw } = d.taxi;
  const c = M.carAt("taxi", "#111214", { x, y: 0, z, yaw });
  const door = c.doors[2];
  const at = M.onTilted({ x: 0, y: 0, z: 0, yaw: -yaw }, s.player.x - x, 0, s.player.z - z, spot());
  ok(
    at.x < -door.outside && Math.hypot(at.x + door.outside, at.z - door.front) > door.back - door.front + 0.2,
    `whoever is let out stands clear of the back door (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`,
  );
  for (let t = 0; t < 0.9; t += DT) tick();
  ok(d.taxi.x === x && d.taxi.z === z, "and the taxi waits for the door to shut");

  const sideOf = (t, p) => Math.sign((p.x - t.x) * Math.cos(t.yaw) - (p.z - t.z) * Math.sin(t.yaw));
  const letOut = (side, wallAt = 0) => {
    const s = M.newState();
    const d = M.driveOf(s);
    const w = { ...world, collide: (p, r) => r === 0.4 && sideOf(d.taxi, p) === wallAt };
    s.stats.money = 100;
    Object.assign(s.player, { mode: "walk", x: side * 2, z: 0, yaw: 0 });
    d.taxi = { phase: "waiting", x: 0, z: 0, yaw: 0, speed: 0, t: 0, dest: { name: "Hotel", x: 0, z: -900 }, fee: 10 };
    M.applyDriveCommand(s, { a: "boardTaxi" }, w);
    for (let t = 0; t < 8 && s.player.mode !== "walk"; t += DT) M.tickDrive(s, { forward: 0, right: 0 }, w, DT);
    return sideOf(d.taxi, s.player);
  };
  ok(letOut(1) === 1 && letOut(-1) === -1, "one gets out of a taxi on the side one got in by");
  ok(letOut(1, 1) === -1, "or on the other one when a wall is in the way");
}

{
  const board = (kind, paused) => {
    const c = { ...M.carAt(kind, "#b03020", { x: 0, y: 0, z: 0, yaw: 0 }), speed: 0 };
    const cmds = [];
    const net = {
      rideCar: () => c,
      client: { isOnline: true },
      remotes: { map: new Map([[2, { nick: "Aino" }]]) },
      seatsTaken: () => new Set([1]),
      seatLost: () => false,
    };
    const drive = Object.assign(Object.create(M.DriveSystem.prototype), {
      net,
      cmds,
      climbIn: new M.ClimbIn(),
      patience: { tick: () => false, reset() {} },
      d: { avatar: {}, world: { collide: () => false } },
      stood: { x: 1.9, y: 0, z: 0.6, yaw: 0 },
      rode: { car: M.newSeated(), seat: 0 },
      rideCamKind: kind,
      rideLostT: 0,
      rideOutSent: false,
      wasAboard: false,
      place() {},
      swingDoor() {},
    });
    const s = M.newState();
    s.player.mode = "drive";
    const d = M.driveOf(s);
    d.ride = { driver: 2, nick: "Aino", kind, seat: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0 };
    const frames = (n, paused = false) => {
      for (let i = 0; i < n; i++) {
        drive.updateRide(s, DT, paused);
        drive.climb(s, DT, null);
      }
    };
    frames(6);
    net.seatLost = (_driver, seat) => seat === 1;
    frames(5, paused);
    return { drive, d, net, cmds, frames };
  };
  const full = board("snowmobile", true);
  ok(!full.cmds.length, "a paused player is not put off a snowmobile");
  full.frames(5);
  ok(full.cmds.length === 1 && full.cmds[0].cmd.a === "hopOut" && !!full.cmds[0].cmd.why, "who lost the only seat gets off once, and is told why");
  const { ride } = full.d;
  full.d.ride = null;
  full.frames(1);
  full.d.ride = ride;
  full.net.seatLost = () => false;
  full.net.rideCar = () => null;
  full.frames(120);
  ok(full.cmds.length === 2 && full.cmds[1].cmd.a === "hopOut", "and on the next ride still gets off when the driver does");
  const van = board("van", true);
  const { climbIn } = van.drive;
  ok(!van.cmds.length && van.d.ride.seat === 2, "in a van there is another seat, also for a paused player");
  ok(climbIn.moving && climbIn.seat === 2 && climbIn.door === 3, `which one climbs into by the back door on the same side (${climbIn.door})`);
}

process.exit(bad ? 1 : 0);
