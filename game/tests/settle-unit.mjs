import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { Settle } from "./src/player/settle.ts"; export { newPose } from "./src/npc/rig.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { Settle, newPose } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;

/** Plays a change of seat; `here` is what is drawn each frame. */
function play(settle, seated, to, reach, frames = 240) {
  const path = [];
  for (let i = 0; i < frames; i++) {
    const on = settle.step(DT, seated, to.x, to.z, to.yaw, reach);
    const at = on ? settle.at : to;
    path.push({ x: at.x, z: at.z, yaw: at.yaw, k: settle.k, on });
  }
  return path;
}
const longest = (from, path) => {
  let most = 0;
  let last = from;
  for (const p of path) {
    most = Math.max(most, Math.hypot(p.x - last.x, p.z - last.z));
    last = p;
  }
  return most;
};
const seconds = (path) => path.filter((p) => p.on).length * DT;

const seat = { x: 0, z: 0, yaw: 0 };
for (const [name, from] of Object.entries({
  "from behind": { x: 0.2, z: 0.9, yaw: 0 },
  "from the side": { x: 0.8, z: 0, yaw: 1.5 },
  "from the front, facing it": { x: 0, z: -0.8, yaw: Math.PI },
  "from as far as a seat is offered": { x: 1.8, z: 1.2, yaw: 2 },
})) {
  const settle = new Settle();
  settle.step(DT, false, from.x, from.z, from.yaw);
  const down = play(settle, true, seat, 0.32);
  const end = down.at(-1);
  ok(!end.on && end.k === 1, `${name}: ends seated`);
  ok(seconds(down) < 1.4, `${name}: seated in ${seconds(down).toFixed(2)} s`);
  ok(longest(from, down) < 0.12, `${name}: no jump (longest step ${longest(from, down).toFixed(3)} m)`);
  ok(
    down.every((p, i) => !i || p.k >= down[i - 1].k),
    `${name}: goes down once`,
  );
  if (from.z > 0.5) {
    const crossing = down.find((p) => p.z < 0.1);
    ok(Math.hypot(crossing.x, crossing.z) > 0.25, `${name}: walks round the seat, not through it`);
  }
  const beside = { x: 0.5, z: -0.3, yaw: 0.4 };
  const up = play(settle, false, beside, 0.32);
  ok(!up.at(-1).on && up.at(-1).k === 0 && longest(seat, up) < 0.12, `${name}: up again without a jump`);
}

{
  const settle = new Settle();
  settle.step(DT, false, 0, -0.6, 0);
  const down = play(settle, true, seat, 0.32, 30);
  const half = down.at(-1);
  const up = play(settle, false, { x: 0, z: -0.55, yaw: 0 }, 0.32);
  ok(half.on && longest(half, up) < 0.08, "changing your mind half way does not jump");
  ok(Math.abs(up[0].k - half.k) < 0.15, `nor does the pose (${half.k.toFixed(2)} to ${up[0].k.toFixed(2)})`);
}
{
  const settle = new Settle();
  settle.step(DT, false, 40, 40, 0);
  ok(!settle.step(DT, true, 0, 0, 0) && settle.k === 1, "put on a seat far away: seated at once");
  settle.reset();
  ok(!settle.step(DT, false, 0.3, 0, 0) && settle.k === 0, "and after a reset, standing at once");
}
{
  const settle = new Settle();
  settle.step(DT, false, 0, -0.5, 0);
  const sat = newPose();
  sat.hipL = sat.hipR = 1.4;
  sat.crouch = 0.4;
  let bent = 0;
  let finite = true;
  for (let i = 0; i < 240 && settle.step(DT, true, 0, 0, 0, 0.32); i++) {
    const p = newPose();
    settle.pose(p, sat);
    bent = Math.max(bent, p.torsoPitch);
    finite &&= Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v));
  }
  ok(finite, "every joint has a number");
  ok(bent > 0.4 && bent < 0.9, `leans forward on the way down (${bent.toFixed(2)})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
