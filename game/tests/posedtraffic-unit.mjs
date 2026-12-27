import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { drivePosed } = await bundleWorld(`export { drivePosed } from "./src/npc/vehicles.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b) => Math.abs(a - b) < 1e-6;

const straight = { x: 0, z: 0, yaw: 0, v: 6 };
for (let i = 0; i < 60; i++) drivePosed(straight, 0, 1 / 60);
ok(near(straight.x, 0) && near(straight.z, -6) && straight.yaw === 0, "without a turn it drives straight on, towards -z at yaw 0");

const left = { x: 0, z: 0, yaw: 0, v: 6 };
for (let i = 0; i < 60; i++) drivePosed(left, Math.PI / 2, 1 / 60);
ok(near(left.yaw, Math.PI / 2), "a turn is radians a second");
ok(left.x < -3 && left.z < -3, "a positive turn goes to the left of the way it set out");

const right = { x: 0, z: 0, yaw: 0, v: 6 };
for (let i = 0; i < 60; i++) drivePosed(right, -Math.PI / 2, 1 / 60);
ok(near(right.x, -left.x) && near(right.z, left.z), "a negative turn mirrors it to the right");

process.exit(bad ? 1 : 0);
