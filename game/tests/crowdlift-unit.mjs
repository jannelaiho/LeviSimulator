import { readFileSync } from "node:fs";
import { F, MODES } from "../src/net/protocol.ts";
import { CrowdPlayer, liftRide } from "./e2e/helpers/crowd.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const { lifts } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
let now = 0;
performance.now = () => now;

for (const type of ["chair_lift", "gondola", "t-bar"]) {
  const lift = lifts.find((l) => l.type === type);
  const ride = await liftRide(lift.id);
  const p = new CrowdPlayer(0, "lift", null, { ride, wait: true });
  const at = (seconds) => {
    now = seconds * 1000;
    const s = p.state();
    return { x: s[0] / 100, y: s[1] / 100, z: s[2] / 100, mode: MODES[s[4]], speed: s[5] / 100, flags: s[7] };
  };
  const [bx, bz] = lift.points[0];
  const [tx, tz] = lift.points.at(-1);
  const waiting = at(30);
  ok(waiting.mode === "walk" && Math.hypot(waiting.x - bx, waiting.z - bz) < 1, `${type}: waits at the bottom`);
  p.board();
  const early = at(40);
  const later = at(50);
  const went = Math.hypot(later.x - early.x, later.y - early.y, later.z - early.z);
  ok(early.mode === "lift" && Math.abs(went - ride.speed * 10) < ride.speed, `${type}: goes at the lift's speed (${went.toFixed(1)} m in 10 s)`);
  ok(!!(early.flags & F.seated) === (type !== "t-bar") && !!(early.flags & F.gondola) === (type === "gondola"), `${type}: sits as a player does`);
  const top = at(10_000);
  ok(top.mode === "ski" && !top.speed && Math.hypot(top.x - tx, top.z - tz) < 60, `${type}: gets off at the top`);
}
process.exit(bad ? 1 : 0);
