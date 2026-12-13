// Node unit checks for the tow rope (src/tow): the wire code and the rope spring.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/tow/wire.ts"; export * from "./src/tow/rope.ts"; export { xcSafe, validState, MODES } from "./src/net/protocol.ts"; export { sledToWire, sledFromWire } from "./src/sledhill/wire.ts";`,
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

// simulate: a skier on a rope behind a snowmobile at 8 m/s ends up following at about its speed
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

// hook sits behind the vehicle
const h = M.hookOf(10, 10, 0, { x: 0, z: 0 });
ok(Math.abs(h.x - 10) < 1e-9 && h.z > 10, "hook is behind a vehicle facing -z");

if (fails) process.exit(1);
console.log("tow-unit ok");
