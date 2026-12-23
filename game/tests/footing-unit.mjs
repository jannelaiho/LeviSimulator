import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newPose } from "./src/npc/rig.ts";`,
      `export { HIP_H, HIP_X, LEG, SHIN, THIGH } from "./src/npc/skeleton.ts";`,
      `export { moved } from "./src/npc/body/motion.ts";`,
      `export { gaitTrack, idlePose, locoPose, newGait, walkPose } from "./src/npc/anim.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.url": '"file:///"' },
});
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {} }, location: { search: "", hash: "", href: "http://x/" } });
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const check = (ok, text) => {
  console.log(`${ok ? "ok" : "FAIL"} ${text}`);
  if (!ok) failed++;
};
const DT = 1 / 60;
const LOOK = () => ({ seed: 0.4, scale: 1, bulk: 1 });

/** Where the ankles are above the ground under the middle of the body, and how far ahead of it, from the angles alone. */
function ankles(p) {
  return ["L", "R"].map((s) => {
    const hip = p[`hip${s}`];
    const shin = hip - p[`knee${s}`];
    const ahead = M.THIGH * Math.sin(hip) + M.SHIN * Math.sin(shin);
    const down = M.THIGH * Math.cos(hip) + M.SHIN * Math.cos(shin);
    return { ahead, right: (s === "L" ? -1 : 1) * M.HIP_X, up: M.HIP_H - p.crouch - down };
  });
}

function walkOn(slopeAhead, slopeRight, speed, spotY = 0) {
  const flatLook = LOOK();
  const slopeLook = LOOK();
  const flat = new WeakMap();
  const tilted = new WeakMap();
  const groundAt = (x, z) => -z * slopeAhead + x * slopeRight;
  let worst = 0;
  let planted = 0;
  for (let i = 0; i < 240; i++) {
    const pose = speed ? M.walkPose(M.newPose(), i * 0.09, speed) : M.idlePose(M.newPose(), i * DT, 5, 0.3);
    const time = 10 + i * DT;
    const a = ankles(M.moved(flat, pose, flatLook, time).pose);
    const b = ankles(M.moved(tilted, { ...pose }, slopeLook, time, { groundAt, x: 0, y: spotY, z: 0, yaw: 0 }).pose);
    if (i < 60) continue;
    const low = Math.min(a[0].up, a[1].up);
    a.forEach((foot, n) => {
      if (foot.up > low + 0.02) return;
      planted++;
      worst = Math.max(worst, Math.abs(b[n].up - foot.up - (b[n].ahead * slopeAhead + b[n].right * slopeRight)));
    });
  }
  return { worst, planted };
}

const TWENTY = Math.tan((20 * Math.PI) / 180);
for (const [name, ahead, right, speed] of [
  ["walking up 20 degrees", TWENTY, 0, 2.1],
  ["walking down 20 degrees", -TWENTY, 0, 2.4],
  ["walking across 20 degrees", 0, TWENTY, 2.4],
  ["running up 10 degrees", 0.176, 0, 6],
  ["standing on 20 degrees", TWENTY, 0, 0],
]) {
  const { worst, planted } = walkOn(ahead, right, speed);
  check(planted > 50 && worst < 0.03, `${name}: planted feet are on the ground (worst ${(worst * 100).toFixed(1)} cm of ${planted})`);
}

{
  const pose = M.walkPose(M.newPose(), 1.1, 2.4);
  const plain = M.moved(new WeakMap(), pose, LOOK(), 5).pose;
  const spot = (y, groundAt) => ({ groundAt, x: 0, y, z: 0, yaw: 0 });
  const legs = (p) => [p.hipL, p.hipR, p.kneeL, p.kneeR, p.crouch, p.footPitch].map((v) => v.toFixed(6)).join();
  const slope = (_x, z) => -z * 0.3;
  check(
    legs(
      M.moved(
        new WeakMap(),
        pose,
        LOOK(),
        5,
        spot(0, () => 0),
      ).pose,
    ) === legs(plain),
    "flat ground leaves the legs as they were",
  );
  check(legs(M.moved(new WeakMap(), pose, LOOK(), 5, spot(1, slope)).pose) === legs(plain), "a jump over a slope leaves the legs as they were");
  check(
    legs(
      M.moved(
        new WeakMap(),
        pose,
        LOOK(),
        5,
        spot(0, (_x, z) => (z < -0.1 ? 2 : 0)),
      ).pose,
    ) === legs(plain),
    "a wall ahead is not a slope",
  );
  check(legs(M.moved(new WeakMap(), pose, LOOK(), 5, spot(0, slope)).pose) !== legs(plain), "a slope does change them");
}

{
  const bodies = new WeakMap();
  const look = LOOK();
  const pose = M.walkPose(M.newPose(), 1.1, 2.4);
  const groundAt = (_x, z) => -z * TWENTY;
  const at = (i, y) => M.moved(bodies, { ...pose }, look, 5 + i * DT, { groundAt, x: 0, y, z: 0, yaw: 0 }).pose.footPitch;
  let before = at(0, 0);
  for (let i = 1; i < 30; i++) before = at(i, 0);
  const planted = before;
  let snap = 0;
  for (let i = 30; i < 60; i++) {
    const now = at(i, Math.min(1, (i - 29) * 0.05));
    snap = Math.max(snap, Math.abs(now - before));
    before = now;
  }
  check(Math.abs(planted - before) > 0.2 && snap < 0.12, `a jump off a slope eases the feet level (at most ${snap.toFixed(2)} rad in a frame)`);
}

const liftOf = (p) => {
  const [l, r] = ankles(p);
  return Math.abs(l.up - r.up);
};
{
  let worst = 0;
  for (let start = 0; start < 20; start++) {
    const g = M.newGait(start * 0.33);
    let z = 0;
    let v = 2.4;
    const pose = M.newPose();
    for (let i = 0; i < 120 + 24; i++) {
      if (i >= 120) v *= Math.exp(-12 * DT);
      z -= v * DT;
      M.gaitTrack(g, 0, z, 0, DT);
    }
    M.locoPose(pose, g, 3, 5, 0.3);
    worst = Math.max(worst, liftOf(pose));
  }
  check(worst < 0.03, `0.4 s after stopping no foot hangs in the air, wherever in the step (worst ${(worst * 100).toFixed(1)} cm)`);
}
{
  const turned = M.newGait();
  const still = M.newGait();
  let highest = 0;
  for (let i = 0; i < 60; i++) {
    M.gaitTrack(turned, 0, 0, i * DT * 4, DT);
    M.gaitTrack(still, 0, 0, 0, DT);
    highest = Math.max(highest, liftOf(M.locoPose(M.newPose(), turned, 1, 5, 0.3)));
  }
  check(turned.phase > Math.PI && highest > 0.03, `turning on the spot takes steps (${(highest * 100).toFixed(1)} cm high)`);
  check(still.phase === 0, "standing still takes none");
}
{
  let highest = 0;
  for (let i = 0; i < 60; i++) {
    const p = M.walkPose(M.newPose(), i * 0.11, 2.4);
    highest = Math.max(highest, p.shL + p.elbowL, p.shR + p.elbowR);
  }
  check(highest < 1, `a brisk walk keeps the forearm well below level (${highest.toFixed(2)} rad)`);
}
{
  const flat = M.newGait();
  const hill = M.newGait();
  for (let i = 0; i < 120; i++) {
    M.gaitTrack(flat, 0, -i * 0.035, 0, DT, 0, 12, 0);
    M.gaitTrack(hill, 0, -i * 0.035, 0, DT, 0, 12, i * 0.035 * TWENTY);
  }
  check(hill.steep > 0.8 && flat.steep === 0, "a hill counts as steep, the flat does not");
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
