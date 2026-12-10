// Node unit checks that a player on a building roof stays on it: running and jumping up a steep pitch, a
// knockdown up there (also at the edge), a crash, and a drop onto the roof from above. One 10 x 10 m building with
// its eaves at 3 m, run through the sim's step() on a flat world.
import { build } from "esbuild";

const noop = () => {};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });

const out = await build({
  stdin: {
    contents: `
export { step } from "./src/sim/index.ts";
export { newState } from "./src/sim/state.ts";
export { surfaceAt } from "./src/sim/climbShape.ts";
export { brawlState } from "./src/sim/brawl.ts";
export { crash } from "./src/sim/physics.ts";
export { CLIMB_ENABLED } from "./src/flags.ts";
`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const HALF = 5;
const EAVE = 3;
const DT = 1 / 60;

/** A flat world with one square building at the origin, its walls solid below the eaves as in WorldQueries.collide. */
const house = (deg) => {
  const pitch = Math.tan((deg * Math.PI) / 180);
  const sh = {
    id: -1,
    x: -HALF,
    z: -HALF,
    c: 1,
    s: 0,
    hw: 0,
    hd: 0,
    circle: false,
    base: 0,
    h: EAVE,
    ck: 6,
    poly: [-HALF, -HALF, HALF, -HALF, HALF, HALF, -HALF, HALF],
    pitch,
    rise: deg ? Math.min(6, HALF * pitch) : 0,
    slick: deg >= 25 ? 0.6 : deg >= 15 ? 0.25 : 0.05,
    cop: false,
    grid: null,
  };
  return {
    sh,
    features: { lakes: [], lifts: [], spawns: [], venues: [] },
    heightAt: () => 0,
    normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
    pisteAt: () => null,
    isOnRoad: () => true,
    liftPath: () => null,
    climbShapes(x, z, r, o) {
      if (Math.abs(x) > HALF + r + 1 || Math.abs(z) > HALF + r + 1) return 0;
      o[0] = { ...sh };
      return 1;
    },
    collide(pos, r, feetY) {
      if (feetY !== undefined && feetY >= EAVE - 0.15) return false;
      const dx = HALF + r - Math.abs(pos.x),
        dz = HALF + r - Math.abs(pos.z);
      if (dx <= 0 || dz <= 0) return false;
      if (dx < dz) pos.x = Math.sign(pos.x || 1) * (HALF + r);
      else pos.z = Math.sign(pos.z || 1) * (HALF + r);
      return true;
    },
  };
};

const roofAt = (w, p) => M.surfaceAt(w.sh, p.x, p.z, 0);

/** Stand on the roof at (x, z) and settle for a few ticks. */
const standOn = (w, x, z) => {
  const s = M.newState(0, 0, 1);
  Object.assign(s.player, { mode: "walk", x, z, y: M.surfaceAt(w.sh, x, z, 0), vx: 0, vy: 0, vz: 0, grounded: true });
  s.stats.energy = 100;
  run(s, w, 3);
  return s;
};

/** Step n ticks; returns the deepest the feet went below the roof while over it (negative = inside it). */
const run = (s, w, n, inp = {}, onTick) => {
  let depth = Infinity;
  for (let k = 0; k < n; k++) {
    M.step(s, { forward: 0, right: 0, run: false, jump: false, camYaw: 0, ...inp }, [], w, DT);
    onTick?.(k);
    const top = roofAt(w, s.player);
    if (top > -Infinity) depth = Math.min(depth, s.player.y - top);
  }
  return depth;
};

ok(M.CLIMB_ENABLED, "CLIMB_ENABLED is on in src/flags.ts");

for (const deg of [0, 20, 36, 45]) {
  const w = house(deg);
  const s = standOn(w, 0, HALF - 0.4);
  const depth = run(s, w, 75, { forward: 1, run: true });
  ok(
    depth > -0.05 && s.player.mode === "walk" && s.player.z < -HALF + 1,
    `running up and over a ${deg}° roof keeps the feet on it (deepest ${depth.toFixed(2)} m) past the ridge (z ${s.player.z.toFixed(1)})`,
  );
}

{
  const w = house(36);
  const s = standOn(w, 0, HALF - 0.4);
  let top = 0;
  const depth = run(s, w, 90, { forward: 1, run: true }, (k) => {
    // a running jump's take-off, set directly: the jump charge would need several ticks of input
    if (k === 8) {
      s.player.grounded = false;
      s.player.vy = 8;
    }
    const r = roofAt(w, s.player);
    if (r > -Infinity) top = Math.max(top, s.player.y - r);
  });
  ok(
    top > 0.3 && depth > -0.05 && s.player.mode === "walk",
    `a running jump up a 36° roof (${top.toFixed(2)} m up) lands on it (deepest ${depth.toFixed(2)} m), not inside it`,
  );
}

for (const deg of [0, 36]) {
  const w = house(deg);
  const s = standOn(w, 1, 1);
  const b = M.brawlState(s);
  b.downT = b.downTotal = 1.7;
  s.player.vx = 2;
  const depth = run(s, w, 150);
  ok(
    depth > -0.05 && Math.abs(s.player.x) < HALF && s.player.y > EAVE - 0.01,
    `knocked down on a ${deg}° roof: lies on it and gets up there (y ${s.player.y.toFixed(2)} m, x ${s.player.x.toFixed(2)})`,
  );
}

{
  const w = house(36);
  const s = standOn(w, HALF - 0.7, 1);
  const b = M.brawlState(s);
  b.downT = b.downTotal = 1.7;
  s.player.vx = 6;
  run(s, w, 150);
  ok(
    s.player.y > EAVE - 0.01 && s.player.x < HALF + 0.15,
    `knocked down towards the edge: stops at the eave (x ${s.player.x.toFixed(2)}, y ${s.player.y.toFixed(2)} m), not dropped to the ground`,
  );
  run(s, w, 120, { right: 1 });
  ok(s.player.y < 0.01 && s.player.x > HALF, "walking off the edge afterwards is still a fall to the ground");
}

{
  // a parked van's roof right under the eave: the body still stops at the eave instead of snapping down onto it
  const w = house(36);
  const van = { id: -1, x: HALF + 1, z: 1, c: 1, s: 0, hw: 1, hd: 2.5, circle: false, base: 0, h: 1.4, ck: 0, poly: null, slick: 0, grid: null };
  const one = w.climbShapes;
  w.climbShapes = (x, z, r, o) => {
    const n = one(x, z, r, o);
    o[n] = { ...van };
    return n + 1;
  };
  const s = standOn(w, HALF - 0.7, 1);
  const b = M.brawlState(s);
  b.downT = b.downTotal = 1.7;
  s.player.vx = 6;
  run(s, w, 150);
  ok(s.player.y > EAVE - 0.01, `knocked down towards a lower top beside the roof: stops at the eave (y ${s.player.y.toFixed(2)} m)`);
}

{
  const w = house(0);
  const s = standOn(w, 1, 1);
  s.player.grounded = false;
  s.player.vy = 4;
  run(s, w, 12);
  const b = M.brawlState(s);
  b.downT = b.downTotal = 1.7;
  const y0 = s.player.y;
  run(s, w, 30);
  ok(
    y0 > EAVE + 0.5 && b.downT > 0 && Math.abs(s.player.y - EAVE) < 0.01,
    `knocked down in a jump ${(y0 - EAVE).toFixed(2)} m over a roof: lies on it while down (y ${s.player.y.toFixed(2)} m)`,
  );
}

{
  const w = house(36);
  const s = standOn(w, 1, 1);
  M.crash(s);
  s.player.vx = 3;
  const depth = run(s, w, 400);
  ok(depth > -0.05 && s.player.y > EAVE, `a crash on the roof stays on it (y ${s.player.y.toFixed(2)} m)`);
}

for (const deg of [0, 36]) {
  const w = house(deg);
  const s = M.newState(0, 0, 1);
  Object.assign(s.player, { mode: "walk", x: 1, z: 3, y: 12, vx: 0, vy: 0, vz: -3, grounded: false });
  const depth = run(s, w, 150);
  ok(depth > -0.05 && s.player.y > EAVE - 0.01, `dropped onto a ${deg}° roof from 12 m: lands on it (y ${s.player.y.toFixed(2)} m)`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
