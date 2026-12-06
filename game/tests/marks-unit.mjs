// Node unit checks for the interaction marks' choice (src/marks/select.ts) and their places (src/marks/points.ts):
// range, the cap, nearest and in front first, nothing for what cannot be used, dimmer for what is no help, fading
// out where each thing's own E prompt starts (src/player/reach.ts), one mark where a quest giver already shows its
// own, marks at the counter, not the hut, hidden for a whole tour, and by speed only when carried, on skis or driving.
//   node tests/marks-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [`export * from "./src/marks/select.ts";`, `export * from "./src/marks/points.ts";`, `export * as R from "./src/player/reach.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { selectMarks, markStrength, tooFast, riding, MARKS, interactionPoints, liftGate, R } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// the player at the origin, the camera 4 m behind, looking along -z
const view = { px: 0, pz: 0, cx: 0, cz: 4, fx: 0, fz: -1 };
const picks = () => Array.from({ length: MARKS.max }, () => ({ i: -1, alpha: 0, glyph: 0, dist: 0 }));
const run = (pts, levelOf = () => 1, quest = new Float32Array(0), qn = 0) => {
  const o = picks();
  const n = selectMarks(pts, view, levelOf, quest, qn, o);
  return o.slice(0, n);
};
const P = (x, z, kind = "buy", reach = 2.4) => ({ x, z, kind, ax: x, az: z, reach });

// ---- range
{
  const r = run([P(0, -10), P(0, -40), P(0, -MARKS.far - 1)]);
  ok(r.length === 1 && r[0].i === 0, `only the point in range gets a mark (${JSON.stringify(r.map((q) => q.i))})`);
  const door = run([P(0, -(MARKS.doorFar + 2), "door"), P(0, -(MARKS.doorFar + 2), "cash")]);
  ok(door.length === 1 && door[0].i === 1, "a door has a shorter range than a machine");
}

// ---- in view
{
  const r = run([P(0, 12), P(12, 0), P(0, -12)]);
  ok(r.length === 1 && r[0].i === 2, `points behind the camera or off to the side get none (${JSON.stringify(r.map((q) => q.i))})`);
}

// ---- cap, nearest first, in front first
{
  const pts = [];
  for (let k = 0; k < 9; k++) pts.push(P(0, -(6 + k * 2)));
  const r = run(pts);
  ok(r.length === MARKS.max, `never more than ${MARKS.max} marks (${r.length} of ${pts.length})`);
  ok(
    r.every((q, k) => q.i === k),
    `the nearest win, best first (${JSON.stringify(r.map((q) => q.i))})`,
  );
  // two at the same distance: the one straight ahead beats the one at the edge of view
  const side = run([P(9, -9 + 1e-3), P(0, -12.7)]);
  ok(side.length === 2 && side[0].i === 1, `straight ahead ranks before the edge of view (${JSON.stringify(side.map((q) => q.i))})`);
  // a door ranks behind a counter at the same distance
  const door = run([P(-0.5, -10, "door"), P(0.5, -10, "buy")]);
  ok(door[0].i === 1, "a door gives way to a counter at the same distance");
}

// ---- usable / no help / not usable
{
  const level = (i) => [1, 0, MARKS.dim][i];
  const r = run([P(-1, -10), P(0, -10), P(1, -10)], level);
  ok(!r.some((q) => q.i === 1), "a point that cannot be used now gets no mark");
  const full = r.find((q) => q.i === 0),
    dim = r.find((q) => q.i === 2);
  ok(full && dim && dim.alpha < full.alpha * 0.6, `a point that is no help now is drawn dimmer (${dim?.alpha.toFixed(2)} vs ${full?.alpha.toFixed(2)})`);
  let asked = 0;
  run([P(0, 30), P(0, -10)], (i) => (asked++, 1));
  ok(asked === 1, "usability is only asked for points in range and in view");
}

// ---- fades in reach (the prompt takes over), strongest at mid range
{
  ok(markStrength(5, -0.1) === 0 && markStrength(5, 0) === 0, "no mark inside reach");
  ok(markStrength(5, 1) > 0 && markStrength(5, 1) < markStrength(8, 4), "fading out as you walk up to it");
  ok(markStrength(12, 9) === 1, "full strength at mid range");
  ok(markStrength(MARKS.far - 2, 20) < 1 && markStrength(MARKS.far + 0.1, 20) === 0, "fading in at the edge of the range");
  const r = run([P(0, -1.5), P(0, -12)]);
  ok(r.length === 1 && r[0].i === 1, "a point within reach is not marked");
  const g = run([P(0, -5), P(0, -15)]);
  ok(g[0].glyph === 1 && g[1].glyph === 0, "the kind glyph shows only close up");
}

// ---- a quest giver who also sells shows one mark
{
  const q = new Float32Array([0.8, -10.5]);
  const r = run([P(0, -10), P(4, -14)], () => 1, q, 1);
  ok(r.length === 1 && r[0].i === 1, "no second mark where a quest giver's mark already is");
}

// ---- nothing allocated per call: the same pick objects come back
{
  const o = picks();
  const before = [...o];
  selectMarks([P(0, -6), P(0, -8), P(0, -10), P(0, -12), P(0, -14), P(0, -7)], view, () => 1, new Float32Array(0), 0, o);
  ok(
    o.every((q) => before.includes(q)),
    "picks are reused objects",
  );
}

// ---- places: at the counter, the machine front and the lift gate
{
  const hut = { x: 100, z: 50, yaw: Math.PI / 2, name: "SkiBuddy" };
  const atm = { id: "atm:1:1", kind: "atm", x: 10, z: 10, yaw: 0 };
  const lift = {
    id: "L1",
    name: "Gondola",
    type: "gondola",
    points: [
      [0, 0],
      [0, -100],
    ],
  };
  const v = { id: "v1", name: "Bar", kind: "bar", x: 0, z: 10, door: [0, 5] };
  const pts = interactionPoints({ huts: [hut], machines: [atm], lifts: [lift], venues: [v], toursDesk: { x: 0, z: 0, yaw: 0 } });
  const h = pts.find((p) => p.id.startsWith("skis:"));
  ok(h && h.x > hut.x + 2 && near(h.z, hut.z), `the rental mark is at the customer side of the counter (${h?.x.toFixed(1)}, ${h?.z.toFixed(1)})`);
  ok(h && near(h.yaw, hut.yaw), "standing there you face the counter");
  const a = pts.find((p) => p.kind === "cash");
  ok(a && near(a.x, 10) && a.z > 10.5, "the ATM mark is in front of the machine");
  const g = pts.find((p) => p.kind === "lift");
  ok(g && near(g.x, 0) && g.z > 10 && g.z < 14, `the lift mark is at the gate in front of the station (${g?.z.toFixed(1)})`);
  ok(g && near(-Math.sin(g.yaw), 0) && near(-Math.cos(g.yaw), -1), "at the gate you face up the lift");
  const d = pts.find((p) => p.kind === "door");
  ok(d && near(d.x, 0) && near(d.z, 5) && near(-Math.cos(d.yaw), 1), "a door mark is at the door, facing in");
  const t = pts.find((p) => p.id === "tours:desk");
  ok(t && near(t.z, -1.6), `the tours mark is where its E action measures from (${t?.z.toFixed(2)})`);
  ok(!liftGate({ ...lift, points: [[0, 0]] }, { x: 0, z: 0, yaw: 0 }), "a lift without a line has no gate");
}

// ---- every kind: no mark anywhere its own E prompt shows (the conditions of each E action, with its own reach)
{
  const fr = (x, z, yaw, d) => [x + Math.sin(yaw) * d, z + Math.cos(yaw) * d];
  const lift = {
    id: "L2",
    name: "Chair",
    type: "chair_lift",
    points: [
      [300, 0],
      [300, -200],
    ],
  };
  const src = {
    machines: [
      { id: "atm:0:0", kind: "atm", x: 0, z: 0, yaw: 0.4 },
      { id: "vend:0:0", kind: "vend", x: 40, z: 0, yaw: 2 },
    ],
    huts: [{ x: 80, z: 0, yaw: 1, name: "Hut" }],
    toursDesk: { x: 120, z: 0, yaw: -0.7 },
    stand: [160, 0],
    games: [
      { id: "game:molkky", x: 200, z: 0 },
      { id: "game:ice", x: 240, z: 0 },
    ],
    boards: [{ kind: "notice", x: 280, z: 0, name: "Board" }],
    lifts: [lift],
    fires: [{ id: "f1", x: 360, z: 0 }],
    venues: [{ id: "v9", name: "Bar", kind: "bar", x: 400, z: 8, door: [400, 0] }],
  };
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // where each E action offers its prompt (mirrors its own check, with the constant it imports)
  const prompt = {
    "things:atm:0:0": (q) => d(q, fr(0, 0, 0.4, R.MACHINE_FRONT)) < R.MACHINE_REACH,
    "things:vend:0:0": (q) => d(q, fr(40, 0, 2, R.MACHINE_FRONT)) < R.MACHINE_REACH,
    "skis:Hut:80": (q) => Math.min(d(q, fr(80, 0, 1, R.HUT_COUNTER_FRONT)), d(q, [80, 0]) - 1.5) < R.HUT_R,
    "tours:desk": (q) => d(q, fr(120, 0, -0.7, -R.DESK_FRONT)) < R.DESK_REACH,
    "season:stand": (q) => d(q, [160, 0]) < R.STAND_REACH,
    "game:molkky": (q) => d(q, [200, 0]) < R.COURT_REACH,
    "game:ice": (q) => d(q, [240, 0]) < R.ICE_HUT_REACH,
    "board:280:0": (q) => d(q, [280, 0]) < R.BOARD_REACH,
    "lift:L2": (q) => d(q, [300, 0]) < R.LIFT_REACH,
    "fire:f1": (q) => d(q, [360, 0]) < R.FIRE_REACH,
    "door:v9": (q) => d(q, [400, 0]) < R.DOOR_REACH,
  };
  const pts = interactionPoints(src);
  ok(
    Object.keys(prompt).every((id) => pts.some((p) => p.id === id)),
    `a point for every kind (${pts.map((p) => p.id).join(", ")})`,
  );
  for (const p of pts) {
    const inReach = prompt[p.id];
    if (!inReach) continue;
    let overlap = 0,
      shown = 0,
      prompted = 0;
    for (let x = -25; x <= 25; x += 0.25)
      for (let z = -25; z <= 25; z += 0.25) {
        const q = [p.ax + x, p.az + z];
        const s = markStrength(d(q, [p.x, p.z]), d(q, [p.ax, p.az]) - p.reach, p.kind === "door" ? MARKS.doorFar : MARKS.far);
        if (inReach(q)) {
          prompted++;
          if (s > 0) overlap++;
        } else if (s > 0) shown++;
      }
    ok(prompted > 0 && overlap === 0 && shown > 0, `${p.kind} ${p.id}: no mark where its prompt shows (${overlap} of ${prompted} spots), a mark further out`);
  }
  const lp = pts.find((p) => p.id === "lift:L2");
  const g = { x: 0, z: 0, yaw: 0 };
  liftGate(lift, g);
  ok(lp.reach === R.LIFT_REACH && d([g.x, g.z], [300, 0]) < R.LIFT_REACH, "the lift's mark is gone before you reach its gate: E works from 15 m");
}

// ---- speed: a sprint on foot keeps the marks; skis, a ride or a car going fast hide them
ok(!tooFast("walk", 7.8, false) && !tooFast("walk", 12, false), "on foot no speed hides the marks, a sprint included");
ok(tooFast("walk", 7.8, true) && !tooFast("walk", 4, true), "carried (a reindeer, a tour sled, a sled) above 5.5 m/s hides them, a slow ride does not");
ok(tooFast("ski", 6, false) && !tooFast("ski", 5, false) && tooFast("ski", -6, false), "on skis above 5.5 m/s hides them, either way along");
ok(tooFast("drive", 3.5, false) && !tooFast("drive", 2, false), "at the wheel above 3 m/s hides them");

// ---- a tour pins the player with no speed: hidden for the whole ride, not by speed
ok(riding("walk", true) && !tooFast("walk", 0, false), "on a tour the marks hide though the pinned player reports no speed");
ok(
  riding("lift", false) && riding("crashed", false) && !riding("walk", false) && !riding("ski", false),
  "a lift and a crash hide them; walking and skiing alone do not",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
