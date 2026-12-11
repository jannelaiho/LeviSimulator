// Node unit checks for ski / snowboard carrying and equip / unequip poses.
import { BOARD_STANCE_YAW, boardOnShoulder, equipmentBoardYaw, equipmentPose, skisOnShoulder } from "../src/npc/equipment.ts";
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { F, validState } from "../src/net/protocol.ts";

// boardPose lives beside the three.js rig, so it is bundled to a file the way charlook-unit loads the rig.
const dir = mkdtempSync(join(tmpdir(), "levi-equipment-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [`import "./src/render/flagSim.ts";`, `export { boardPose } from "./src/npc/anim.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { boardPose } = await import(pathToFileURL(outfile));
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

const pose = () => ({
  rootPitch: 0,
  rootRoll: 0,
  rootY: 0,
  rootYaw: 0,
  rootX: 0,
  rootZ: 0,
  crouch: 0,
  pelvisYaw: 0,
  torsoPitch: 0,
  torsoRoll: 0,
  torsoYaw: 0,
  headPitch: 0,
  headYaw: 0,
  hipL: 0,
  hipR: 0,
  legOutL: 0,
  legOutR: 0,
  kneeL: 0,
  kneeR: 0,
  footPitch: 0,
  footL: 0,
  footR: 0,
  shL: 0,
  shR: 0,
  armOutL: 0,
  armOutR: 0,
  elbowL: 0,
  elbowR: 0,
  twistL: 0,
  twistR: 0,
  poleL: 0,
  poleR: 0,
  skiYawL: 0,
  skiYawR: 0,
  skis: 0,
  poles: false,
  board: false,
  boardCarry: false,
  sled: false,
  cup: false,
  badge: false,
  akja: false,
  shovel: false,
  phone: false,
  flag: false,
  counter: false,
  expr: 0,
  xc: false,
  xcSkiL: 0,
  xcSkiR: 0,
});

let p = pose();
boardOnShoulder(p);
ok(p.boardCarry && !p.board && p.skis === 0 && !p.poles, "a carried snowboard is attached to the shoulder, not the feet");
p.poles = true;
skisOnShoulder(p);
ok(!p.board && !p.boardCarry && p.skis === 2 && !p.poles, "switching to skis clears the snowboard and pole carry states");

p = pose();
equipmentPose(p, false, true, 0.1);
ok(p.skis === 2 && !p.board, "putting skis on starts with the pair on the shoulder");
equipmentPose(p, false, true, 0.8);
ok(p.skis === 1 && p.poles, "putting skis on ends with the pair and poles on the feet");
p = pose();
equipmentPose(p, true, false, 0.1);
ok(p.board && !p.boardCarry, "taking a snowboard off starts with it on the feet");
equipmentPose(p, true, false, 0.8);
ok(p.boardCarry && !p.board && p.skis === 0 && !p.poles, "taking a snowboard off ends with it on the shoulder");

ok(near(equipmentBoardYaw(true, 0), 0) && near(equipmentBoardYaw(true, 1), BOARD_STANCE_YAW), "snowboard equip turns from travel to riding stance");
ok(near(equipmentBoardYaw(false, 0), BOARD_STANCE_YAW) && near(equipmentBoardYaw(false, 1), 0), "snowboard unequip turns back out of riding stance");

// The rig faces local -Z and a positive yaw turns it left (three.js Y rotation). boardPose turns the torso and head
// by +torsoYaw +headYaw, so in the riding stance they must end up looking down the board's direction of travel.
const ride = pose();
boardPose(ride, 0, 0, 0, 0);
const look = BOARD_STANCE_YAW + ride.torsoYaw + ride.headYaw;
ok(Math.abs(look) < 0.35, `a riding snowboarder looks along the board, not back up the hill (${look.toFixed(2)} rad off)`);
// Steering right (positive lean) must lean the rider into a right turn: with the body facing right of travel that
// is a forward lean, a negative rootPitch.
boardPose(ride, 0.6, 0, 0, 0);
ok(ride.rootPitch < 0 && Math.cos(BOARD_STANCE_YAW + Math.PI / 2) > 0.99, "a right carve leans the rider towards the right of travel");

const wire = validState([0, 0, 0, 0, 1, 0, 0, F.hasSkis | F.board, 0, 0, 0, ""]);
ok(wire && (wire[7] & F.board) !== 0 && (wire[7] & F.hasSkis) !== 0, "the snowboard capability bit survives state validation");

if (bad) {
  console.log(`SOME FAILED (${bad})`);
  process.exit(1);
}
console.log("ALL OK");
