import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/tow/wire.ts"; export * from "./src/tow/rope.ts"; export { xcSafe, validState, MODES } from "./src/net/protocol.ts"; export { sledToWire, sledFromWire } from "./src/sledhill/wire.ts"; export * from "./src/sim/towLoad.ts"; export { stillFor, catchUpScale, pulledHeading, newSled, newCtl, newEvents, stepSled, TOBOGGAN } from "./src/sledhill/physics.ts";`,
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
let fails = 0;
const ok = (c, m) => {
  if (!c) {
    fails++;
    console.log("FAIL", m);
  }
};

// wire: round trip, never an XC code, survives the server's check, other clients' codes are not read as a tow
for (const id of [0, 1, 77, 4095]) {
  const v = M.towToWire(id);
  ok(M.towFromWire(v) === id, `round trip ${id}`);
  ok((v & (1 << 23)) === 0, "never the XC bit");
  ok(M.xcSafe(M.MODES.indexOf("ski"), 0, v) === v, "server passes it in ski mode");
  ok(M.sledFromWire(v) === null, "not a sled code");
}
ok(M.towFromWire(0) === -1 && M.towFromWire(M.sledToWire({ kind: 0 })) === -1, "plain and sled codes are no tow");

// rope: slack inside the length, pulls towards the hook beyond it, capped, never pushes
const o = { ax: 0, az: 0, dist: 0 };
M.ropePull(0, 0, 0, 0, 0, -M.ROPE_LEN + 0.5, 0, 0, o);
ok(o.ax === 0 && o.az === 0, "slack rope does not pull");
M.ropePull(0, 0, 0, 0, 0, -(M.ROPE_LEN + 2), 0, 0, o);
ok(o.az < 0 && Math.abs(o.ax) < 1e-9, "taut rope pulls towards the hook");
M.ropePull(0, 0, 0, 0, 0, -(M.ROPE_LEN + 50), 0, 0, o);
ok(Math.hypot(o.ax, o.az) <= 26 + 1e-9, "pull is capped");
M.ropePull(0, 0, 0, -12, 0, -(M.ROPE_LEN + 1), 0, 0, o);
ok(o.az <= 0 && o.az > -1000, "a skier running over the hook is not pushed back");

let z = 0,
  vz = 0,
  hz = -6;
const v = 8;
for (let i = 0; i < 600; i++) {
  hz -= v / 60;
  M.ropePull(0, z, 0, vz, 0, hz, 0, -v, o);
  vz += o.az / 60;
  z += vz / 60;
}
ok(Math.abs(vz + v) < 1.5, `towed skier matches speed (${vz.toFixed(2)})`);
ok(Math.abs(z - hz) < M.ROPE_LEN + 1.5, `towed skier stays near the rope length (${(z - hz).toFixed(2)})`);

const h = M.hookOf(10, 10, 0, { x: 0, z: 0 });
ok(Math.abs(h.x - 10) < 1e-9 && h.z > 10, "hook is behind a vehicle facing -z");

for (const kind of [0, 1])
  for (const id of [0, 5, 4095]) {
    const v = M.sledToWire({ kind, color: 3, towedBy: id, spinRate: 2, lean: 0.5, brake: true });
    const w = M.sledFromWire(v);
    ok(w && w.towedBy === id && w.kind === kind && w.color === 3, `towed sled round trip ${kind}/${id}`);
    ok(w && !w.passenger && !w.carry && w.spinRate === 0 && w.lean === 0, "a towed sled is an ordinary sled to the sled hill");
    ok(M.towerOf(v) === id, "towerOf reads a towed sled");
    ok((v & (1 << 23)) === 0 && M.xcSafe(M.MODES.indexOf("ski"), 0, v) === v, "server passes it in ski mode");
  }
for (const w of [{ kind: 0 }, { kind: 1, spinRate: 3, lean: -1 }, { kind: 0, passenger: true, driver: 9 }, { kind: 1, carry: true }]) {
  const v = M.sledToWire(w);
  ok(M.towerOf(v) === -1 && M.sledFromWire(v).towedBy === -1, "ordinary sled codes are no tow");
}
ok(M.towerOf(M.towToWire(42)) === 42 && M.towerOf(0) === -1, "towerOf reads skier tow codes and plain ones");

// driver load: each towed rider costs speed and acceleration, never below the floor
ok(M.towSpeedScale(0) === 1 && M.towAccelScale(0) === 1, "no riders, no load");
ok(M.towSpeedScale(2) < M.towSpeedScale(1) && M.towAccelScale(2) < M.towAccelScale(1), "more riders, more load");
ok(M.towAccelScale(1) < M.towSpeedScale(1), "acceleration suffers more than top speed");
ok(M.towSpeedScale(9) >= 0.6 && M.towAccelScale(9) >= 0.4, "load has a floor");

ok(M.towableKind("snowmobile") && M.towableKind("snowcat") && !M.towableKind("car"), "snowmobiles and the groomer are towable");
ok(!M.towableKind("car") && !M.towableKind("kicksled"), "other vehicles never carry a rope");
ok(M.hookBack("snowcat") > M.hookBack("snowmobile"), "the groomer's hitch is further back");
ok(
  M.grabMaxSpeed("snowcat") < M.grabMaxSpeed("snowmobile") && M.towMaxSpeed("snowcat") < M.towMaxSpeed("snowmobile"),
  "the groomer has slower grab and slip limits",
);
const hc = M.hookOf(0, 0, 0, { x: 0, z: 0 }, M.hookBack("snowcat"));
ok(Math.abs(hc.z - M.hookBack("snowcat")) < 1e-9, "hookOf takes a hitch distance");

ok(M.canGrab("snowmobile", 3, 1, -2, 0), "grab from behind, slow, in reach");
ok(!M.canGrab("snowmobile", 8, 1, -2, 0), "too fast to grab");
ok(!M.canGrab("snowmobile", 3, 1, 0.5, 0), "beside or in front is a passenger seat, not a rope");
ok(!M.canGrab("snowmobile", 3, 4, -2, 0), "out of reach");
ok(!M.canGrab("snowmobile", 3, 1, -2, M.MAX_TOWED), "rope is full");
ok(M.canGrab("snowcat", 1, 1, -2, 0), "groomer can be grabbed");
ok(!M.canGrab("snowcat", 5, 1, -2, 0), "groomer grab limit is lower");
ok(M.mustRelease("snowmobile", M.TOW_MAX_SPEED + 1, 5) && M.mustRelease("snowmobile", 1, M.ROPE_SNAP + 1), "slip and snap release");
ok(!M.mustRelease("snowmobile", 5, 5) && !M.mustRelease("snowcat", 1, 1), "no release in normal towing");

ok(M.pullYaw({ ax: 0, az: 0, dist: 1 }) === null, "a slack rope turns nothing");
ok(
  Math.abs(M.pullYaw({ ax: 0, az: -5, dist: 6 })) < 1e-9 && Math.abs(M.pullYaw({ ax: -5, az: 0, dist: 6 }) - Math.PI / 2) < 1e-9,
  "a taut rope points the way it pulls",
);

const at = (x, z) => ({ x, z });
ok(M.isReversing(at(0, 0), at(0, 0.05), 0, 2, false), "a hook moving +z behind a machine facing -z is reversing");
ok(!M.isReversing(at(0, 0), at(0, -0.05), 0, 2, true), "a hook moving the way the machine faces is not");
ok(M.isReversing(at(0, 0), at(0.05, 0), Math.PI / 2, 2, false), "the machine's heading decides, not the compass");
ok(M.isReversing(at(0, 0), at(0, 0), 0, 2, true) && !M.isReversing(at(0, 0), at(0, 0), 0, 2, false), "a repeated pose keeps the last direction");
ok(!M.isReversing(at(0, 0), at(0, 0.05), 0, 12, true), "a late packet that steps a fast machine back is not reversing");

ok(M.isReversing(at(0, 0), at(0, 0.1), 0, 6, false), "rolling backwards down a slope is still reversing");
for (const hz of [30, 60, 144]) {
  const p = at(0, 0);
  let rev = false;
  for (let i = 1; i <= hz; i++) rev = M.isReversing(p, at(0, (i * 0.4) / hz), 0, 0.4, rev);
  ok(rev, `slow reversing is noticed at ${hz} steps a second`);
}
{
  const p = at(0, 0),
    q = { ax: 0, az: 0, dist: 0 };
  let z = -4,
    vz = 0,
    hz2 = 0,
    rev = false;
  for (let i = 0; i < 600; i++) {
    hz2 += 3 / 60;
    rev = M.isReversing(p, at(0, hz2), 0, 3, rev);
    M.ropePull(0, z, 0, vz, 0, hz2, 0, rev ? 3 : -3, q);
    vz += q.az / 60;
    z += vz / 60;
  }
  ok(Math.abs(vz - 3) < 0.7 && hz2 - z < M.ROPE_LEN + 1, `a skier follows a machine at full reverse (${vz.toFixed(2)} m/s, ${(hz2 - z).toFixed(2)} m)`);
}

ok(M.stillFor(1, 0, true, false, 0.5) === 1.5 && M.stillFor(1, 2, true, false, 0.5) === 0, "a sled that stands still counts towards getting up");
ok(M.stillFor(1, 0, true, true, 0.5) === 0, "but not while it hangs on a rope, so letting go does not end the ride at once");
ok(M.catchUpScale(36, 0) * 36 <= 2.001 && M.catchUpScale(9, 9) === 1, "sitting down behind a driver is not read as speed");

const skiCode = (v) => ({ cur: { mode: "ski", vcol: v } });
const hostSled = M.sledToWire({ kind: 0, towedBy: 7 });
const seated = M.sledToWire({ kind: 0, passenger: true, driver: 5 });
const remotes = new Map([
  [5, skiCode(hostSled)],
  [6, skiCode(seated)],
  [8, skiCode(M.towToWire(7))],
]);
ok(M.towedRiders(remotes, 7, 1, -1) === 3, "a sled rider, the passenger on it and a skier all load the driver");
ok(M.towedRiders(new Map([[6, skiCode(seated)]]), 7, 1, -1) === 0, "a passenger on a sled nobody tows adds no load");
ok(M.towedRiders(new Map([[5, skiCode(hostSled)]]), 9, 1, -1) === 0, "riders of another driver's rope do not count");
ok(M.towedRiders(new Map([[6, skiCode(M.sledToWire({ kind: 0, passenger: true, driver: 1 }))]]), 7, 1, 7) === 2, "my own tow and my passenger both count");
ok(
  M.towedRiders(new Map([[6, skiCode(M.sledToWire({ kind: 0, passenger: true, driver: 1 }))]]), 7, 1, -1) === 0,
  "my passenger adds nothing when I am not towed",
);
ok(M.towedRiders(new Map([[5, { cur: { mode: "walk", vcol: hostSled } }]]), 7, 1, -1) === 0, "only skiing players count");

const together = (map, host, towing, other) => M.ridesTogether(new Map(map), 1, host, towing, other);
const myPassenger = [6, skiCode(M.sledToWire({ kind: 0, passenger: true, driver: 1 }))];
ok(together([[8, skiCode(M.towToWire(7))]], -1, 7, 8), "two skiers on one rope ride together");
ok(!together([[8, skiCode(M.towToWire(9))]], -1, 7, 8), "skiers on different ropes do not");
ok(!together([[8, skiCode(0)]], -1, -1, 8) && !together([], -1, 7, 8), "untowed or unknown players do not");
ok(together([[5, skiCode(M.sledToWire({ kind: 0 }))]], 5, -1, 5), "a passenger rides with the sled's driver");
ok(together([myPassenger], -1, -1, 6), "and the driver with the passenger");
ok(together([...remotes], -1, 7, 6) && !together([...remotes], -1, -1, 6), "a towed sled's passenger rides with the skier on the same rope");
ok(together([...remotes], 5, -1, 8), "and the skier with the passenger");
ok(!together([[8, { cur: { mode: "walk", vcol: M.towToWire(7) } }]], -1, 7, 8), "a player on foot rides with nobody");

{
  const flat = {
    heightAt: () => 0,
    normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
    collide: () => false,
    pisteAt: () => true,
    isOnRoad: () => false,
  };
  const dt = 1 / 60;
  let spills = 0;
  for (let run = 0; run < 20; run++) {
    const b = M.newSled(M.TOBOGGAN, 900, 0, 904, 0);
    const car = { x: 900, z: 900, yaw: 0 };
    const [ctl, ev, pull, hook] = [M.newCtl(), M.newEvents(), { ax: 0, az: 0, dist: 0 }, { x: 0, z: 0 }];
    for (let t = 0; t < 20 && !ev.spill; t += dt) {
      const v = Math.min(12, t * 4);
      car.yaw += Math.cos(t * 1.2) * 0.7 * dt;
      const [vx, vz] = [-Math.sin(car.yaw) * v, -Math.cos(car.yaw) * v];
      car.x += vx * dt;
      car.z += vz * dt;
      M.hookOf(car.x, car.z, car.yaw, hook);
      M.ropePull(b.x, b.z, b.vx, b.vz, hook.x, hook.z, vx, vz, pull);
      b.vx += pull.ax * dt;
      b.vz += pull.az * dt;
      const yaw = M.pullYaw(pull);
      if (yaw !== null) b.heading = M.pulledHeading(b, yaw, dt);
      M.stepSled(b, ctl, flat, dt, ev);
    }
    if (ev.spill) spills++;
  }
  ok(spills === 0, `a sled behind a weaving snowmobile stays upright (${spills} of 20 spilled)`);
}

const mates = new Map([...remotes, [4, skiCode(0)], [3, { cur: { mode: "walk", vcol: M.towToWire(7) } }]]);
ok(
  [5, 6, 8].every((id) => M.hangsFrom(mates, 7, id)),
  "a sled, the passenger on it and a skier hang from their own driver, who cannot run them over",
);
ok(
  ![5, 6, 8].some((id) => M.hangsFrom(mates, 9, id)) && ![3, 4, 99].some((id) => M.hangsFrom(mates, 7, id)),
  "another driver, or somebody without a rope, has no such luck",
);

ok(M.mateSpread(0.5, 0, false) < 0 && M.mateSpread(-0.5, 0, false) > 0, "rope mates drift away from each other");
ok(M.mateSpread(0, 0, true) === -M.mateSpread(0, 0, false), "mates on the same line pick opposite sides");
ok(M.mateSpread(2, 0, true) === 0 && M.mateSpread(0.2, 6, true) === 0, "mates with room are left alone");
const sliding = (v, heading = 0) => ({ vx: 0, vz: -v, heading });
const turned = (b, pull, s) => {
  for (let t = 0; t < s; t += 1 / 60) b.heading = M.pulledHeading(b, pull, 1 / 60);
  return b.heading;
};
ok(Math.abs(turned(sliding(0), 2, 3) - 2) < 0.01, "a standing sled turns all the way to the rope");
ok(Math.abs(turned(sliding(12), 0.1, 3) - 0.1) < 0.01, "a fast sled follows a small pull");
for (const pull of [1.5, -1.5, 3]) {
  const b = sliding(12);
  turned(b, pull, 3);
  ok(
    Math.abs(Math.sin(b.heading) * 12) < 3.05 && Math.sign(b.heading) === Math.sign(pull),
    `a fast sled pulled ${pull} rad sideways turns that way without sliding sideways`,
  );
}
if (fails) process.exit(1);
console.log("tow-unit ok");
