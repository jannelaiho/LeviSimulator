import { build } from "./helpers/build.mjs";
import { flatSource } from "./flat-source.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/heli/pilot.ts"; export * from "./src/heli/wire.ts"; export * from "./src/heli/seats.ts"; export * from "./src/heli/padShare.ts"; export * from "./src/heli/proto.ts"; export { validQuest } from "./src/net/protocol.ts"; export { RemoteHelis } from "./src/heli/remoteHelis.ts"; export { heliAt, filmStart } from "./src/heli/flight.ts"; export { Euler, Matrix4, PerspectiveCamera, Vector3 } from "three"; export * from "./src/world/tallSolids.ts"; export * from "./src/world/liftLines.ts"; export { inTreeAt } from "./src/world/trunks.ts"; export { forestRegistry } from "./src/world/trees.ts"; export * from "./src/heli/standing.ts"; export { default as standingFeature } from "./src/heli/standing.feature.ts"; export { collideDyn } from "./src/world/thinSolids.ts"; export { outlineOf, pushOutline } from "./src/sim/vehicleOutline.ts"; export { buildHelicopter } from "./src/heli/model.ts"; export * from "./src/heli/rotorLevels.ts"; export { MODES, validState, mountFromWire, xcFromWire } from "./src/net/protocol.ts"; export { sledFromWire } from "./src/sledhill/wire.ts"; export { towFromWire, towerOf } from "./src/tow/wire.ts"; export { joinFromWire, joinToWire } from "./src/bus/wire.ts"; export { climbFromWire } from "./src/player/climbPose.ts"; export { TOW_TAG } from "./src/tow/wire.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const DT = 1 / 60;
const flat = (h = 100, wall = null) => ({ heightAt: () => h, blocked: (x, y, z) => !!wall && wall(x, y, z), edge: 2000 });
const fly = (f, stick, p, s, engine = true) => {
  const seen = new Set();
  for (let t = 0; t < s; t += DT) seen.add(m.stepFlight(f, stick, p, DT, engine));
  return seen;
};
const STILL = { fwd: 0, turn: 0, lift: 0 };
const UP = { fwd: 0, turn: 0, lift: 1 };

{
  // a house wall along x = 10, with the house on its far side
  const beside = {
    ...flat(),
    offWalls: (at, y, r) => {
      if (y > 112 || at.x + r <= 10) return false;
      at.x = 10 - r;
      return true;
    },
  };
  const f = Object.assign(m.newFlight(0, 104, 0, 0), { rpm: 1, landed: false });
  let most = 0;
  for (let t = 0; t < 8; t += DT) {
    m.stepFlight(f, { fwd: 0.4, turn: t < 2 ? 1 : 0, lift: 0 }, beside, DT);
    most = Math.max(most, f.x);
  }
  check(most > 3 && most + m.ROTOR_R < 10.7, `flown at a house, the rotor stays out of its wall (${(most + m.ROTOR_R - 10).toFixed(2)} m in)`);
  const g = Object.assign(m.newFlight(8, 104, 0, 0), { rpm: 1, landed: false });
  fly(g, STILL, beside, 2);
  check(g.x < 5 && g.x > 4, "hovering with the rotor in a wall, it slides clear");
}

{
  // two houses with 8 m between them, north of z = -30: the body fits in, the rotor does not
  const gap = {
    ...flat(),
    offWalls: (at, _y, r) => {
      if (at.z - r > -30 || Math.abs(at.x) + r <= 4) return false;
      at.x = Math.sign(at.x) * (4 - r);
      return true;
    },
  };
  const f = Object.assign(m.newFlight(0, 104, 0, 0), { rpm: 1, landed: false });
  fly(f, { fwd: 1, turn: 0, lift: 0 }, gap, 6);
  const corner = Math.hypot(4, f.z + 30);
  check(corner > m.ROTOR_R - 0.2 && f.z < -20, `it stops before a gap narrower than its rotor (${(m.ROTOR_R - corner).toFixed(2)} m into the corners)`);
  fly(f, { fwd: -1, turn: 0, lift: 0 }, gap, 4);
  check(f.z > -20, "and backs away from it");
  const inside = Object.assign(m.newFlight(0, 104, -50, 0), { rpm: 1, landed: false });
  fly(inside, UP, gap, 3);
  check(inside.y > 110, "one that is in the gap already still climbs out");
}

{
  // a lift line along z, its ropes 9 m up
  m.addLiftLine([0, 109, -300, 0, 109, 300], 4.5, 0.7, 3.7);
  const line = { ...flat(), offAir: (x, y, z, push) => m.offLiftLines(x, y, z, m.ROTOR_R, m.TALL_M, push) };
  const at = (x, y, yaw = Math.PI / 2) => Object.assign(m.newFlight(x, y, 0, yaw), { rpm: 1, landed: false });
  const EAST = -Math.PI / 2;
  const f = at(-60, 107, EAST);
  fly(f, { fwd: 1, turn: 0, lift: 0 }, line, 10);
  check(f.x < -9 && f.x > -11, `flown level at a lift's ropes it stops beside them (${f.x.toFixed(1)} m)`);
  fly(f, { fwd: 1, turn: 0, lift: 1 }, line, 4);
  check(f.x > 20, "climbing at them it goes over");
  const over = at(-60, 111, EAST);
  fly(over, { fwd: 1, turn: 0, lift: 0 }, line, 6);
  check(over.x > 60, "one above them flies on");
  const down = at(0, 116);
  let onTop = -Infinity;
  for (let t = 0; t < 8; t += DT) {
    m.stepFlight(down, { fwd: 0, turn: 0, lift: -1 }, line, DT);
    if (Math.abs(down.x) < 9.6) onTop = Math.max(onTop, 109 - down.y);
  }
  check(onTop < 0 && down.landed && Math.abs(down.x) > 9, "sinking onto them it slides off to the side and lands there");
  const under = m.newFlight(0, 100, 0, 0);
  under.rpm = 1;
  let low = Infinity;
  for (let t = 0; t < 7; t += DT) {
    m.stepFlight(under, UP, line, DT);
    if (Math.abs(under.x) < 8.7) low = Math.min(low, 109 - 3.7 - m.TALL_M - under.y);
  }
  check(low > -0.1 && under.y > 112, "climbing from under them it slides out before it goes up");

  // trees close by on both sides, higher than the ropes
  const wood = {
    ...line,
    offWalls: (p, y, r) => {
      if (y > 118 || Math.abs(p.x) + r <= 6) return false;
      p.x = Math.sign(p.x) * (6 - r);
      return true;
    },
  };
  const deep = m.newFlight(0, 100, 0, 0);
  deep.rpm = 1;
  let most = 0;
  for (let t = 0; t < 8; t += DT) {
    m.stepFlight(deep, UP, wood, DT);
    most = Math.max(most, Math.abs(deep.x));
  }
  check(
    deep.y > 118 && most + m.ROTOR_R < 6.3,
    `between trees it climbs out and is not pushed into them (${deep.y.toFixed(0)} m up, ${(most + m.ROTOR_R - 6).toFixed(2)} m)`,
  );

  // a wood that leaves 2 m between its edge and the rotor of one beside the ropes
  const edge = {
    ...line,
    offWalls: (p, y, r) => {
      if (y > 118 || p.x - r >= -13) return false;
      p.x = -13 + r;
      return true;
    },
  };
  const tight = at(-7.8, 107, EAST);
  fly(tight, { fwd: 1, turn: 0, lift: 0 }, edge, 10);
  check(tight.x < -7, `with no room between trees and ropes it still does not go through them (${tight.x.toFixed(1)} m)`);
  fly(tight, UP, edge, 4);
  check(tight.y > 113, "and climbs away");

  // props only the last check knows, in the way of the slide
  const props = { ...line, blocked: (x) => x < -9.3 && x > -30 };
  let slowest = Infinity;
  for (const yaw of [0, -0.02, -0.4]) {
    const wedged = at(-9, 107, yaw);
    fly(wedged, { fwd: 1, turn: 0, lift: 0 }, props, 5);
    slowest = Math.min(slowest, wedged.x > -9.4 && wedged.x < -8.5 ? -wedged.z : 0);
  }
  check(slowest > 60, `wedged between a prop and the ropes it still flies along them, also headed into them (${slowest.toFixed(0)} m)`);

  // a house wall that runs slantwise towards the ropes, so that the gap between them closes
  let inWall = 0;
  for (const slant of [0.03, 0.08, 0.2])
    for (const yaw of [0, -0.1, -0.4]) {
      const c = Math.cos(slant),
        n = Math.sin(slant);
      const depth = (x, z, r) => r - ((x + 17) * c + z * n);
      const narrowing = {
        ...line,
        offWalls: (p, _y, r) => {
          const d = depth(p.x, p.z, r);
          if (d <= 0) return false;
          p.x += c * d;
          p.z += n * d;
          return true;
        },
      };
      const h = Object.assign(at(-10, 107, yaw), { z: 20 });
      for (let t = 0; t < 10; t += DT) {
        m.stepFlight(h, { fwd: 1, turn: 0, lift: 0 }, narrowing, DT);
        inWall = Math.max(inWall, depth(h.x, h.z, m.ROTOR_R));
      }
    }
  check(inWall < 0.4, `flown into a gap that narrows between a house and the ropes, the rotor stays out of the house (${inWall.toFixed(2)} m)`);

  const twice = m.newFlight(0, 100, 0, 0);
  const hits = [];
  for (let n = 0; n < 2; n++) {
    Object.assign(twice, { x: 0, y: 100, vy: 0, rpm: 1, landed: true });
    let held = 0;
    for (let t = 0; t < 7; t += DT) {
      m.stepFlight(twice, UP, line, DT);
      held = Math.max(held, twice.held);
    }
    hits.push(held);
  }
  check(twice.held === 0 && Math.abs(hits[0] - hits[1]) < 0.1, "each climb from under waits afresh");
  m.liftLines.length = 0;

  // a line that runs aslant, where rounding leaves a slide's end on either side of its edge
  m.addLiftLine([-300, 109, -210, 300, 109, 210], 4.5, 0.7, 3.7);
  let hung = 0;
  for (let i = 0; i < 200; i++) {
    const s = Object.assign(m.newFlight(Math.sin(i) * 8, 122, Math.cos(i * 1.7) * 8, i), { rpm: 1, landed: false });
    fly(s, { fwd: 0, turn: 0, lift: -1 }, line, 12);
    if (!s.landed) hung++;
  }
  check(hung === 0, `sinking beside a lift always reaches the ground (${hung} of 200 hang)`);
  m.liftLines.length = 0;

  const friend = new m.RemoteHelis(() => 100);
  friend.see(4, 0, 110, 0, 0, { pitch: 0, roll: 0, rpm: 1, landed: false }, DT);
  const air = { ...flat(), offAir: (x, y, z, push) => friend.offFlying(x, y, z, 3, push) };
  for (let i = 0; i < 200; i++) {
    const s = Object.assign(m.newFlight(Math.sin(i) * 5, 122, Math.cos(i * 1.7) * 5, i), { rpm: 1, landed: false });
    fly(s, { fwd: 0, turn: 0, lift: -1 }, air, 12);
    if (!s.landed) hung++;
  }
  check(hung === 0, "and so does sinking onto a friend who hovers");
}

{
  const cam = new m.PerspectiveCamera();
  const w = { pitch: 0, roll: 0, rpm: 1, landed: false };
  const LAG = 12;
  const pilot = (id, x, z, y, yaw) => {
    const f = Object.assign(m.newFlight(x, y, z, yaw), { rpm: 1, landed: false });
    const seen = new m.RemoteHelis(() => 100);
    return { id, f, seen, past: [], air: { ...flat(), offAir: (px, py, pz, push) => seen.offFlying(px, py, pz, id, push) } };
  };
  const both = (a, b, sa, sb, s) => {
    let over = 0,
      longest = 0,
      far = 0;
    for (let t = 0; t < s; t += DT) {
      for (const [me, o] of [
        [a, b],
        [b, a],
      ]) {
        me.past.push([me.f.x, me.f.y, me.f.z, me.f.yaw]);
        const [x, y, z, yaw] = o.past.at(-LAG) ?? [o.f.x, o.f.y, o.f.z, o.f.yaw];
        me.seen.see(o.id, x, y, z, yaw, w, DT);
        cam.position.set(me.f.x, me.f.y, me.f.z);
        me.seen.frame(cam, DT, null, null);
      }
      m.stepFlight(a.f, sa, a.air, DT);
      m.stepFlight(b.f, sb, b.air, DT);
      const d = Math.hypot(a.f.x - b.f.x, a.f.z - b.f.z);
      const deep = Math.abs(a.f.y - b.f.y) < m.TALL_M - 0.3 && d < m.ROTOR_R * 2 - 0.5;
      over = deep ? over + DT : 0;
      longest = Math.max(longest, over);
      far = d;
    }
    return { longest, far };
  };
  const FWD = { fwd: 1, turn: 0, lift: 0 };
  const DOWN = { fwd: 0, turn: 0, lift: -1 };
  const chase = both(pilot(3, 0, 0, 150, 0), pilot(4, 0.5, -60, 150, 0), FWD, STILL, 6);
  check(chase.longest < 0.1 && chase.far > 10, `flown at a friend who hovers, it goes round them (${chase.longest.toFixed(2)} s)`);
  const meet = both(pilot(3, 0, 0, 150, 0), pilot(4, 1, -150, 150, Math.PI), FWD, FWD, 6);
  check(meet.longest < 1 && meet.far > 100, `two that fly at each other at full speed get past and do not hang together (${meet.longest.toFixed(2)} s)`);
  const same = both(pilot(3, 0, 0, 150, 0), pilot(4, 0, 0, 150, 0), STILL, STILL, 4);
  check(same.far > m.ROTOR_R * 2 - 0.5, "two in the very same place part");
  const drop = both(pilot(3, 0, 0, 160, 0), pilot(4, 1, 0, 150, 0), DOWN, STILL, 5);
  check(drop.longest < 0.5, `one that sinks onto another slides off it (${drop.longest.toFixed(2)} s)`);
  const rise = both(pilot(3, 0, 0, 140, 0), pilot(4, 1, 0, 150, 0), UP, STILL, 5);
  check(rise.longest < 0.5, `and one that climbs from below comes up beside it (${rise.longest.toFixed(2)} s)`);

  const me = pilot(3, 0, 0, 120, 0);
  for (let t = 0; t < 8; t += DT) {
    me.seen.see(4, me.f.x, Math.max(130, me.f.y), me.f.z, 0, w, DT);
    me.seen.frame(cam, DT, null, null);
    m.stepFlight(me.f, UP, me.air, DT);
  }
  check(me.f.y > 135, "a friend who keeps right above cannot hold it down");
}

{
  // a post that would fit between the big circles at the rotor's rim
  const a = Math.PI / 8;
  const post = [Math.cos(a) * 4.9, Math.sin(a) * 4.9];
  const beside = {
    ...flat(),
    offWalls: (at, _y, r) => {
      const dx = at.x - post[0],
        dz = at.z - post[1],
        d = Math.hypot(dx, dz);
      if (d >= r) return false;
      at.x = post[0] + (dx / d) * r;
      at.z = post[1] + (dz / d) * r;
      return true;
    },
  };
  const f = Object.assign(m.newFlight(0, 104, 0, 0), { rpm: 1, landed: false });
  fly(f, STILL, beside, 2);
  check(Math.hypot(f.x - post[0], f.z - post[1]) > m.ROTOR_R - 0.15, "a corner cannot poke in between the circles that stand for the rotor");
}

{
  const f = m.newFlight(0, 100, 0, 0);
  fly(f, UP, flat(), 2);
  check(f.landed && f.y === 100, "it stays on the ground while the rotors wind up");
  fly(f, UP, flat(), m.SPOOL_S);
  check(!f.landed && f.y > 105, `with the rotors up to speed it climbs (${(f.y - 100).toFixed(1)} m)`);
  const y0 = f.y;
  fly(f, STILL, flat(), 3);
  check(Math.abs(f.y - y0) < 6 && Math.abs(f.vy) < 0.2, "let go of the stick, it settles into a hover");
  fly(f, { fwd: 1, turn: 0, lift: 0 }, flat(), 12);
  check(f.z < -200 && m.forwardSpeed(f) > 45 && m.forwardSpeed(f) <= m.MAX_FWD, `full forward heads north at speed (${m.forwardSpeed(f).toFixed(1)} m/s)`);
  check(f.pitch < -0.1 && f.pitch >= -m.MAX_TILT, "the nose dips going forward");
  const yaw0 = f.yaw;
  fly(f, { fwd: 1, turn: 1, lift: 0 }, flat(), 1);
  check(f.yaw < yaw0 - 0.3 && f.roll > 0.05, "turning right lowers the yaw, as everywhere in the game, and banks it right side down");
  const fx = -Math.sin(f.yaw);
  check(fx > 0.25, "after turning right from north it heads east");
  fly(f, STILL, flat(), 15);
  check(Math.hypot(f.vx, f.vz) < 1, "let go, it slows to a hover");
  const seen = fly(f, { fwd: 0, turn: 0, lift: -1 }, flat(), 6);
  check(f.landed && f.y === 100 && seen.has("touchdown") && !seen.has("crash"), "sinking at full stick sets it down gently");
}

{
  const f = m.newFlight(0, 100, 0, 0);
  f.rpm = 1;
  fly(f, UP, flat(), 8);
  const seen = fly(f, STILL, flat(), 10, false);
  check(seen.has("crash"), "with the engine off it falls too fast to land");
}

{
  const f = m.newFlight(0, 100, 0, 0);
  f.rpm = 1;
  fly(f, { fwd: 0, turn: 0, lift: 0.3 }, flat(), 1);
  const seen = fly(f, { fwd: 1, turn: 0, lift: -0.3 }, flat(), 8);
  check(seen.has("crash"), "flying fast into the ground is a crash");
}

{
  const f = m.newFlight(0, 100, 0, 0);
  f.rpm = 1;
  const wall = (x, y, z) => z < -30 && y < 140;
  fly(f, { fwd: 0, turn: 0, lift: 0.5 }, flat(100, wall), 1);
  const seen = fly(f, { fwd: 1, turn: 0, lift: 0 }, flat(100, wall), 6);
  check(seen.has("bump") && f.z >= -31, "it cannot fly through something solid");
  fly(f, UP, flat(100, wall), 8);
  fly(f, { fwd: 1, turn: 0, lift: 0 }, flat(100, wall), 4);
  check(f.z < -60, "it flies over it once high enough");
}

{
  const f = m.newFlight(0, 100, 0, 0.5);
  f.rpm = 1;
  f.landed = false;
  f.y = 110;
  const wall = (x, y, z) => z < -30 && y < 140;
  fly(f, { fwd: 1, turn: 0, lift: 0 }, flat(100, wall), 10);
  check(f.z >= -31 && f.x < -30, `it slides along a wall instead of stopping dead (${f.x.toFixed(0)}, ${f.z.toFixed(0)})`);
}

{
  const roof = (x, y) => Math.abs(x) < 50 && y < 120;
  const f = m.newFlight(0, 100, 0, 0);
  f.rpm = 1;
  f.landed = false;
  f.y = 140;
  const seen = fly(f, { fwd: 0, turn: 0, lift: -1 }, flat(100, roof), 8);
  check(seen.has("bump") && f.y >= 119 && !seen.has("crash"), `sinking onto a roof stops on top (${f.y.toFixed(1)} m)`);
  const inside = m.newFlight(0, 110, 0, 0);
  inside.rpm = 1;
  inside.landed = false;
  fly(inside, UP, flat(100, roof), 6);
  check(inside.y > 120, "one set down inside the roof can still climb out of it");
}

{
  const f = m.newFlight(0, 100, 0, 0);
  f.rpm = 1;
  fly(f, UP, flat(), 120);
  check(f.y - 100 <= m.CEILING + 1, `it stops climbing at the ceiling (${Math.round(f.y - 100)} m)`);
  const g = m.newFlight(1990, 100, 0, -Math.PI / 2);
  g.rpm = 1;
  fly(g, { fwd: 1, turn: 0, lift: 0.4 }, flat(), 5);
  check(g.x === 2000 && g.vx === 0, "it stops at the world's edge");
}

// the wire code: tagged, round-trips, never an XC code, so today's server passes it through unchanged
{
  const w = { pitch: 0, roll: 0, rpm: 0, landed: false };
  const v = m.heliToWire(-0.2, 0.15, 1);
  check((v & m.HELI_TAG_MASK) === m.HELI_TAG && v <= 0xffffff && !(v & (1 << 23)), "the code is a 24-bit HELI_TAG without the XC bit");
  check(m.heliFromWire(v, w) && Math.abs(w.pitch + 0.2) < 0.03 && Math.abs(w.roll - 0.15) < 0.03 && w.rpm === 1, "pitch, roll and rotor speed round-trip");
  check(
    m.heliFromWire(m.heliToWire(-5, 5, 0.5), w) && w.pitch < 0 && w.roll > 0 && Math.abs(w.rpm - 4 / 7) < 1e-9,
    "out-of-range tilt clamps instead of wrapping",
  );
  const others = [0, 0x100000, 0x400000, 0x500000, 0x600000, 0x700000, m.joinToWire(3, 40), m.TOW_TAG | (12 << 8), 1 << 23];
  check(
    others.every((o) => !m.heliFromWire(o, w)),
    "other features' codes are not a helicopter",
  );
  // what today's clients make of it: no reindeer, sled, tow, bus, climb or XC code, so they draw a player
  check(
    !m.mountFromWire(v) &&
      !m.sledFromWire(v) &&
      m.towFromWire(v) === -1 &&
      m.towerOf(v) === -1 &&
      !m.joinFromWire(v) &&
      !m.climbFromWire(v) &&
      !m.xcFromWire(v),
    "the existing decoders all ignore the helicopter code",
  );
  const walk = m.MODES.indexOf("walk");
  const st = m.validState([100, 5000, 100, 0, walk, 0, 0, 0, 0, 0, v, ""]);
  check(st && st[10] === v, "the server's validation passes the code through in mode walk");
}

{
  const L = () => ({});
  const idle = m.rotorLevels(0, 0, 0, L());
  const hover = m.rotorLevels(1, 0, 0, L());
  const fast = m.rotorLevels(1, 55, 0, L());
  const climbing = m.rotorLevels(1, 0, 7, L());
  check(idle.thump === 0 && idle.hiss === 0 && idle.whine === 0, "a stopped rotor is silent");
  check(hover.chopHz > m.rotorLevels(0.3, 0, 0, L()).chopHz, "the chop quickens with rotor speed");
  check(hover.thump > m.rotorLevels(0.5, 0, 0, L()).thump, "the thump grows with rotor speed");
  check(fast.hiss > hover.hiss && fast.chopDepth < hover.chopDepth, "speed adds air rush and thins the chop");
  check(climbing.whineHz > hover.whineHz && climbing.thump > hover.thump, "climbing strains the turbine up");
  const wild = m.rotorLevels(9, -50, 99, L());
  check(Object.values(wild).every((v) => Number.isFinite(v)) && wild.thump <= 1.5, "out-of-range input stays finite and bounded");
}

{
  const w = { pitch: 0, roll: 0, rpm: 0, landed: true };
  check(m.heliFromWire(m.heliToWire(0, 0, 1), w) && !w.landed, "a code without the landed bit (any older pilot) is not landed");
  check(
    m.heliFromWire(m.heliToWire(-0.35, 0.35, 1, true), w) && w.landed && w.rpm === 1 && w.pitch < 0,
    "the landed bit rides beside pitch, roll and rotor speed",
  );
  check(
    m.heliFromWire(m.heliToWire(0.2, -0.2, 0, true), w) && w.landed && w.rpm === 0 && Math.abs(w.pitch - 0.2) < 1e-9 && Math.abs(w.roll + 0.2) < 1e-9,
    "the landed bit leaves a stopped rotor and the tilt exact",
  );
  const g = m.heliToWire(0.1, -0.1, 0.5, true, true);
  check((g & m.HELI_BEAT) !== 0 && (m.heliToWire(0.1, -0.1, 0.5, true, false) & m.HELI_BEAT) === 0, "the heartbeat bit flips the code");
  check(m.heliFromWire(g, w) && w.landed && Math.abs(w.rpm - 4 / 7) < 1e-9 && Math.abs(w.pitch - 0.1) < 1e-9, "the heartbeat disturbs nothing else");
  const gs = m.validState([10, 1200, -30, 0, m.MODES.indexOf("walk"), 0, 0, 0, 0, 0, g, ""]);
  check(gs && gs[10] === g && g <= 0xffffff && !(g & (1 << 23)), "the server passes a landed, beating pilot code through unchanged");
  check(
    !m.mountFromWire(g) &&
      !m.sledFromWire(g) &&
      m.towFromWire(g) === -1 &&
      m.towerOf(g) === -1 &&
      !m.joinFromWire(g) &&
      !m.climbFromWire(g) &&
      !m.xcFromWire(g),
    "the existing decoders ignore the landed, beating pilot code",
  );
  const p = { pilot: -1, seat: -1 };
  const v = m.paxToWire(4095, 2);
  check((v & m.HELI_TAG_MASK) === m.PAX_TAG && v <= 0xffffff && !(v & (1 << 23)), "the passenger code is a 24-bit PAX_TAG without the XC bit");
  check(m.paxFromWire(v, p) && p.pilot === 4095 && p.seat === 2, "pilot id and seat round-trip");
  check(m.paxFromWire(m.paxToWire(7, 0), p) && p.pilot === 7 && p.seat === 0, "seat 0 of a low id round-trips");
  check(!m.paxFromWire(m.PAX_TAG | 3 | (7 << 8), p), "a seat past the last is refused");
  const others = [0, m.heliToWire(0.1, 0.1, 1, true), 0x100000, 0x400000, 0x500000, 0x600000, 0x700000, m.joinToWire(3, 40), m.TOW_TAG | (12 << 8), 1 << 23];
  check(
    others.every((o) => !m.paxFromWire(o, p)),
    "other features' codes, the pilot's included, are not a passenger",
  );
  check(!m.heliFromWire(v, w), "a passenger is not a pilot");
  check(
    !m.mountFromWire(v) &&
      !m.sledFromWire(v) &&
      m.towFromWire(v) === -1 &&
      m.towerOf(v) === -1 &&
      !m.joinFromWire(v) &&
      !m.climbFromWire(v) &&
      !m.xcFromWire(v),
    "the existing decoders all ignore the passenger code (older clients draw a player)",
  );
  const st = m.validState([10, 1200, -30, 0, m.MODES.indexOf("walk"), 0, 0, 0, 0, 0, v, ""]);
  check(st && st[10] === v, "the server's state check passes the passenger code through unchanged");
  check(m.freeSeat(0) === 0 && m.freeSeat(0b001) === 1 && m.freeSeat(0b011) === 2 && m.freeSeat(0b101) === 1, "the lowest free seat is taken");
  check(m.freeSeat(0b111) === -1 && m.SEATS.length === m.PAX_SEATS, "three seats, and none when all are held");
  const inCabin = (x, y, z) => (x / 1.15) ** 2 + ((y - 1.55) / 1.05) ** 2 + ((z + 0.2) / 2.1) ** 2 < 1;
  check(
    m.SEATS.every(([x, z]) => inCabin(x, m.SEAT_LIFT + 0.1, z) && inCabin(x, m.SEAT_LIFT + 1.8, z)),
    "every seat hides a standing passenger inside the cabin",
  );
  const o = { x: 0, z: 0 };
  m.seatAt(100, 50, 0, 2, o);
  check(Math.abs(o.x - 100) < 1e-9 && Math.abs(o.z - 50.9) < 1e-9, "with no turn a seat sits at its own offset");
  m.seatAt(100, 50, Math.PI / 2, 2, o);
  check(Math.abs(o.x - 100.9) < 1e-9 && Math.abs(o.z - 50) < 1e-9, "a quarter turn swings the back seat round with the cabin");
  m.seatAt(0, 0, Math.PI / 2, 0, o);
  check(Math.abs(o.x - 0.55) < 1e-9 && Math.abs(o.z - 0.42) < 1e-9, "a side seat turns the way three.js turns the model");
  const seen = new Set();
  for (let i = 0; i < m.PAX_SEATS; i++) {
    m.seatAt(0, 0, 1.1, i, o);
    seen.add(`${o.x.toFixed(2)},${o.z.toFixed(2)}`);
  }
  check(seen.size === m.PAX_SEATS, "no two seats coincide");

  const T = m.MAX_TILT;
  const at = { x: 0, y: 0, z: 0 };
  let carried = true;
  for (const pitch of [-T, 0, T])
    for (const roll of [-T, 0, T])
      for (let i = 0; i < m.PAX_SEATS; i++) {
        const h = { x: 100, y: 300, z: 50, yaw: 1.1, pitch, roll };
        m.tiltedSeat(h, i, at);
        const turn = new m.Euler(pitch, h.yaw, -roll, "YXZ");
        const [sx, sz] = m.SEATS[i];
        const pose = { rootPitch: 0, rootRoll: 0 };
        m.lean(h, pose);
        const body = new m.Matrix4().makeRotationY(h.yaw).multiply(new m.Matrix4().makeRotationFromEuler(new m.Euler(pose.rootPitch, 0, pose.rootRoll)));
        for (const up of [0, 1.9]) {
          const inModel = new m.Vector3(sx, m.FLOOR_M + up, sz).applyEuler(turn);
          const drawn = new m.Vector3(0, up, 0).applyMatrix4(body);
          carried &&= Math.hypot(at.x - 100 + drawn.x - inModel.x, at.y - 300 + drawn.y - inModel.y, at.z - 50 + drawn.z - inModel.z) < 1e-9;
        }
      }
  check(carried, "in a leaning helicopter a passenger leans with it, from the feet to the head, as if part of the model");
}

{
  m.addTallSolid(10, 20, 1.2, 100);
  check(m.hitsTallSolid(10, 60, 20, 2.4), "a mast blocks the helicopter at 60 m");
  check(!m.hitsTallSolid(10, 105, 20, 2.4), "the helicopter clears the mast top");
  check(!m.hitsTallSolid(30, 60, 20, 2.4), "the helicopter passes beside a mast");
  const rim = { x: 12, z: 20 };
  check(m.offTallSolids(rim, 60, 1.3) && Math.abs(rim.x - 12.5) < 1e-9 && rim.z === 20, "a rotor in a mast is moved out of it");
  check(!m.offTallSolids({ x: 12, z: 20 }, 105, 1.3), "over its top it is not");
}

{
  const forest = m.forestRegistry.current;
  m.forestRegistry.current = { eachTrunk: (x, z, r, fn) => Math.hypot(x, z) < r + 0.2 && fn(0, 0, 0.2, 10) };
  const ground = () => 100;
  const at = { x: 1, z: 0 };
  check(m.inTreeAt(at, 2, 103, ground) && Math.abs(at.x - 2.2) < 1e-9, "a tree moves the helicopter aside");
  check(!m.inTreeAt({ x: 1, z: 0 }, 2, 109.5, ground), "over the treetop it flies free");
  m.forestRegistry.current = forest;
}

{
  const pad = { x: 10, y: 200, z: 20 };
  check(m.onPad(pad, { x: 10, y: 200, z: 20 }) && m.onPad(pad, { x: 17, y: 201, z: 24 }), "a helicopter on the pad, or with its rotor over it, takes the pad");
  check(!m.onPad(pad, { x: 10, y: 206, z: 20 }), "one flying over the parked rotor does not");
  check(!m.onPad(pad, { x: 22, y: 200, z: 20 }), "one standing clear of the pad does not");
  check(m.padTaken(false, true, 5, 110) && m.padTaken(true, false, 109, 110), "the pad's own stays away while the camera could see it return");
  check(!m.padTaken(true, false, 111, 110) && !m.padTaken(false, false, 5, 110), "it returns out of sight, and never leaves an empty pad for nothing");
}

{
  const pad = { x: 10, y: 200, z: 20 };
  const open = { heightAt: () => 200, clear: () => true };
  const others = [];
  const occupied = (at) => others.some((h) => m.onPad(at, h));
  for (let i = 0; i < 3; i++) {
    const at = m.findStand(pad, open, occupied);
    const h = { x: at.x, y: 200, z: at.z };
    check(!m.onPad(pad, h) && !occupied(h) && Math.hypot(h.x - pad.x, h.z - pad.z) < 40, `helicopter ${i + 2} stands beside the pad, clear of the others`);
    others.push(h);
  }
  const east = m.findStand(pad, { heightAt: () => 200, clear: (x) => x > 60 }, () => false);
  check(east.x > 60, "it stands only on open ground");
  check(m.findStand(pad, { heightAt: () => 200, clear: () => false }, () => false) === null, "with no open ground there is no stand");
  let room = Infinity;
  const narrow = (x, z, r) => {
    room = Math.min(room, r);
    return true;
  };
  m.findStand(pad, { heightAt: () => 200, clear: narrow }, () => false);
  check(room >= 5.2, "a stand has room for the whole rotor");
  check(m.findStand(pad, { heightAt: () => 200, clear: (x) => x > 90 }, () => false) === null, "open ground far from the pad is no stand");
}

{
  const pad = { x: 10, y: 200, z: 20 };
  const cam = new m.PerspectiveCamera();
  cam.position.set(10, 202, 30);
  const w = { pitch: 0, roll: 0, rpm: 0, landed: true };
  const r = new m.RemoteHelis(() => 200);
  const seen = () => {
    r.see(4, pad.x, pad.y, pad.z, 0, w, DT);
    r.frame(cam, DT, pad, null);
  };
  seen();
  check(r.outranks(7, pad) && !r.outranks(2, pad), "of two who rent at once, only the higher id moves off the pad");
  check(!r.outranks(7, { x: 40, y: 200, z: 20 }), "one standing elsewhere is left alone");
  for (let i = 0; i < 3; i++) r.frame(cam, DT, pad, null);
  check(r.occupies(pad) && !r.outranks(7, pad), "one its pilot left takes the pad, but moves nobody");
  const other = (x, landed, frames) => {
    w.landed = landed;
    for (let i = 0; i < frames; i++) {
      r.see(9, x, pad.y + (landed ? 0 : 2), pad.z, 0, w, DT);
      r.frame(cam, DT, pad, null);
    }
  };
  other(pad.x + 1, true, 30);
  other(pad.x + 40, true, 5);
  other(pad.x + 1, true, 40);
  check(r.pose(4), "one that only glides across it, twice, takes nobody's place");
  other(pad.x + 1, false, 90);
  check(r.pose(4) && !r.crowds(pad) && !r.outranks(12, pad), "nor does one hovering low over it");
  other(pad.x + 12, true, 90);
  check(r.pose(4), "nor one that stands beside it");
  other(pad.x + 1, true, 70);
  check(!r.pose(4) && r.pose(9) && r.crowds(pad), "a pilot who stays in its place replaces the one left there");
}

{
  const pad = { x: 10, y: 200, z: 20 };
  const cam = new m.PerspectiveCamera();
  const w = { pitch: 0, roll: 0, rpm: 0, landed: true };
  const left = (x, own) => {
    const r = new m.RemoteHelis(() => 200);
    cam.position.set(x, 202, 30);
    r.see(4, x, 200, pad.z, 0, w, DT);
    for (let i = 0; i < 90; i++) {
      if (!own) r.see(9, x + 1, 200, pad.z, 0, w, DT);
      r.frame(cam, DT, pad, own);
    }
    return !!r.pose(4);
  };
  check(!left(pad.x, { x: pad.x + 2, y: 200, z: 20 }), "the player's own helicopter replaces one left where it lands");
  check(left(pad.x, { x: pad.x + 14, y: 200, z: 20 }), "but not one it stands beside");
  check(!left(pad.x + 40, null) && left(pad.x + 500, null), "one left far from the pad stays, whoever lands by it");
}

{
  const pad = { x: 10, y: 200, z: 20 };
  const p = m.heliAt(pad, { x: 2000, y: 700, z: 0 }, 1, 2, m.filmStart(true, true), () => 200, { x: 0, y: 0, z: 0, yaw: 0 });
  check(!m.onPad(pad, p) && p.x === pad.x && p.z === pad.z, "the scenic film opens well above a helicopter on the pad");
  check(m.filmStart(true, false) === 0 && m.filmStart(false, false) > 0, "it opens on the pad when the pad's own is there, and in the air from the airport");
}

{
  const at = [100_000, -50_000, 1024];
  const st = [101_000, 60_000, -50_000, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const q = m.validQuest("mark", m.HELI_QID, at);
  check(q && String(q.data) === String(at), "the relay every server has passes a parked helicopter through unchanged");
  check(m.validHeli("mark", at, st) && m.validHeli("leave", [], null), "the server lets an owner report theirs, also from high up, and take it back");
  check(!m.validHeli("mark", at, null) && !m.validHeli("mark", at, [130_000, ...st.slice(1)]), "but not one far from them");
  check(
    !m.validHeli("mark", at.slice(0, 2), st) &&
      !m.validHeli("mark", [...at.slice(0, 2), 4096], st) &&
      !m.validHeli("mark", ["a", 1, 1], st) &&
      !m.validHeli("open", at, st),
    "nor a malformed one",
  );
  const indoors = [-330, 0, 410, ...st.slice(3, 11), "pub"];
  check(m.validHeli("mark", at, indoors, [101_000, -50_000]), "from inside a building it is measured from the door the owner went in by");
  check(!m.validHeli("mark", at, indoors, [130_000, -50_000]), "so one far from that door is still refused");
  check(
    m.validHeli("mark", at, indoors) && m.validHeli("mark", at, indoors, null),
    "an owner who came back online indoors has no such place yet and is believed",
  );
  check(!m.validHeli("mark", at, [130_000, ...st.slice(1)], [101_000, -50_000]), "outdoors only where they are now counts");
  const stood = { x: 1000, y: 200, z: -500 };
  check(!m.goesHome(stood, { x: 1080, y: 200, z: -430 }) && m.goesHome(stood, { x: 1080, y: 200, z: -420 }), "it goes home once its owner is 110 m away");
  const fly = flatSource(new URL("../src/heli/fly.feature.ts", import.meta.url));
  check(fly.includes("if(goesHome(parked,f.state.player))"), "judged by the owner's place outdoors, not the camera, which is in room coordinates indoors");
  const p = m.parkedFromWire(at);
  check(p.x === 1000 && p.z === -500 && Math.abs(p.yaw - Math.PI / 2) < 1e-9, "the place and heading come back");
}

{
  const sent = [];
  let up = true;
  let tries = 0;
  const call = new m.ParkedCall((op, d) => {
    tries++;
    return up && !!sent.push([op, ...d]);
  });
  const f = { x: 1, z: 3, yaw: -Math.PI / 2 };
  call.update(null, false, 0);
  check(tries === 0, "with none parked nothing is sent");
  up = false;
  for (let t = 0; t < 1000; t += 10) call.update(f, false, t);
  check(tries === 4, "offline it tries a few times a second, not every frame");
  up = true;
  call.update(f, false, 1000);
  call.update(f, false, 5000);
  check(sent.length === 1 && String(sent[0]) === "mark,100,300,3072", "a parked one is reported once, as soon as a message gets through");
  call.update(f, false, 6100);
  check(sent.length === 2, "and again as a heartbeat, for those who join later");
  f.x = 13;
  call.update(f, false, 6200);
  check(sent.length === 3 && sent[2][1] === 1300, "and at once when it moves aside");
  up = false;
  call.update(null, false, 6300);
  up = true;
  call.update(null, false, 6600);
  call.update(null, false, 6900);
  check(sent.length === 4 && String(sent[3]) === "leave", "it is taken back once when it goes home");
  call.update(f, false, 7000);
  call.update(null, true, 7100);
  call.update(null, true, 7400);
  check(sent.length === 5, "flying off again needs no message");
}

{
  const pad = { x: 10, y: 200, z: 20 };
  const w = { pitch: 0, roll: 0, rpm: 0, landed: true };
  const cam = new m.PerspectiveCamera();
  cam.position.set(10, 202, 30);
  const r = new m.RemoteHelis(() => 200);
  const run = (s, each) => {
    for (let t = 0; t < s; t += DT) {
      each?.();
      r.frame(cam, DT, pad, null);
    }
  };
  const say = (id, x, z = 20, yaw = 1024) => r.hear(id, 1, "mark", [x * 100, z * 100, yaw], () => 200);
  const away = () => {
    cam.position.set(400, 202, 30);
    run(0.1);
    cam.position.set(10, 202, 30);
    run(0.1);
  };
  say(1, 10);
  r.hear(4, 1, "mark", [1, 2], () => 200);
  run(0.1);
  check(r.count === 0, "the player's own report, sent back by the room, and an unreadable one draw nothing");
  say(4, 10);
  run(0.1);
  check(r.pose(4)?.x === 10 && r.occupies(pad) && !r.flown(4), "a player who joins later sees the parked one, with nobody in it");
  check(r.nearestLanded(10, 20, 5) === -1, "and cannot ride along in it");
  run(2, () => r.see(9, 11, 200, 20, 0, w, DT));
  check(r.pose(4), "one its owner still has is not taken away for a pilot in its place");
  say(4, 22);
  run(0.1);
  check(r.pose(4).x === 22 && Math.abs(r.pose(4).yaw - Math.PI / 2) < 1e-9 && r.pose(4).y === 200 && r.count === 2, "it moves when its owner's does");
  cam.position.set(400, 202, 30);
  run(0.1);
  check(!r.pose(4), "it is not drawn from far away");
  cam.position.set(10, 202, 30);
  run(0.1);
  check(r.pose(4)?.x === 22, "coming back shows it again");
  r.hear(4, 1, "leave", [], () => 200);
  run(0.1);
  check(r.pose(4), "when it goes home it does not vanish before the eyes of those beside it");
  cam.position.set(400, 202, 30);
  run(0.1);
  cam.position.set(10, 202, 30);
  run(0.1);
  check(!r.pose(4), "and it is gone when they come back");

  const beat = new m.ParkedCall((_op, d) => {
    r.hear(5, 1, "mark", d, () => 200);
    return true;
  });
  let ms = 0;
  run(30, () => beat.update({ x: 22, z: 20, yaw: 1 }, false, (ms += DT * 1000)));
  away();
  check(r.pose(5), "one its owner keeps reporting stays, for as long as they do");
  run(17);
  cam.position.set(400, 202, 30);
  run(0.1);
  cam.position.set(10, 202, 30);
  run(0.1);
  check(!r.pose(5), "one whose owner fell silent is forgotten");

  run(0.1, () => r.see(6, 22, 200, 20, 0, w, DT));
  say(6, 22);
  run(0.3, () => r.see(6, 22, 200, 20, 0, w, DT));
  run(0.1);
  check(r.pose(6)?.x === 22 && r.pose(6).yaw > 1.5, "a report that comes while the pilot is still drawn aboard is kept");
  run(1, () => r.see(6, 22, 200, 20, 0, w, DT));
  run(0.1, () => r.see(6, 60, 220, 20, 0, { ...w, landed: false }, DT));
  run(0.1);
  check(!r.pose(6), "flying off ends it, so it does not jump back when the pilot is lost in the air");

  run(0.1, () => r.see(7, 22, 200, 20, 0, w, DT));
  run(0.1);
  say(8, 22);
  run(0.1);
  check(!r.pose(7) && r.pose(8), "one left behind makes way when it is reported again under another id");

  run(0.1, () => r.see(10, 30, 200, 20, 0, w, DT));
  run(0.1);
  say(8, 22);
  run(0.1);
  check(r.pose(10) && r.pose(8), "one left 8 m away stays");

  say(11, 60);
  run(0.3, () => r.see(11, 35, 230, 20, 0, { ...w, landed: false }, DT));
  run(0.1);
  check(r.pose(11)?.x === 60 && r.pose(11).y === 200, "a crash is reported before the pilot is drawn arriving, and stands where it fell");

  r.keepReports(new Map([[8, 1]]));
  away();
  check(r.pose(8) && !r.pose(11), "what a player who left the room reported is forgotten");
}

{
  const stand = { x: 50, y: 100, z: -20, yaw: 0.7 };
  const s = Math.sin(stand.yaw),
    c = Math.cos(stand.yaw);
  const show = (solid) => {
    m.clearStanding();
    m.addStanding(stand);
    m.publishStanding(solid);
  };
  show(true);
  const model = m.buildHelicopter().group;
  model.position.set(stand.x, stand.y, stand.z);
  model.rotation.y = stand.yaw;
  model.updateMatrixWorld(true);
  const v = new m.Vector3();
  let poke = 0;
  for (const mesh of model.children) {
    const pos = mesh.geometry?.getAttribute("position");
    for (let i = 0; pos && i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.y < 0.9 || v.y > 2 || Math.abs(v.x) > 1.3) continue;
      mesh.localToWorld(v);
      const at = { x: v.x, z: v.z };
      if (!m.collideDyn(at, 0.35, stand.y)) poke = Math.max(poke, 1);
    }
  }
  check(!poke, "somebody on foot is stopped by the whole cabin and tail as drawn");
  const van = { x: stand.x - s * 1, z: stand.z - c * 1 - 3, yaw: 0 };
  check(
    m.pushOutline(van, m.outlineOf("van", ""), (p, r) => m.collideDyn(p, r, stand.y)),
    "and so is a van",
  );
  const pilotSeat = { x: stand.x, z: stand.z };
  show(false);
  check(!m.collideDyn(pilotSeat, 0.35, stand.y), "whoever sits in one is not pushed out of it");
  check(m.onStanding(51, 102, -20, 2.4) && !m.onStanding(51, 104, -20, 2.4), "another helicopter flies over it, not into it");
  m.clearStanding();
  m.publishStanding(true);
  check(!m.collideDyn(pilotSeat, 0.35, stand.y), "once it has flown off its place is free");
}

{
  // hovering between trees that all reach under the rotor
  let swing = 0;
  for (let seed = 1; seed <= 40; seed++) {
    let n = seed * 7919;
    const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
    const trees = Array.from({ length: 25 }, (_, i) => [((i % 5) - 2) * 7 + rnd() * 6 - 3, (Math.floor(i / 5) - 2) * 7 + rnd() * 6 - 3]);
    const wood = {
      ...flat(),
      offWalls: (at, _y, r) => {
        let hit = false;
        for (const [x, z] of trees) {
          const d = Math.hypot(at.x - x, at.z - z);
          if (d >= r + 0.2 || d < 1e-6) continue;
          at.x = x + ((at.x - x) / d) * (r + 0.2);
          at.z = z + ((at.z - z) / d) * (r + 0.2);
          hit = true;
        }
        return hit;
      },
    };
    const f = Object.assign(m.newFlight(rnd() * 8 - 4, 104, rnd() * 8 - 4, rnd() * 6), { rpm: 1, landed: false });
    fly(f, STILL, wood, 20);
    for (let i = 0; i < 30; i++) {
      const { x, z } = f;
      m.stepFlight(f, STILL, wood, DT);
      swing = Math.max(swing, Math.hypot(f.x - x, f.z - z));
    }
  }
  check(swing < 0.01, `wedged between trees it hangs still (${(swing * 100).toFixed(1)} cm a step)`);
}

{
  const r = new m.RemoteHelis(() => 200);
  const w = { pitch: 0, roll: 0, rpm: 1, landed: true };
  const camera = new m.PerspectiveCamera();
  camera.position.set(20, 202, 20);
  camera.updateMatrixWorld(true);
  r.see(1, 22, 200, 20, 0, w, DT);
  r.see(2, 40, 215, 20, 0, { ...w, landed: false }, DT);
  const solid = [];
  r.eachLanded((p) => solid.push(p.x));
  check(solid.join() === "22", `a friend's helicopter is solid on the ground and not in the air (${solid.join()})`);

  const frames = [];
  const parts = { heli: { standing: null }, heliFly: { flight: null, parked: null, remotes: r } };
  let dispose = () => {};
  m.standingFeature.mount({ get: (id) => parts[id], onFrame: (_phase, fn) => frames.push(fn), onDispose: (fn) => (dispose = fn) });
  const stopped = (x, state = {}) => {
    for (const fn of frames) fn({ state });
    return m.collideDyn({ x, z: 20 }, 0.35, 200);
  };
  check(stopped(22.1) && !stopped(40.1), "a friend's landed helicopter stops the player");
  check(!stopped(22.1, { heliRide: 1 }), "but not a passenger");
  parts.heliFly.flight = {};
  check(!stopped(22.1), "nor a pilot");
  parts.heliFly.flight = null;
  parts.heliFly.parked = { x: 60, y: 200, z: 20, yaw: 0 };
  parts.heli.standing = { x: 80, y: 200, z: 20, yaw: 0 };
  check(stopped(60.1) && stopped(80.1), "the player's own parked one and the pad's stop them too");
  dispose();
  check(!m.collideDyn({ x: 60.1, z: 20 }, 0.35, 200), "and none is left behind when the game ends");
}

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
