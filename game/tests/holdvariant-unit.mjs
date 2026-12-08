// Node unit checks for a Hold E variant laid over an action (src/crime/holdVariant.ts, used by the ski snatch and
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { ActionKeys, registerAction, HOLD_S } from "./src/player/actions.ts";`,
      `export { addHoldVariant } from "./src/crime/holdVariant.ts";`,
    ].join("\n"),
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { ActionKeys, registerAction, HOLD_S, addHoldVariant } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

const REACH = 1.8,
  LUNGE = 2.6;
const s = { player: { x: 0, z: 0, yaw: 0, mode: "walk" }, interior: null, blackout: false };
const people = [];
const dist = (b) => Math.hypot(b.x - s.player.x, b.z - s.player.z);
const nearest = () => {
  let best = null;
  for (const b of people) if (b.skis && dist(b) < REACH && (!best || dist(b) < dist(best))) best = b;
  return best;
};
const log = [];
const action = {
  id: "test:pickpocket",
  priority: 100,
  label: () => (nearest() ? "Pickpocket" : null),
  run: () => {
    const b = nearest();
    if (!b) return false;
    log.push(`tap ${b.name}`);
  },
};
registerAction(action);
addHoldVariant(
  action,
  {
    target: () => nearest(),
    stillThere: (_s, b) => b.skis && dist(b) < LUNGE,
    label: () => "Snatch the skis",
    act: (_s, b) => {
      b.skis = false;
      log.push(`snatch ${b.name}`);
    },
    missed: (_s, b) => log.push(`missed ${b.name}`),
  },
  () => s,
);
const keys = new ActionKeys([]);

function run(during, t1 = HOLD_S + 0.25) {
  log.length = 0;
  let t = 100 + Math.random();
  keys.press("E", s, t);
  for (let f = 1; t < 100 + t1 + 1; f++) {
    t += 0.05;
    during(f * 0.05);
    void action.hold;
    void action.holdLabel;
    keys.tick(s, t);
    if (f * 0.05 >= t1) break;
  }
  keys.release("E", s);
  return log.slice();
}
const reset = (...list) => {
  people.length = 0;
  people.push(...list);
};

{
  const a = { name: "A", x: 0, z: -1.1, skis: true };
  reset(a);
  let threw = null;
  let r = [];
  try {
    r = run((t) => (a.z = -1.1 - 2.5 * t));
  } catch (e) {
    threw = e;
  }
  ok(!threw, `no error when the target leaves during the hold (${threw?.message ?? "none"})`);
  ok(r.join() === "snatch A", `out of the prompt's ${REACH} m reach when the hold fires: the snatch lands on them (${r.join()})`);
}

{
  const a = { name: "A", x: 0, z: -1.0, skis: true };
  const b = { name: "B", x: 0.9, z: -1.2, skis: true };
  reset(a, b);
  const r = run((t) => (a.z = -1.0 - 2.5 * t));
  ok(r.join() === "snatch A" && b.skis, `the neighbour who became nearest keeps their skis; the one offered is robbed (${r.join()})`);
}

{
  const a = { name: "A", x: 0, z: -1.1, skis: true };
  const b = { name: "B", x: 0.9, z: -1.3, skis: true };
  reset(a, b);
  const r = run((t) => (a.z = -1.1 - 8 * t));
  ok(r.join() === "missed A" && a.skis && b.skis, `gone past ${LUNGE} m: nobody robbed (${r.join()})`);
}

{
  const a = { name: "A", x: 0, z: -1.1, skis: true };
  reset(a);
  const r = run(() => {}, 0.1);
  ok(r.join() === "tap A" && a.skis, `a tap pickpockets, no snatch (${r.join()})`);
}

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
