import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const g = await bundleWorld(`
export { Lifts } from "./src/world/lifts.ts";
export { liftLines, offLiftLines } from "./src/world/liftLines.ts";
export { hitsTallSolid, offTallSolids, tallSolids } from "./src/world/tallSolids.ts";
export { newFlight, stepFlight, ROTOR_R, TALL_M } from "./src/heli/pilot.ts";
export * as THREE from "three";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const { world, f, hf, glow, lights } = buildWorld(g);
const lifts = new g.Lifts(hf, f, glow, lights);
const probes = {
  heightAt: (x, z) => world.heightAt(x, z),
  edge: 1e6,
  blocked: (x, y, z) => g.hitsTallSolid(x, y, z, 2.4),
  offWalls: (at, y, r) => g.offTallSolids(at, y, r),
  offAir: (x, y, z, push) => g.offLiftLines(x, y, z, g.ROTOR_R, g.TALL_M, push),
};

const roped = lifts.lifts.filter((l) => l.spec.carrier);
const _p = new g.THREE.Vector3();
const local = new g.THREE.Vector3();
/** How far the rotor, the cabin or the tail reaches over a rope or a carrier, as drawn. */
function into(h, l) {
  const s = Math.sin(h.yaw),
    c = Math.cos(h.yaw);
  let worst = 0;
  const near = (x, y, z, tall) => {
    const dx = x - h.x,
      dz = z - h.z;
    if (Math.hypot(dx, dz) > 9 || y > h.y + 4 || y + tall < h.y) return;
    local.set(c * dx - s * dz, 0, s * dx + c * dz);
    const meets = (lo, hi) => y < h.y + hi && y + tall > h.y + lo;
    if (meets(3.1, 3.5)) worst = Math.max(worst, g.ROTOR_R - Math.hypot(local.x, local.z));
    if (meets(0, 3.1) && Math.abs(local.z) < 2.2) worst = Math.max(worst, 1.2 - Math.abs(local.x));
    if (meets(1.4, 2.6) && local.z > 0 && local.z < 7) worst = Math.max(worst, 0.3 - Math.abs(local.x));
  };
  for (const line of [l.up, l.down])
    for (let d = 0; d <= line.length; d += 1) {
      if (d % 20 === 0) {
        line.at(d, _p);
        if (Math.hypot(_p.x - h.x, _p.z - h.z) > 35) {
          d += 19;
          continue;
        }
      }
      line.at(d, _p);
      near(_p.x, _p.y - 0.05, _p.z, 0.1);
    }
  const { array } = lifts.carriers.get(l.spec.carrier).instanceMatrix;
  for (let i = l.carrierStart; i < l.carrierStart + l.carrierCount; i++) {
    const o = i * 16;
    if (Math.hypot(array[o + 12] - h.x, array[o + 14] - h.z) > 12) continue;
    if (l.spec.surface) near(array[o + 12], array[o + 13] - 4, array[o + 14], 4);
    else for (const a of [-1, 0, 1]) near(array[o + 12] + array[o] * a, array[o + 13] - 3.1, array[o + 14] + array[o + 2] * a, 1.7);
  }
  return worst;
}

const inLine = (h) => {
  let hit = false;
  probes.offAir(h.x, h.y, h.z, () => (hit = true));
  return hit;
};
const byPylon = (h) => g.tallSolids.some((x, i) => i % 4 === 0 && Math.hypot(x - h.x, g.tallSolids[i + 1] - h.z) < g.ROTOR_R + 0.6);
let early = 0;
let roofs = 0;
const all = { level: [], sinking: [], climbing: [] };
let stuck = 0;
let pressed = 0;
for (const l of roped)
  for (const part of [0.15, 0.35, 0.55, 0.8]) {
    const a = l.up.at(l.up.length * part, new g.THREE.Vector3()).clone();
    const b = l.up.at(l.up.length * part + 2, new g.THREE.Vector3()).clone();
    const w = l.down.at(l.down.length * (1 - part), new g.THREE.Vector3()).clone();
    const mid = { x: (a.x + w.x) / 2, y: a.y, z: (a.z + w.z) / 2 };
    const along = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    const start = (dx, dz, y, yaw) => Object.assign(g.newFlight(mid.x + dx, y, mid.z + dz, yaw), { rpm: 1, landed: false });
    const fly = (h, stick, seconds, seen) => {
      let worst = 0;
      for (let n = 0; n < seconds / DT; n++) {
        g.stepFlight(h, stick, probes, DT);
        if (n % 4) continue;
        lifts.update(4 * DT);
        if (seen) worst = Math.max(worst, into(h, l));
      }
      return worst;
    };
    const name = `${l.data.id} (${l.data.type}) at ${part}`;
    for (const turn of [Math.PI / 2, -Math.PI / 4])
      for (const dy of [-1.8, -5]) {
        const yaw = along + turn;
        const back = 60;
        const x = mid.x + Math.sin(yaw) * back,
          z = mid.z + Math.cos(yaw) * back;
        const y = mid.y + dy;
        if (y < world.heightAt(mid.x, mid.z) + 0.5 || y < world.heightAt(x, z) + 0.5) continue;
        const h = start(x - mid.x, z - mid.z, y, yaw);
        all.level.push([fly(h, { fwd: 1, turn: 0, lift: 0 }, 6, true), name]);
      }
    const over = along + Math.PI / 2;
    const above = start(Math.sin(over) * 25, Math.cos(over) * 25, mid.y + 4, over);
    fly(above, { fwd: 1, turn: 0, lift: 0 }, 4);
    if (Math.hypot(above.x - mid.x, above.z - mid.z) < 12) early++;
    const top = start(0, 0, mid.y + 12, along);
    all.sinking.push([fly(top, { fwd: 0, turn: 0, lift: -1 }, 5, true), name]);
    const ground = world.heightAt(mid.x, mid.z);
    const low = Object.assign(g.newFlight(mid.x, ground, mid.z, along), { rpm: 1 });
    if (!inLine(low) && !byPylon(low)) {
      all.climbing.push([fly(low, { fwd: 0, turn: 0, lift: 1 }, 8, true), name]);
      pressed++;
    } else fly(low, { fwd: 0, turn: 0, lift: 1 }, 8);
    if (low.y < mid.y + 8) stuck++;
  }
for (const c of lifts.covers) {
  const yaw = Math.atan2(c.dz, -c.dx);
  const h = Object.assign(g.newFlight(c.x + Math.sin(yaw) * 45, c.roof, c.z + Math.cos(yaw) * 45, yaw), { rpm: 1, landed: false });
  let least = Infinity;
  for (let t = 0; t < 5; t += DT) {
    g.stepFlight(h, { fwd: 1, turn: 0, lift: 0 }, { ...probes, heightAt: () => 0 }, DT);
    const dx = h.x - c.x,
      dz = h.z - c.z;
    const past = Math.max(0, Math.abs(dx * c.dx + dz * c.dz) - c.half);
    const beside = Math.max(0, Math.abs(dx * c.dz - dz * c.dx) - c.side);
    least = Math.min(least, Math.hypot(past, beside));
  }
  if (least < g.ROTOR_R) roofs++;
}
ok(lifts.covers.length > 10 && roofs === 0, `it stays out of the roofs of all ${lifts.covers.length} stations (${roofs} do not)`);
ok(early === 0, `and flies on over every lift from 4 m above the ropes (${early} stopped)`);
for (const [how, list] of Object.entries(all)) {
  if (!list.length) list.push([Infinity, "none flown"]);
  list.sort((p, q) => q[0] - p[0]);
  ok(
    list.length > 10 && list[0][0] < 0.3,
    `${how}: of ${list.length} flights at ${roped.length} lifts none goes into a rope or a chair (${list[0][0].toFixed(2)} m, ${list[0][1]})`,
  );
  if (process.env.SHOW)
    console.log(
      list
        .slice(0, 12)
        .map(([d, n]) => `${d.toFixed(2)} ${n}`)
        .join("\n"),
    );
}
ok(stuck === 0 && pressed > 5, `and from the ground under a lift every one climbs out (${stuck} stuck)`);
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
