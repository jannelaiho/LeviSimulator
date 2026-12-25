// Vehicles keep their whole drawn outline out of houses, not only their middle: driven, called as a taxi, at work on a piste.
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installStorageStub();
installBrowserStubs();
const g = await bundleWorld(`
export { driveOf, makeVehicle, stepDrive, tickDrive, applyDriveCommand, setBody } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
export { carVariant, outlineOf } from "./src/sim/vehicleOutline.ts";
export { vehicleShape, shapeFoot, N_CAR_VARIANTS } from "./src/drive/vehicleLook.ts";
export { groomLine } from "./src/npc/groomLine.ts";
export { boxPush } from "./src/npc/boxPush.ts";
export { Vehicles } from "./src/npc/vehicles.ts";`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const W = buildWorld(g);
const { world } = W;
const sim = {
  features: W.f,
  heightAt: world.heightAt,
  normalAt: (x, z, out) => Object.assign(out, { x: 0, y: 1, z: 0 }),
  pisteAt: world.pisteAt,
  isOnRoad: world.isOnRoad,
  collide: (p, r, fy) => world.collide(p, r, fy),
  venueNear: () => null,
  liftPath: () => null,
};
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

{
  let worst = 0;
  for (const kind of ["car", "van", "taxi", "police", "pickup", "snowmobile", "snowcat"])
    for (let i = 0; i < 400; i++) {
      const color = `#${Math.floor(rnd() * 0xffffff)
        .toString(16)
        .padStart(6, "0")}`;
      const drawn = g.shapeFoot(kind, color),
        solid = g.outlineOf(kind, color);
      for (let k = 0; k < 3; k++) worst = Math.max(worst, drawn[k] - solid[k], solid[k] - drawn[k] - 0.25);
    }
  check(worst < 0.03, `what is solid is what is drawn, for every kind and body style (${worst.toFixed(3)} m)`);
}

/** How far the corners and sides of the drawn outline are inside a house. */
const depth = (v, f, houses) => {
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  let worst = 0;
  const at = (a, s) => {
    const x = v.x + fx * a - fz * s,
      z = v.z + fz * a + fx * s;
    for (const { points: p } of houses) {
      let inside = false,
        near = Infinity;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [ax, az] = p[j],
          [bx, bz] = p[i];
        if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
        const l = (bx - ax) ** 2 + (bz - az) ** 2 || 1,
          t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l));
        near = Math.min(near, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
      }
      if (inside) worst = Math.max(worst, near);
    }
  };
  for (let i = 0; i <= 10; i++) {
    const a = -f[2] + ((f[1] + f[2]) * i) / 10;
    at(a, -f[0]);
    at(a, f[0]);
  }
  for (let i = 1; i < 5; i++) {
    at(f[1], f[0] * (i / 2.5 - 1));
    at(-f[2], f[0] * (i / 2.5 - 1));
  }
  return worst;
};
const middle = (b) => b.points.reduce(([x, z], p) => [x + p[0] / b.points.length, z + p[1] / b.points.length], [0, 0]);
const housesNear = (x, z) => W.f.buildings.filter((b) => b.points.some((p) => Math.abs(p[0] - x) < 60 && Math.abs(p[1] - z) < 60));

for (const kind of ["car", "van", "snowmobile", "snowcat"]) {
  let worst = 0,
    touched = 0;
  for (let k = 0; k < 25; k++) {
    let x, z, yaw;
    do {
      const [bx, bz] = middle(W.f.buildings[Math.floor(rnd() * W.f.buildings.length)]);
      const a = rnd() * Math.PI * 2;
      x = bx + Math.cos(a) * 22;
      z = bz + Math.sin(a) * 22;
      yaw = Math.atan2(x - bx, z - bz) + (rnd() - 0.5) * 0.9;
    } while (world.collide({ x, y: 0, z }, 3));
    const s = g.newState();
    g.driveOf(s).seeded = true;
    const v = g.makeVehicle(s, kind, x, z, yaw, "#b03020", sim);
    Object.assign(s.player, { x: x + 1.8, z, mode: "walk" });
    g.applyDriveCommand(s, { a: "enterOwn", id: v.id }, sim);
    const near = housesNear(x, z),
      foot = g.shapeFoot(kind, "#b03020"),
      right = rnd() - 0.5;
    for (let i = 0; i < 240; i++) {
      g.stepDrive(s, { forward: 1, right }, sim, 1 / 60);
      worst = Math.max(worst, depth(v, foot, near));
    }
    if (s.player.mode === "drive") touched++;
  }
  check(touched > 15 && worst < 0.15, `a ${kind} driven at houses keeps its nose and corners out of them (${worst.toFixed(2)} m)`);
}

{
  let worst = 0,
    came = 0,
    left = 0,
    close = 0,
    jump = 0,
    lastX = 0,
    lastZ = 0;
  const foot = g.shapeFoot("taxi", ""),
    calls = 25;
  for (let k = 0; k < calls; k++) {
    let x, z;
    do {
      const [bx, bz] = middle(W.f.buildings[Math.floor(rnd() * W.f.buildings.length)]);
      const a = rnd() * Math.PI * 2;
      x = bx + Math.cos(a) * 14;
      z = bz + Math.sin(a) * 14;
    } while (world.collide({ x, y: 0, z }, 0.5));
    const s = g.newState();
    const d = g.driveOf(s);
    d.seeded = true;
    s.stats.money = 500;
    Object.assign(s.player, { x, z, mode: "walk" });
    g.applyDriveCommand(s, { a: "callTaxi", name: "Zero Point", x: 0, z: 0 }, sim);
    const near = housesNear(x, z);
    let was = "";
    for (let i = 0; i < 30 * 75 && d.taxi; i++) {
      const t = d.taxi;
      if (t.phase !== was && t.phase === "waiting") {
        came++;
        if (Math.hypot(t.x - x, t.z - z) < 32) close++;
      }
      if (was === "coming") jump = Math.max(jump, Math.hypot(t.x - lastX, t.z - lastZ));
      lastX = t.x;
      lastZ = t.z;
      was = t.phase;
      if (t.phase === "waiting" && t.t > 1) (t.phase = "leaving"), (t.t = 0);
      g.tickDrive(s, { forward: 0, right: 0 }, sim, 1 / 30);
      if (i > 2 && d.taxi) worst = Math.max(worst, depth(d.taxi, foot, near));
    }
    if (!d.taxi) left++;
  }
  check(worst < 0.15, `a called taxi drives through no house, coming or leaving (${worst.toFixed(2)} m)`);
  check(came === calls && left === calls, `and always comes and goes (${came} and ${left} of ${calls})`);
  check(close === calls && jump < 4, `it drives up to its passenger (${close} of ${calls} within 32 m, longest step ${jump.toFixed(1)} m)`);
}

{
  // open ground with one wall or one parked car in the way of a vehicle that comes from z = 60
  const wall = {
    ...sim,
    collide: (p, r) => p.z < 30 + r && p.z > 30 - r - 1 && Math.abs(p.x) < 200 && ((p.z = 30 + r), true),
    heightAt: () => 0,
    isOnRoad: () => true,
  };
  const open = { ...wall, collide: () => false };
  const drive = (w, parked, set) => {
    const s = g.newState();
    const d = g.driveOf(s);
    d.seeded = true;
    if (parked) g.makeVehicle(s, "car", 0, 30, Math.PI / 2, "#b03020", open);
    Object.assign(s.player, { x: 0, z: 0, mode: "walk" });
    set(s, d);
    let least = 99;
    for (let i = 0; i < 30 * 12 && (d.taxi || d.police); i++) {
      g.tickDrive(s, { forward: 0, right: 0 }, w, 1 / 30);
      const c = d.taxi ?? d.police;
      if (c && Math.abs(c.x) < 2 && c.z > 28) least = Math.min(least, c.z - g.outlineOf(d.taxi ? "taxi" : "police", "")[1] * Math.cos(c.yaw) - 30);
    }
    return least;
  };
  const taxi = (phase) => (s, d) => {
    d.taxi = { phase, x: 0, z: 60, yaw: 0, speed: 8, t: 0, arrive: phase === "riding", dest: { name: "Here", x: 0, z: 0 }, fee: 0 };
    if (phase === "riding") s.player.mode = "drive";
  };
  for (const phase of ["coming", "riding", "leaving"]) {
    const w = drive(wall, false, taxi(phase)),
      c = drive(open, true, taxi(phase));
    check(w > -0.15 && w < 12 && c > 0.75, `a taxi ${phase} stops at a wall (${w.toFixed(2)} m) and at a parked car (${c.toFixed(2)} m from its middle)`);
  }
}

{
  // trees push once a frame, after one or more steps: a held taxi and a leaving police car must notice at any frame rate
  const open = { ...sim, collide: () => false, heightAt: () => 0 };
  const held = (steps, set, done) => {
    const s = g.newState();
    const d = g.driveOf(s);
    d.seeded = true;
    Object.assign(s.player, { x: 0, z: 0, mode: "walk" });
    set(d);
    let t = 0;
    for (; t < 60 && !done(d); ) {
      for (let i = 0; i < steps; i++, t += 1 / 60) g.tickDrive(s, { forward: 0, right: 0 }, open, 1 / 60);
      const c = d.taxi ?? d.police;
      if (c && c.z < 20) c.z = 20;
    }
    return t;
  };
  for (const steps of [1, 2, 3]) {
    const taxi = held(
      steps,
      (d) => (d.taxi = { phase: "coming", x: 0, z: 28, yaw: 0, speed: 8, t: 0, dest: { name: "Here", x: 0, z: 0 }, fee: 0 }),
      (d) => d.taxi.phase === "waiting",
    );
    const police = held(
      steps,
      (d) => (d.police = { phase: "leave", x: 40, z: 28, yaw: 0, speed: 8, t: 0 }),
      (d) => d.police.revT > 0,
    );
    check(
      taxi < 6 && police < 8,
      `held by trees at ${60 / steps} frames a second, a taxi stops (${taxi.toFixed(1)} s) and a police car backs out (${police.toFixed(1)} s)`,
    );
  }
}

{
  let n = 0;
  for (const b of W.f.buildings.slice(0, 60)) {
    const [ax, az] = b.points[0];
    if (W.q.collideBuildings({ x: ax, y: 0, z: az }, 1.3)) n++;
  }
  check(n > 50, `the helicopter's rotor finds the walls of real houses (${n} of 60)`);
}

{
  const pts = [];
  for (let i = 0; i < 60; i++) pts.push(0, i * 4);
  const round = (list) => (p, r) => {
    let hit = false;
    for (const [x, z, o] of list) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= r + o) continue;
      p.x = x + ((p.x - x) / (d || 1)) * (r + o);
      p.z = z + ((p.z - z) / (d || 1)) * (r + o);
      hit = true;
    }
    return hit;
  };
  const pylons = [
    [-4, 100, 0.45],
    [3, 140, 0.45],
  ];
  const line = g.groomLine({ pts, n: 60 }, 4, round(pylons));
  let least = Infinity,
    bend = 0;
  for (let i = 0; i < 60; i++) {
    for (const [x, z, r] of pylons) if (Math.abs(line.pts[i * 2 + 1] - z) < 3) least = Math.min(least, Math.abs(line.pts[i * 2] - x) - r);
    if (i) bend = Math.max(bend, Math.abs(line.pts[i * 2] - line.pts[i * 2 - 2]));
  }
  check(
    least > 2.1 && bend <= 2 && line.from === 0 && line.to === 236,
    `a piste machine goes round lift pylons (${least.toFixed(1)} m from its middle, ${bend} m aside in 4 m)`,
  );
  check(Math.abs(line.pts[0] + 4) < 0.01, "and keeps to its own lane elsewhere");
  const wall = Array.from({ length: 30 }, (_, i) => [i * 2 - 30, 40, 1.5]);
  const shut = g.groomLine({ pts, n: 60 }, 4, round(wall));
  check(shut.from > 40 && shut.to === 236, `where nothing fits past, it stops before it (at ${shut.from} m)`);
}

{
  const bus = { active: true, type: 2, x: 0, z: 0, yaw: 0, v: 0 };
  const p = { x: 0.3, z: -5 };
  const pushed = g.Vehicles.prototype.pushOut.call({ list: [bus], groomers: [], props: [] }, p);
  const foot = g.Vehicles.prototype.carFoot.call(null, { ...bus, vmax: 1, slot: 0 });
  check(
    pushed && (p.z <= -foot[1] - 0.39 || Math.abs(p.x) >= foot[0] + 0.39),
    `the nose of a standing bus is solid for somebody on foot (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
  );
}

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
