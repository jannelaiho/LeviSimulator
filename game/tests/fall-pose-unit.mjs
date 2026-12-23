import { build } from "./helpers/build.mjs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const out = await build({
  stdin: {
    contents: [`export { FallAnim, groundNormal } from "./src/npc/ragdoll.ts";`, `export { newPose } from "./src/npc/rig.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { FallAnim, groundNormal, newPose } = M;
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};
const input = (overrides = {}) => ({
  vx: 0,
  vz: -7,
  air: 0,
  lieYaw: 0,
  back: true,
  getUp: -1,
  roll: false,
  skiFall: false,
  nx: 0,
  ny: 1,
  nz: 0,
  ...overrides,
});
const sample = (anim, state, time) => {
  anim.apply(state, 0, 1, time);
  return state;
};
const ski = new FallAnim(0, 0.42);
const plain = new FallAnim(0, 0.42);
const skiPose = newPose();
const plainPose = newPose();
ski.kick(3);
plain.kick(3);
ski.update(1 / 60, input({ skiFall: true }));
plain.update(1 / 60, input());
sample(ski, skiPose, 1 / 60);
sample(plain, plainPose, 1 / 60);
check(skiPose.elbowL > plainPose.elbowL && skiPose.kneeL > plainPose.kneeL, "ski fall braces elbows and knees before impact");

const left = new FallAnim(0, 0.42);
const right = new FallAnim(0, 0.42);
const leftPose = newPose();
const rightPose = newPose();
for (let i = 0; i < 40; i++) {
  left.update(1 / 60, input({ vx: -5, vz: -5, skiFall: true }));
  right.update(1 / 60, input({ vx: 5, vz: -5, skiFall: true }));
}
sample(left, leftPose, 2 / 3);
sample(right, rightPose, 2 / 3);
check(leftPose.torsoRoll * rightPose.torsoRoll < 0, "slide body response mirrors with the direction of travel");

const landing = new FallAnim(0, 0.2);
const landedPose = newPose();
let previous = newPose();
let maxStep = 0;
let finite = true;
for (let i = 0; i < 90; i++) {
  const air = i < 12 ? 0.8 : 0;
  landing.update(1 / 60, input({ vx: 6, vz: -3, air, skiFall: true }));
  const current = sample(landing, newPose(), i / 60);
  for (const key of ["torsoPitch", "torsoRoll", "headPitch", "shL", "shR", "elbowL", "elbowR", "kneeL", "kneeR", "rootX", "rootY", "rootZ"])
    finite &&= Number.isFinite(current[key]);
  if (i > 0)
    for (const key of ["torsoPitch", "headPitch", "shL", "shR", "elbowL", "elbowR", "kneeL", "kneeR"])
      maxStep = Math.max(maxStep, Math.abs(current[key] - previous[key]));
  previous = current;
  if (i === 89) Object.assign(landedPose, current);
}
check(finite, "fall pose and root offsets stay finite through impact and slide");
check(landedPose.elbowR > 0.7 && landedPose.armOutR > 0.5, "settled ski slide keeps the right arm bent and clear of the snow");
check(maxStep < 0.55, `impact transitions stay continuous (largest joint step ${maxStep.toFixed(3)})`);

landing.update(1 / 60, input({ vx: 2, vz: -1, getUp: 0, skiFall: true }));
const beforeUp = sample(landing, newPose(), 1.52);
landing.update(1 / 60, input({ vx: 1.9, vz: -0.95, getUp: 0.02, skiFall: true }));
const afterUp = sample(landing, newPose(), 1.54);
check(
  Math.abs(beforeUp.torsoPitch - afterUp.torsoPitch) < 0.2 && Math.abs(beforeUp.shL - afterUp.shL) < 0.2,
  "recovery starts from the settled fall pose without snapping",
);

const lateApply = new FallAnim(0, 0.61);
lateApply.kick(3);
lateApply.update(1 / 60, input({ air: 0.8, skiFall: true }));
lateApply.update(1 / 60, input({ air: 0, skiFall: true }));
const latePose = sample(lateApply, newPose(), 2 / 60);
check(
  Object.values(latePose).every((value) => typeof value !== "number" || Number.isFinite(value)),
  "late first pose stays finite across air-to-ground before first render",
);
lateApply.reset(0);
lateApply.update(1 / 60, input({ air: 0.8, skiFall: true }));
lateApply.update(1 / 60, input({ air: 0, skiFall: true }));
check(
  Object.values(sample(lateApply, newPose(), 2 / 60)).every((value) => typeof value !== "number" || Number.isFinite(value)),
  "reset fall clears prior pose history",
);

const normal = { nx: 0, ny: 0, nz: 0 };
groundNormal((x, z) => x * 0.2 + z * 0.1, 0, 0, normal);
check(
  Number.isFinite(normal.nx + normal.ny + normal.nz) && Math.abs(Math.hypot(normal.nx, normal.ny, normal.nz) - 1) < 1e-6,
  "terrain alignment uses a finite unit normal",
);

if (failed) process.exitCode = 1;
