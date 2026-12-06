// Node unit checks for the interaction marks' choice (src/marks/select.ts) and their places (src/marks/points.ts):
// range, the cap, nearest and in front first, nothing for what cannot be used, dimmer for what is no help, fading
// out inside reach, one mark where a quest giver already shows its own, and marks at the counter, not the hut.
//   node tests/marks-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [`export * from "./src/marks/select.ts";`, `export * from "./src/marks/points.ts";`].join("\n"),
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
const { selectMarks, markStrength, MARKS, interactionPoints, liftGate } = M;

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
const P = (x, z, kind = "buy") => ({ x, z, kind });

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
  ok(markStrength(MARKS.reach - 0.1) === 0 && markStrength(1) === 0, "no mark inside reach");
  ok(markStrength(3.5) > 0 && markStrength(3.5) < markStrength(8), "fading out as you walk up to it");
  ok(markStrength(12) === 1, "full strength at mid range");
  ok(markStrength(MARKS.far - 2) < 1 && markStrength(MARKS.far + 0.1) === 0, "fading in at the edge of the range");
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
  ok(liftGate({ ...lift, points: [[0, 0]] }, { id: "", kind: "lift", x: 0, z: 0, yaw: 0 }) === null, "a lift without a line has no gate");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
