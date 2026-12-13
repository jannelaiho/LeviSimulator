// Node unit checks for deterministic replay (src/sim/replay.ts): a scripted session of walking drunk, skiing and
// teleporting is recorded, survives a JSON round trip, and replays to the same state hashes; a changed input or
// seed is caught at the first checkpoint after it.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { Recorder, replay, hashState, HASH_EVERY } from "./src/sim/replay.ts"; export { step } from "./src/sim/index.ts"; export { newState, TICK } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { Recorder, replay, hashState, HASH_EVERY, step, newState, TICK } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// a plain slope falling to +z, steep enough to ski down
const SLOPE = 0.25;
const world = {
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: (_x, z) => -SLOPE * z,
  normalAt: (_x, _z, o) => {
    const n = Math.hypot(SLOPE, 1);
    o.x = 0;
    o.y = 1 / n;
    o.z = SLOPE / n;
    return o;
  },
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => null,
};

const TICKS = 930; // not a multiple of HASH_EVERY, so finish() adds a last hash
const base = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
/** the input and commands of tick t: walk drunk, turn, put skis on, ski with turns, jump, teleport back */
function script(t) {
  const commands = [];
  let input = base;
  if (t < 240) input = { ...base, forward: 1, run: t > 60, right: t > 150 ? 0.5 : 0 };
  else if (t === 240) commands.push({ type: "toggleSkis" });
  else if (t < 600) input = { ...base, forward: 1, right: Math.sin(t / 40) > 0 ? 1 : -1, camYaw: Math.PI, jump: t === 420 };
  else if (t === 600) commands.push({ type: "teleport", x: 5, z: -20, yaw: 1 });
  else input = { ...base, forward: t % 120 < 60 ? 1 : 0, right: 0.3 };
  return { input, commands };
}

function session(seed, tweak) {
  const s = newState(0, 0, seed);
  s.stats.hasSkis = true;
  s.stats.intox = 70; // drunk enough to stumble, which draws on the seeded random source
  const rec = new Recorder(s);
  const modes = new Set();
  for (let t = 0; t < TICKS; t++) {
    let { input, commands } = script(t);
    if (tweak) ({ input, commands } = tweak(t, input, commands));
    const sent = commands.slice();
    step(s, input, commands, world, TICK);
    rec.tick(input, sent, s);
    s.events.length = 0;
    modes.add(s.player.mode);
  }
  return { s, rec: rec.finish(s), modes };
}

const a = session(7);
console.log(
  `recorded ${a.rec.ticks} ticks, ${a.rec.frames.length} frames, ${a.rec.hashes.length} hashes, ${JSON.stringify(a.rec).length} bytes; modes ${[...a.modes].join(",")}`,
);
ok(a.modes.has("ski") && a.modes.has("walk"), "the scripted session walks and skis");
ok(a.rec.hashes.length === Math.ceil(TICKS / HASH_EVERY), `a hash every ${HASH_EVERY} ticks (${a.rec.hashes.length})`);
ok(a.rec.hashes.at(-1)[0] === TICKS, "the last hash is of the final step");
ok(a.rec.frames.length < TICKS / 2, "only changed inputs are stored");
ok(new Set(a.rec.hashes.map((h) => h[1])).size > a.rec.hashes.length / 2, "the state hash changes as the player moves");

const b = session(7);
ok(hashState(a.s) === hashState(b.s), "the same seed and inputs end in the same state");

const r = replay(JSON.parse(JSON.stringify(a.rec)), world);
ok(r.ok && r.ticks === TICKS && r.divergedAt === null, `a recording replays to the same hashes after a JSON round trip (${r.divergedAt ?? "no divergence"})`);
ok(hashState(r.state) === hashState(a.s), "the replayed end state matches the recorded one");

// a changed step is caught at the first checkpoint after it
const TAMPER = 300;
const changed = session(7, (t, input, commands) => ({ input: t === TAMPER ? { ...input, forward: -1 } : input, commands }));
const tampered = { ...a.rec, frames: changed.rec.frames };
const rt = replay(tampered, world);
const first = Math.ceil((TAMPER + 1) / HASH_EVERY) * HASH_EVERY;
ok(!rt.ok && rt.divergedAt === first, `one changed input is caught at the next checkpoint (tick ${rt.divergedAt}, expected ${first})`);

// a different seed changes what the drunk stumbles do
const c = session(8);
ok(hashState(c.s) !== hashState(a.s), "another seed gives another run");
const swapped = { ...a.rec, start: c.rec.start };
const rs = replay(swapped, world);
ok(!rs.ok, `replaying from another seed's start is caught (tick ${rs.divergedAt})`);

// the commands a step is given are not shared with the recording
const once = new Recorder(newState(0, 0, 3));
const cmds = [{ type: "teleport", x: 1, z: 2 }];
const s1 = newState(0, 0, 3);
step(s1, base, cmds, world, TICK);
once.tick(base, cmds, s1);
cmds[0].x = 99;
ok(once.finish(s1).frames[0].commands[0].x === 1, "the recorder keeps its own copy of the commands");

let threw = false;
try {
  replay({ ...a.rec, v: 99 }, world);
} catch {
  threw = true;
}
ok(threw, "a recording of another version is refused");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
