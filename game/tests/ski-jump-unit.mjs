import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { friendState } from "./helpers/friend.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: [
      `export { installBody } from "./src/npc/body/mesh.ts";`,
      `export { RemotePlayer, sampleFrom } from "./src/net/remotes.ts";`,
      `export { F, xcToWire } from "./src/net/protocol.ts";`,
      `export { Avatar } from "./src/player/avatar.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { CharacterBatch } from "./src/npc/rig.ts";`,
      `export { riseAcross, riseAhead } from "./src/npc/skiFeet.ts";`,
      `export { SkiSlope, secondsToSnow } from "./src/npc/skiSlope.ts";`,
      `export * as THREE from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
installBody(M);
let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};
const near = (a, b, by) => Math.abs(a - b) <= by;

const G = 9.81;
const DOWN = -0.36;
const LIP = 20;
/** Towards -z: a slope down, a ramp with a steep back, and the slope again. */
const heightAt = (_x, z) => {
  const d = -z;
  const ramp = d > LIP ? Math.max(0, 2.5 - (d - LIP)) : d > LIP - 9 ? 2.5 * ((d - LIP + 9) / 9) ** 2 : 0;
  return d * DOWN + ramp;
};
const SPEED = 13;
const TICK = 1 / 60;

/** A run over the ramp, one entry a tick. */
function run(speed) {
  const ticks = [];
  let d = 5,
    y = heightAt(0, -d),
    vy = 0,
    grounded = true;
  while (d < 60) {
    if (grounded && d < LIP && d + speed * TICK >= LIP) {
      grounded = false;
      vy = 3;
    }
    d += speed * TICK;
    if (!grounded) {
      vy -= G * TICK;
      y += vy * TICK;
      if (y <= heightAt(0, -d)) grounded = true;
    }
    if (grounded) {
      y = heightAt(0, -d);
      vy = 0;
    }
    ticks.push({ x: 0, y, z: -d, vx: 0, vy, vz: -speed, yaw: 0, grounded, up: y - heightAt(0, -d) });
  }
  return ticks;
}

const ticks = run(SPEED);
const state = M.newState(0, 0, 7);
Object.assign(state.player, { mode: "ski", speed: SPEED });
state.stats.hasSkis = true;
const avatar = new M.Avatar();
avatar.heightAt = heightAt;
const draw = (f, i) => {
  Object.assign(state.player, f);
  avatar.update(state.player, state.stats, TICK, M.riseAhead(heightAt, f.x, f.z, f.yaw), i * TICK);
  return avatar.slope.ahead;
};
const own = ticks.map(draw);
const off = ticks.findIndex((f) => !f.grounded);
const down = ticks.findIndex((f, i) => i > off && f.grounded);
const landing = Math.atan(DOWN);
const flight = own.slice(off, down);
check(down - off > 40, `the jump is long enough to judge (${((down - off) * TICK).toFixed(2)} s)`);
check(own[off - 1] > 0.1, "the skis still point up the ramp when their tips are over the edge");
check(Math.min(...flight.slice(0, 20)) > 0 && Math.min(...flight) > landing - 0.02, "in the air they never dive after the back of the ramp");
check(
  flight.every((a, i) => !i || (a <= flight[i - 1] + 0.005 && flight[i - 1] - a < 0.05)),
  "they tip slowly, and one way only",
);
check(near(own[down - 1], landing, 0.03) && near(own[down], landing, 0.001), "they lie on the slope when they land, without a leap");
check(near(M.secondsToSnow(heightAt, ticks[off]), (down - off) * TICK, 0.08), "the time to the landing is foreseen");
check(M.secondsToSnow(() => 0, { x: 0, y: -1, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0 }) === 0, "somebody below the snow has landed");

ticks.slice(0, off + 20).forEach(draw);
check(avatar.pose.footPitch > 0.05, "the drawn skis point up with it");
const stopped = avatar.slope.ahead;
avatar.paused = true;
for (let i = 0; i < 120; i++) draw(ticks[off + 19], i);
check(avatar.slope.ahead === stopped, "the skis wait while the game is paused in mid-air");

const side = new M.SkiSlope();
side.onSnow(0, 0.2);
side.inAir((x) => x * 0.5, { x: 0, y: 40, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0 }, TICK);
check(side.across > 0.2 && side.across < 0.21, "the tilt to the side is kept in the air too");

const smooth = (_x, z) => 0.08 * Math.sin(z * 2);
const plain = (z) => Math.atan2(smooth(0, z - 1) - smooth(0, z + 1), 2);
check(
  [0, 0.4, 0.8, 1.2, 1.6].every((z) => near(M.riseAhead(smooth, 0, z, 0), plain(z), 1e-9)),
  "small bumps are followed as before",
);

const low = new M.RemotePlayer(3, "x", { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 });
check(
  low.groundY({ mode: "ski", veh: 0, x: 0, y: -0.2, z: 0 }, { heightAt: () => 0 }, false) === 0,
  "a friend who leaves a round crest is not drawn inside it",
);

const SEND_MS = 100;
const LAG_MS = 60;
/** The same run as a friend sees it. */
function seen(gear, ticks, steer = 0, vcol = 0) {
  const friend = new M.RemotePlayer(2, "x", { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 });
  const batch = new M.CharacterBatch(2, "test");
  let feet = NaN;
  batch.add = (_x, y) => (feet = y);
  const eye = new M.THREE.Vector3(5, 0, -LIP);
  const world = { heightAt, collide: () => false, features: { lifts: [] } };
  const mail = [];
  const drawn = [];
  let sent = -SEND_MS;
  ticks.forEach((f, i) => {
    const now = i * TICK * 1000;
    if (now - sent >= SEND_MS) {
      sent = now;
      const flags = M.F.hasSkis | gear | (f.grounded ? M.F.grounded : 0);
      mail.push({
        now,
        wire: friendState({ mode: f.mode ?? "ski", y: f.y, z: f.z, speed: SPEED, flags, steer, vcol }),
      });
    }
    while (mail.length && mail[0].now + LAG_MS <= now) {
      const m = mail.shift();
      friend.hear(M.sampleFrom(m.now, m.wire), now);
    }
    batch.begin();
    friend.update(friend.renderTime(now, TICK), TICK, i * TICK, world, eye, batch, false, null);
    if (friend.cur) drawn.push({ ahead: friend.slope.ahead, d: -friend.cur.z, feet, lean: friend.pose.rootRoll, air: !(friend.cur.flags & M.F.grounded) });
  });
  return drawn;
}
for (const [name, gear] of [
  ["skis", 0],
  ["a board", M.F.board],
]) {
  const drawn = seen(gear, ticks);
  const apart = drawn.map((q) => {
    const i = ticks.findIndex((f) => -f.z >= q.d);
    return i > 0 && q.d < 45 ? Math.abs(own[i] - q.ahead) : 0;
  });
  check(drawn.some((q) => q.air) && Math.max(...apart) < 0.12, `a friend on ${name} is seen at the same angle all the way (${Math.max(...apart).toFixed(3)})`);
  const feet = drawn.filter((q) => q.d > LIP - 3 && q.d < LIP + 8).map((q) => q.feet - ticks.find((f) => -f.z >= q.d).y);
  check(Math.max(...feet) - Math.min(...feet) < 0.7, `and does not drop behind the ramp first (${(Math.max(...feet) - Math.min(...feet)).toFixed(2)} m)`);
}

const halt = off + 20;
const waits = seen(0, [...ticks.slice(0, halt), ...Array(180).fill(ticks[halt])]);
check(waits.at(-1).ahead > 0 && waits.at(-1).ahead === waits.at(-60).ahead, "a friend whose game is paused in mid-air keeps their angle");
const offSkis = seen(0, ticks.slice(0, halt).concat(ticks.slice(halt, halt + 60).map((f) => ({ ...f, mode: "lift" }))));
check(offSkis.at(-1).ahead === 0, "a friend on a lift does not keep the angle of their last run");

const level = Array.from({ length: 90 }, () => ({ x: 0, y: heightAt(0, 0), z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true }));
const rider = M.newState(0, 0, 7);
Object.assign(rider.player, { mode: "ski", speed: SPEED });
rider.stats.hasSkis = true;
for (const kind of [undefined, "classic"])
  for (const steer of [1, -1]) {
    const what = `${kind ? "on cross-country skis" : "on downhill skis"} into a ${steer > 0 ? "right" : "left"} turn`;
    const me = new M.Avatar();
    me.heightAt = heightAt;
    me.xc = kind ? { tech: 0, phase: 0, sink: 0, tired: 0 } : null;
    rider.stats.xcSkis = kind;
    level.forEach((f, i) => {
      Object.assign(rider.player, f, { steer });
      me.update(rider.player, rider.stats, TICK, 0, i * TICK);
    });
    check(me.pose.rootRoll * steer < -0.1, `the player leans ${what}`);
    const friend = seen(0, level, steer, kind ? M.xcToWire(0, false, 1, 0) : 0).at(-1);
    check(friend.lean * steer < -0.1, `a friend leans ${what}`);
  }

if (failed) process.exitCode = 1;
