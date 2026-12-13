// Fighting: angry groups take turns (src/combat/tactics.ts) and a block or a slipped blow
// opens a counter window (src/sim/brawl.ts).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `
      export { MAX_ENGAGED, RING, COUNTER_T, COUNTER_SPEED, mayEngage, swingDone, takeTurn, TURN_IDLE, waitVelocity } from "./src/combat/tactics.ts";
      export { applyBrawlCommand, stepBrawl, brawlState } from "./src/sim/brawl.ts";
      export { MOVES, MOVE_BY_CODE, STANCE, moveBits } from "./src/combat/moves.ts";
      export { F, bathingOnWire } from "./src/net/protocol.ts";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const check = (ok, name, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) bad++;
};

// --- a fight move outdoors never reads as bathing: other players would see the kicker undressed
{
  for (let code = 1; code < m.MOVE_BY_CODE.length; code++) {
    const flags = m.F.grounded | m.F.swingA | m.moveBits(code, false);
    check(!m.bathingOnWire("walk", flags), `move ${m.MOVE_BY_CODE[code]} keeps the clothes on`);
  }
  for (const [name, code] of Object.entries(m.STANCE))
    check(!m.bathingOnWire("walk", m.F.grounded | m.moveBits(code, false)), `stance ${name} keeps the clothes on`);
  check(m.bathingOnWire("walk", m.F.grounded | m.F.seated | m.F.bathing), "a hot tub seat still undresses");
  check(m.bathingOnWire("walk", m.F.seated | m.F.bathing | m.F.swingA | m.moveBits(4, false)), "a bather swinging from the tub stays undressed");
  check(!m.bathingOnWire("ski", m.F.seated | m.F.bathing), "only walkers bathe");
}

// --- tactics helpers
{
  const v = { x: 0, z: 0 };
  m.waitVelocity(0, 6, 6, 1, v);
  check(v.z > 1 && Math.abs(v.x) < 1e-9, "a far waiter closes in without circling", `${v.x.toFixed(2)},${v.z.toFixed(2)}`);
  m.waitVelocity(0, 1, 1, 1, v);
  check(v.z < 0, "a waiter too close backs off to the ring", v.z.toFixed(2));
  m.waitVelocity(0, m.RING, m.RING, 1, v);
  const v2 = { x: 0, z: 0 };
  m.waitVelocity(0, m.RING, m.RING, -1, v2);
  check(Math.abs(v.z) < 1e-9 && Math.abs(v.x) > 0.5 && Math.sign(v.x) === -Math.sign(v2.x), "on the ring it sidesteps, each way by circle");
  m.waitVelocity(Number.NaN, 0, 0, 1, v);
  check(v.x === 0 && v.z === 0, "bad input gives no velocity");
  check(m.mayEngage(0, 0) && !m.mayEngage(m.MAX_ENGAGED, 0) && !m.mayEngage(0, 0.5), "engaging needs a free slot and no rest");
}

// --- five angry NPCs share the player: at most MAX_ENGAGED press in at once, and they take turns
{
  let seed = 7;
  const rng = { next: () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646 };
  const npcs = Array.from({ length: 5 }, () => ({ swing: 0 }));
  const law = { swing: 0 };
  let engaged = 0,
    maxEngaged = 0,
    swings = 0,
    lawSwings = 0;
  const turns = new Set();
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 20; i++) {
    // as src/npc/fight.ts: recount, then each NPC takes a turn and, while attacking, swings every ~1.2 s
    engaged = npcs.filter((f) => f.engaged).length;
    for (const f of [...npcs, law]) {
      const isLaw = f === law;
      engaged = m.takeTurn(f, isLaw, engaged, dt, rng);
      if (!f.engaged) continue;
      if (!isLaw) turns.add(f);
      if ((f.swing += dt) >= 1.2) {
        f.swing = 0;
        if (isLaw) lawSwings++;
        else swings++;
        engaged = m.swingDone(f, isLaw, engaged, rng);
      }
    }
    maxEngaged = Math.max(maxEngaged, npcs.filter((f) => f.engaged).length);
  }
  check(maxEngaged === m.MAX_ENGAGED, `at most ${m.MAX_ENGAGED} of 5 attack at once`, `max ${maxEngaged}`);
  check(turns.size === 5, "attackers back off and every one gets a turn", `${turns.size} of 5`);
  check(swings > 10, "the attacks keep coming", `${swings} swings in 20 s`);
  check(law.engaged && lawSwings >= 15, "a bouncer always presses in and takes no one's slot", `${lawSwings} swings`);
}

// --- an attacker that can't reach the player (stuck behind a table) gives up its turn
{
  const rng = { next: () => 0.5 };
  const stuck = {},
    other = {},
    third = {};
  for (let t = 0; t < m.TURN_IDLE + 0.5; t += 0.1) {
    // as src/npc/fight.ts: recount each frame; `other` keeps swinging, `stuck` never gets a swing in
    let engaged = [stuck, other, third].filter((f) => f.engaged).length;
    for (const f of [stuck, other, third]) engaged = m.takeTurn(f, false, engaged, 0.1, rng);
    other.flurry = 99;
    engaged = m.swingDone(other, false, engaged, rng);
  }
  check(!stuck.engaged && third.engaged, "a turn with no swing for TURN_IDLE seconds is handed on", `stuck ${stuck.engaged}, next ${third.engaged}`);
  const bouncer = {};
  m.takeTurn(bouncer, true, 0, 0, rng);
  for (let t = 0; t < m.TURN_IDLE * 2; t += 0.1) m.takeTurn(bouncer, true, 0, 0.1, rng);
  check(bouncer.engaged, "a bouncer never gives up");
}

// --- counter window in the sim
{
  const world = { features: { venues: [] }, collide: () => false, heightAt: () => 0 };
  const fresh = () => {
    const s = {
      time: 600,
      seed: 1,
      rng: 1,
      player: { mode: "walk", x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, yaw: 0, grounded: true, stumbleX: 0, stumbleZ: 0, speed: 0 },
      stats: { energy: 80, intox: 0, fun: 0, warmth: 80, money: 100, hangover: 0 },
      interior: null,
    };
    m.brawlState(s);
    return s;
  };
  // a blow from in front (dx, dz points from the attacker to us; we face -z, the attacker stands at -z)
  const jab = { a: "getHit", strength: 1, dx: 0, dz: 1, by: "person", text: "", zone: "head", move: "jab", breaksGuard: false };

  let s = fresh();
  m.applyBrawlCommand(s, { a: "swing", kind: "punch" }, world);
  const plain = s.brawl.swing;
  check(plain.move === "jab" && !plain.counter, "a swing out of nowhere is a plain jab");

  // a kick from a bench stands the sitter up: seated plus a move code would read as bathing to other players
  s = fresh();
  s.player.bench = { key: "bench:1", x: 0, z: 0, yaw: 0 };
  m.applyBrawlCommand(s, { a: "swing", kind: "shove", move: "pushkick" }, world);
  check(s.player.bench === null && !!s.brawl.swing, "swinging from an ordinary bench stands the sitter up");
  s = fresh();
  s.player.bench = { key: "y:hotTubs:1", x: 0, z: 0, yaw: 0 };
  m.applyBrawlCommand(s, { a: "swing", kind: "shove", move: "pushkick" }, world);
  check(!!s.player.bench && !!s.brawl.swing, "a hot tub bather keeps the seat while swinging");

  s = fresh();
  m.applyBrawlCommand(s, { a: "guard", on: true }, world);
  for (let i = 0; i < 10; i++) m.stepBrawl(s, world, 1 / 30);
  m.applyBrawlCommand(s, jab, world);
  check(
    s.brawl.blocks === 1 && s.brawl.counter === m.COUNTER_T,
    "a blocked blow opens the counter window",
    `blocks ${s.brawl.blocks}, window ${s.brawl.counter}`,
  );
  m.applyBrawlCommand(s, { a: "guard", on: false }, world);
  m.stepBrawl(s, world, 0.1);
  m.applyBrawlCommand(s, { a: "swing", kind: "punch" }, world);
  const c = s.brawl.swing;
  const cross = m.MOVES.cross;
  check(
    c?.counter && c.move === "cross" && Math.abs(c.hitAt - cross.hitAt * m.COUNTER_SPEED) < 1e-9,
    "a swing inside the window is a quicker counter cross",
    c ? `${c.move} hitAt ${c.hitAt.toFixed(3)}` : "no swing",
  );
  check(s.brawl.counter === 0 && s.brawl.counters === 1, "the counter uses the window up");
  while (s.brawl.swing && s.brawl.swing.t < s.brawl.swing.hitAt) m.stepBrawl(s, world, 1 / 60);
  check(s.brawl.strikeCounter === true, "the strike is flagged as a counter for the hit code");

  s = fresh();
  m.applyBrawlCommand(s, { a: "guard", on: true }, world);
  for (let i = 0; i < 10; i++) m.stepBrawl(s, world, 1 / 30);
  m.applyBrawlCommand(s, jab, world);
  m.stepBrawl(s, world, m.COUNTER_T + 0.05);
  m.applyBrawlCommand(s, { a: "swing", kind: "punch" }, world);
  check(!s.brawl.swing?.counter, "the window closes after COUNTER_T");

  s = fresh();
  m.applyBrawlCommand(s, { a: "dodge", dx: 0, dz: 1 }, world);
  m.stepBrawl(s, world, 0.1);
  m.applyBrawlCommand(s, jab, world);
  check(s.brawl.slips === 1 && s.brawl.counter > 0, "slipping a blow opens the window too");

  s = fresh();
  s.brawl.counter = m.COUNTER_T;
  m.applyBrawlCommand(s, { ...jab, dz: -1 }, world);
  check(s.brawl.counter === 0, "taking a hit closes the window");

  s = fresh();
  m.applyBrawlCommand(s, { a: "guard", on: true }, world);
  for (let i = 0; i < 10; i++) m.stepBrawl(s, world, 1 / 30);
  m.applyBrawlCommand(s, { ...jab, by: "deer" }, world);
  check(!(s.brawl.counter > 0), "an animal's blow opens no window");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
