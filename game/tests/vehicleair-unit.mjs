import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { vehicleAir } from "./src/fx/vehicleAir.ts";
export { wx } from "./src/weather/state.ts";
export * as THREE from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;
const camera = new g.THREE.PerspectiveCamera(60, 1.6, 0.1, 1000);
camera.position.set(0, 2, 12);
const air = g.vehicleAir;
air.mount(new g.THREE.Scene());
let clods = [];
let here = 0;
const groundAt = (_x, z) => 5 - z * 0.1;
air.spray = { heightAt: groundAt, clod: (x, y, z, vx, vy, vz) => clods.push({ x, up: y - groundAt(x, z), back: z - here, vx, vy, vz }) };
const { position, aAlpha } = air.points.geometry.attributes;

/** Drives a vehicle north for `s` seconds, then answers where its puffs are, in metres behind the vehicle itself. */
function drive(kind, speed, { degrees = -20, s = 3, indoors = false, away = 0 } = {}) {
  aAlpha.array.fill(0);
  for (let t = 0; t < 6; t += DT) air.update(DT, camera, 800, false);
  g.wx.hereC = degrees;
  let z = 0;
  for (let t = 0; t < s; t += DT) {
    camera.position.z = z + 12 + away;
    air.update(DT, camera, 800, indoors);
    z -= speed * DT;
    here = z;
    air.run(kind, 0, 5, z, 0, speed, true, DT);
  }
  const seen = [];
  for (let i = 0; i < aAlpha.count; i++) if (aAlpha.array[i] > 0.01) seen.push({ back: position.getZ(i) - z });
  return seen;
}

const idle = drive("car", 0);
ok(idle.length > 8 && idle.every((p) => p.back > 1.5 && p.back < 6), `a car idling in frost smokes at its tail (${idle.length} puffs)`);
ok(drive("car", 0, { degrees: 3 }).length === 0, "and not in a thaw");
const fast = drive("car", 16);
ok(fast.length === 0, "at speed the wind tears the exhaust apart");
const snowOf = (kind, speed) => {
  clods = [];
  drive(kind, speed, { degrees: 3 });
  return clods;
};
const G = 9.81 * 0.55;
const height = (list) => Math.max(...list.map(({ vy }) => vy ** 2 / (2 * G)));
const sled = snowOf("snowmobile", 14);
ok(
  sled.length > 200 && height(sled) < 1.4 && sled.every(({ vz }) => vz < 0 && vz > -14),
  `a snowmobile throws snow that falls behind it (${sled.length} clods, ${height(sled).toFixed(1)} m high at most)`,
);
const bus = snowOf("bus", 12);
ok(bus.length > 200 && height(bus) < 1, `a bus drags a low cloud of snow (${height(bus).toFixed(1)} m high at most)`);
ok(snowOf("bus", 3).length === 0 && snowOf("car", 14).length === 0, "but not at walking speed, and a car does not");
const BESIDE_M = 1.35;
const offBlades = (speed, powder = 0) => {
  g.wx.powder = powder;
  const thrown = snowOf("plow", speed).filter(({ x }) => x > BESIDE_M);
  g.wx.powder = 0;
  return thrown;
};
const ploughed = offBlades(9);
ok(
  ploughed.length > 300 && ploughed.every(({ vx, vz }) => vx > 0 && vz < 0),
  `a plough throws the snow off its blades to the right, and it flies on forward (${ploughed.length} clods)`,
);
const wing = ploughed.filter(({ back }) => back > 0);
const front = ploughed.filter(({ back }) => back < -3);
ok(front.length > 200 && wing.length > 60 && front.length + wing.length === ploughed.length, "from the front blade's end and from the side blade's rear end");
ok(height(wing) < 0.4, "the side blade only rolls it off, low");
ok(
  ploughed.every(({ up }) => up > -0.15 && up < 1.2),
  "on a hill it starts on the road at each blade, not at the height under the lorry's middle",
);
ok(height(ploughed) < 1.2, `no higher than the cab (${height(ploughed).toFixed(1)} m above the blade at most)`);
ok(offBlades(0).length === 0 && offBlades(-4).length === 0, "none when it stands or backs");
const crawl = offBlades(2.5);
ok(crawl.length > 0 && crawl.length < ploughed.length * 0.7 && height(crawl) < 0.4, "at a crawl the snow only rolls off the blades' ends");
ok(offBlades(9, 1).length > ploughed.length * 1.5, "in fresh powder there is more of it");
ok(
  snowOf("bus", 9).every(({ x }) => Math.abs(x) < BESIDE_M),
  "a bus has no blades",
);
ok(
  drive("car", 0, { indoors: true }).length === 0 && drive("car", 0, { away: 80 }).length === 0,
  "nothing is spent on a car far away or while the player is indoors",
);

if (bad) process.exit(1);
console.log("ALL OK");
