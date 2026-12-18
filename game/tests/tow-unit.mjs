import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/tow/wire.ts"; export * from "./src/tow/rope.ts"; export { xcSafe, validState, MODES } from "./src/net/protocol.ts"; export { sledToWire, sledFromWire } from "./src/sledhill/wire.ts"; export * from "./src/sim/towLoad.ts";`,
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

ok(M.towableKind("snowmobile", false) && !M.towableKind("snowcat", false) && M.towableKind("snowcat", true), "the groomer is towable only with its flag");
ok(!M.towableKind("car", true) && !M.towableKind("kicksled", true), "other vehicles never carry a rope");
ok(M.hookBack("snowcat") > M.hookBack("snowmobile"), "the groomer's hitch is further back");
ok(
  M.grabMaxSpeed("snowcat") < M.grabMaxSpeed("snowmobile") && M.towMaxSpeed("snowcat") < M.towMaxSpeed("snowmobile"),
  "the groomer has slower grab and slip limits",
);
const hc = M.hookOf(0, 0, 0, { x: 0, z: 0 }, M.hookBack("snowcat"));
ok(Math.abs(hc.z - M.hookBack("snowcat")) < 1e-9, "hookOf takes a hitch distance");

ok(M.canGrab("snowmobile", false, 3, 1, -2, 0), "grab from behind, slow, in reach");
ok(!M.canGrab("snowmobile", false, 8, 1, -2, 0), "too fast to grab");
ok(!M.canGrab("snowmobile", false, 3, 1, 0.5, 0), "beside or in front is a passenger seat, not a rope");
ok(!M.canGrab("snowmobile", false, 3, 4, -2, 0), "out of reach");
ok(!M.canGrab("snowmobile", false, 3, 1, -2, M.MAX_TOWED), "rope is full");
ok(!M.canGrab("snowcat", false, 1, 1, -2, 0) && M.canGrab("snowcat", true, 1, 1, -2, 0), "groomer needs its flag");
ok(!M.canGrab("snowcat", true, 5, 1, -2, 0), "groomer grab limit is lower");
ok(M.mustRelease("snowmobile", false, M.TOW_MAX_SPEED + 1, 5) && M.mustRelease("snowmobile", false, 1, M.ROPE_SNAP + 1), "slip and snap release");
ok(!M.mustRelease("snowmobile", false, 5, 5) && M.mustRelease("snowcat", false, 1, 1), "no release in normal towing; groomer without flag releases");

const prev = { x: 0, z: 0 },
  vel = { x: 0, z: 0 },
  cur = { x: 0, z: 0 };
M.smoothVelocity(prev, cur, 1 / 60, vel, false);
ok(vel.x === 0 && vel.z === 0, "first sample has no velocity");
for (let i = 1; i <= 120; i++) {
  cur.z = i * (3 / 60);
  M.smoothVelocity(prev, cur, 1 / 60, vel, true);
}
ok(Math.abs(vel.z - 3) < 0.1, `reversing hook is measured moving +z (${vel.z.toFixed(2)})`);
cur.z += 50;
M.smoothVelocity(prev, cur, 1 / 60, vel, true);
ok(vel.x === 0 && vel.z === 0, "a teleporting hook is not read as speed");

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
if (fails) process.exit(1);
console.log("tow-unit ok");
