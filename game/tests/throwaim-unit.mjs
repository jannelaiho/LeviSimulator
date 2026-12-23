import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { ThrowGlue, REL_T } from "./src/player/throwables.ts";
export { CrimeGlue } from "./src/player/crime.ts";
export { aimDots } from "./src/player/aimDots.ts";
export { newState } from "./src/sim/state.ts";
export * as THREE from "three";
`);
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, by = 1e-6) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < by;

const FRAME = 1 / 60;
function thrower({ mode = "walk", bodyYaw = 0, viewYaw = Math.PI / 2 }) {
  const s = M.newState();
  Object.assign(s.player, { mode, yaw: bodyYaw, vx: 0, vz: 0 });
  s.interior = null;
  s.crime = { ...s.crime, weapon: { id: "snowball", dur: 1 } };
  const thrown = [];
  const t = Object.create(M.ThrowGlue.prototype);
  Object.assign(t, {
    o: {
      rig: { yaw: viewYaw },
      commands: [],
      crime: { view: { handPos: (out) => out.set(0, 1.5, 0) } },
      avatar: { renderedYaw: bodyYaw, root: { position: new THREE.Vector3() } },
      getState: () => s,
    },
    outEnv: { indoor: false },
    arc: { show: noop, hide: noop },
    stats: { thrown: 0 },
    wind: null,
    snowball: {
      busy: () => false,
      velocity: (_s, _charge, _from, yaw, out) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw)),
      fire: (_s, _from, v) => !!thrown.push(Math.atan2(-v.x, -v.z)),
    },
  });
  return { t, s, thrown };
}
const tap = ({ t, s }, held = FRAME) => {
  t.press();
  for (let at = 0; at < held; at += FRAME) t.windUpdate(s, FRAME);
  t.release();
  for (let i = 0; i < 20; i++) t.windUpdate(s, FRAME);
};

for (const viewYaw of [Math.PI / 2, -2.5, 3.1]) {
  const one = thrower({ viewYaw });
  tap(one);
  ok(one.thrown.length === 1 && near(one.thrown[0], viewYaw), `a tap throws once, where the view points (${viewYaw.toFixed(1)})`);
  ok(near(one.s.player.yaw, viewYaw), "and the body has turned that way");
}

const long = thrower({});
tap(long, 1);
ok(near(long.thrown[0], Math.PI / 2), "a held throw goes where the view points");

const forward = thrower({ viewYaw: 0.4, bodyYaw: 0.4 });
tap(forward);
ok(near(forward.thrown[0], 0.4) && near(forward.s.player.yaw, 0.4), "with the view ahead nothing turns");

for (const held of [0.1, 1]) {
  const skier = thrower({ mode: "ski" });
  tap(skier, held);
  ok(near(skier.thrown[0], Math.PI / 2), `a skier's throw after ${held} s also goes where the view points`);
  ok(near(skier.s.player.yaw, 0), "but does not turn the skis");
}

for (const [weapon, mode] of [
  ["snowball", "walk"],
  ["bottle", "walk"],
  ["snowball", "ski"],
  ["bottle", "ski"],
]) {
  const { t, s } = thrower({ mode });
  s.crime.weapon.id = weapon;
  const thrown = [];
  const c = Object.create(M.CrimeGlue.prototype);
  Object.assign(c, {
    o: { ...t.o, npcs: { bodies: [] } },
    throwing: { w: weapon, at: 0, fired: false },
    view: { handPos: (out) => out.set(0, 1.5, 0), throwFrom: (_w, _from, yaw) => thrown.push(yaw) },
    snowballThrow: (_s, _from, yaw) => !!thrown.push(yaw),
  });
  for (let i = 0; i < 60; i++) c.throwUpdate(s, FRAME);
  ok(thrown.length === 1 && near(thrown[0], Math.PI / 2), `a clicked ${weapon} on ${mode} goes once, where the view points`);
  ok(
    near(s.player.yaw, mode === "walk" ? Math.PI / 2 : 0) && c.throwing === null,
    mode === "walk" ? "and the body turns that way" : "and the skis do not turn",
  );
}

function friendSees(message, aimYaw) {
  const held = { id: "bottle", at: 1, far: false, x: 0, y: 0, z: 0, yaw: 0, aimYaw, thrownYaw: 0, thrownAt: -Infinity };
  const remotes = { map: new Map([[7, { visible: true, group: { visible: true }, held, look: null }]]) };
  const state = () => ({ player: { mode: "walk", x: 500, y: 0, z: 500 }, interior: null });
  const drawn = [];
  const receiver = Object.create(M.ThrowGlue.prototype);
  Object.assign(receiver, { net: { remotes }, o: { getState: state }, stats: { remote: 0 } });
  if (message) receiver.remoteThrow(7, ...message);
  const c = Object.create(M.CrimeGlue.prototype);
  Object.assign(c, {
    net: { remotes },
    o: { npcs: { bodies: [] }, getState: state },
    otherFired: new Set(),
    view: { updateOther: () => true, pruneOthers: noop, throwFrom: (_w, _from, yaw) => drawn.push(yaw) },
  });
  c.drawOthers();
  return drawn;
}

{
  const { t, s } = thrower({ mode: "ski" });
  s.crime.weapon.id = "bottle";
  const sent = [];
  const c = Object.create(M.CrimeGlue.prototype);
  Object.assign(c, {
    o: { ...t.o, npcs: { bodies: [] } },
    throwing: { w: "bottle", at: 0, fired: false },
    view: { handPos: (out) => out.set(0, 1.5, 0), throwFrom: noop },
    net: { remotes: { map: new Map() }, sendThrow: (...m) => sent.push(m) },
  });
  for (let i = 0; i < 60; i++) c.throwUpdate(s, FRAME);
  ok(sent.length === 1, "a clicked throw tells the friends where it went");
  const [item, x, y, z, vx, vy, vz] = sent[0] ?? [];
  const drawn = friendSees([item, x, y, z, vx, vy, vz], 0);
  ok(drawn.length === 1 && near(drawn[0], Math.PI / 2, 1e-3), "and a friend sees one bottle fly that way, not along the skis");
  const older = friendSees(null, 0.3);
  ok(older.length === 1 && near(older[0], 0.3), "without that word (an older thrower) it flies along the body as before");
}

const dots = M.aimDots(4, 0.05);
const tone = dots.geometry.getAttribute("color");
const light = Array.from({ length: tone.count }, (_, i) => tone.getX(i));
ok(Math.min(...light) < 0.05 && Math.max(...light) > 0.95, "an aiming dot has a dark rim and a light middle, for snow and for dark walls");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
