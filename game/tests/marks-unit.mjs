// Node unit checks for the interaction marks' choice (src/marks/select.ts) and their places (src/marks/points.ts):
// range, the cap, nearest and in front first, nothing for what cannot be used, dimmer for what is no help, fading
// out where each thing's own E prompt starts (src/player/reach.ts, or its zone in src/world/spots.ts), one mark where a quest giver already shows its
// own, marks at the counter, not the hut, none where a room's order prompt shows in any room of the world, hidden
// for a whole tour, and by speed only when carried, on skis or driving.
//   node tests/marks-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/marks/select.ts";`,
      `export * from "./src/marks/points.ts";`,
      `export * as R from "./src/player/reach.ts";`,
      `export * as S from "./src/world/spots.ts";`,
    ].join("\n"),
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
const { selectMarks, markStrength, reachGap, tooFast, riding, MARKS, interactionPoints, roomPoints, R, S } = M;
/** a spot used from in front, facing (nx, nz) from its face at (x, z) */
const spot = (kind, ref, x, z, yaw, half, depth) =>
  S.makeSpot({ kind, ref, name: ref, room: "", x, z, nx: Math.sin(yaw), nz: Math.cos(yaw), half, depth, back: S.COUNTER_LEAN_M, aim: S.ANY_FACING });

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

// ---- places: at the counter, the machine front and the lift entrance
{
  const hut = spot("hut", "0", 101.5, 50, Math.PI / 2, 1.9, S.COUNTER_REACH_M);
  const atm = spot("machine", "atm:1:1", 10, 10.33, 0, 0.67, 1.4);
  const lift = {
    id: "L1",
    name: "Gondola",
    type: "gondola",
    points: [
      [0, 0],
      [0, -100],
    ],
  };
  const gate = S.liftEntrySpot(lift);
  const desk = spot("kiosk", "tours", 0, -1, Math.PI, 1.3, S.COUNTER_REACH_M);
  const room = { ...spot("counter", "bar:1", 0, 0, 0, 2, 1.7), room: "bar" };
  const booth = spot("booth", "b1", 50, 50, 0, 1.25, 1.7);
  const v = { id: "v1", name: "Bar", kind: "bar", x: 0, z: 10, door: [0, 5] };
  const pts = interactionPoints({ spots: [hut, atm, gate, desk, room, booth], venues: [v] });
  const h = pts.find((p) => p.id.startsWith("skis:"));
  ok(
    h && h.x > 101.5 && near(h.z, 50) && S.inSpot(hut, h.x, h.z),
    `the rental mark is at the customer side of the counter (${h?.x.toFixed(1)}, ${h?.z.toFixed(1)})`,
  );
  ok(h && near(-Math.sin(h.yaw), -1) && near(-Math.cos(h.yaw), 0), "standing there you face the counter");
  const a = pts.find((p) => p.kind === "cash");
  ok(a && near(a.x, 10) && a.z > 10.5 && S.inSpot(atm, a.x, a.z), "the ATM mark is in front of the machine");
  const g = pts.find((p) => p.kind === "lift");
  const st = S.liftStation("gondola");
  ok(g && near(g.x, 0) && g.z > st.halfL && S.inSpot(gate, g.x, g.z), `the lift mark is in the entrance zone in front of the station (${g?.z.toFixed(1)})`);
  ok(g && near(-Math.sin(g.yaw), 0) && near(-Math.cos(g.yaw), -1), "there you face up the lift");
  const d = pts.find((p) => p.kind === "door");
  ok(d && near(d.x, 0) && near(d.z, 5) && near(-Math.cos(d.yaw), 1), "a door mark is at the door, facing in");
  const t = pts.find((p) => p.id === "tours:desk");
  ok(t && t.z < -1 && S.inSpot(desk, t.x, t.z), `the tours mark is in front of the hatch (${t?.z.toFixed(2)})`);
  ok(!pts.some((p) => p.id.includes("bar:1") || p.id.includes("b1")), "room counters and ticket booths make no outdoor mark here");
}

// ---- every kind: no mark anywhere its own E prompt shows (each E action's zone with the slack a shown prompt
//      keeps, or its circle with the constant it imports), and a mark further out
{
  const lift = {
    id: "L2",
    name: "Chair",
    type: "chair_lift",
    points: [
      [300, 0],
      [300, -200],
    ],
  };
  const spots = [
    spot("machine", "atm:0:0", 0, 0, 0.4, 0.67, 1.4),
    spot("machine", "vend:0:0", 40, 0, 2, 0.77, 1.4),
    spot("hut", "0", 80, 0, 1, 1.9, S.COUNTER_REACH_M),
    spot("kiosk", "tours", 120, 0, -0.7, 1.3, S.COUNTER_REACH_M),
    spot("stand", "fireworks", 160, 0, 0.3, 1.3, S.COUNTER_REACH_M),
    spot("shack", "pilkki", 240, 0, -2, 1.2, S.COUNTER_REACH_M),
    spot("board", "map:260:0", 260, 0, 1.2, 1.75, R.BOARD_REACH),
    S.liftEntrySpot(lift),
  ];
  const src = {
    spots,
    games: [{ id: "game:molkky", x: 200, z: 0 }],
    boards: [{ kind: "notice", x: 280, z: 0, name: "Board" }],
    fires: [{ id: "f1", x: 360, z: 0 }],
    venues: [{ id: "v9", name: "Bar", kind: "bar", x: 400, z: 8, door: [400, 0] }],
  };
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const held = (sp) => (q) => S.inSpot(sp, q[0], q[1], sp.kind === "lift" ? S.LIFT_SLACK : S.SPOT_SLACK);
  // where each E action offers its prompt (mirrors its own check, with the zone or the constant it uses)
  const prompt = {
    "things:atm:0:0": held(spots[0]),
    "things:vend:0:0": held(spots[1]),
    "skis:0": held(spots[2]),
    "tours:desk": held(spots[3]),
    "season:stand": held(spots[4]),
    "game:ice": held(spots[5]),
    "board:map:260:0": held(spots[6]),
    "lift:L2": held(spots[7]),
    "game:molkky": (q) => d(q, [200, 0]) < R.COURT_REACH,
    "board:280:0": (q) => d(q, [280, 0]) < R.BOARD_REACH,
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
      prompted = 0,
      edge = 0;
    for (let x = -25; x <= 25; x += 0.25)
      for (let z = -25; z <= 25; z += 0.25) {
        const q = [p.ax + x, p.az + z];
        const s = markStrength(d(q, [p.x, p.z]), reachGap(p, q[0], q[1]), p.kind === "door" ? MARKS.doorFar : MARKS.far);
        if (inReach(q)) {
          prompted++;
          if (s > 0) overlap++;
        } else if (s > 0) {
          shown++;
          // the fade starts right at the prompt's edge: a point a metre outside it already shows a little
          if (reachGap(p, q[0], q[1]) <= 1) edge++;
        }
      }
    ok(
      prompted > 0 && overlap === 0 && shown > 0 && edge > 0,
      `${p.kind} ${p.id}: no mark where its prompt shows (${overlap} of ${prompted} spots), a mark from its edge out`,
    );
  }
  const lp = pts.find((p) => p.id === "lift:L2");
  ok(lp.zone === spots[7] && S.inSpot(spots[7], lp.x, lp.z), "the lift's mark stands in the entrance zone it is boarded from");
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

// ---- every room of the world (the panorama restaurant's included): no mark at a counter where its prompt
//      shows, held prompt included; the old circle round the point did show one past it
{
  // the room layouts pull in modules that touch the browser as they load (a canvas, audio): just enough of one
  const noop = () => {};
  const ctx2d = () =>
    new Proxy(
      {},
      {
        get(t, k) {
          if (k in t) return t[k];
          if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
          if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
          if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
          return () => {};
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      },
    );
  globalThis.document = {
    createElement: (n) =>
      n === "canvas"
        ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
        : { style: {}, appendChild: noop, addEventListener: noop },
    querySelector: () => null,
    body: { appendChild: noop },
    addEventListener: noop,
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = noop;
  globalThis.removeEventListener = noop;
  globalThis.requestAnimationFrame = () => 0;
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
  globalThis.location = { search: "", href: "http://localhost/" };
  globalThis.screen = { width: 1920, height: 1080 };
  globalThis.localStorage = { getItem: () => null, setItem: noop };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.Image = class {};
  const L = await import(
    "data:text/javascript;base64," +
      Buffer.from(
        (
          await build({
            stdin: {
              contents: [`export { makeLayout } from "./src/interiors/layout.ts";`, `export { pointReach } from "./src/interiors/counterFaces.ts";`].join("\n"),
              resolveDir: new URL("..", import.meta.url).pathname,
              loader: "ts",
            },
            bundle: true,
            format: "esm",
            platform: "neutral",
            write: false,
            logLevel: "silent",
          })
        ).outputFiles[0].text,
      ).toString("base64")
  );
  const f = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
  const area = (pts) => {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return Math.abs(a / 2);
  };
  let counters = 0,
    zoned = 0,
    oldBoth = 0,
    rooms = 0,
    tuikku = 0;
  const both = [],
    unseen = [];
  for (const v of f.venues) {
    const b = f.buildings.find((q) => q.venueId === v.id);
    const lay = L.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: b ? area(b.points) : 0, own: /your hotel/i.test(v.name) });
    const pts = roomPoints(v.id, lay.points);
    if (pts.length) rooms++;
    for (const p of pts) {
      counters++;
      const lp = lay.points[Number(p.id.split(":").pop())];
      if (p.zone) zoned++;
      if (p.zone && /tuikku/i.test(v.name)) tuikku++;
      let n = 0,
        outside = 0;
      for (let x = -6; x <= 6; x += 0.1)
        for (let z = -6; z <= 6; z += 0.1) {
          const qx = p.x + x,
            qz = p.z + z;
          const s = markStrength(Math.hypot(qx - p.x, qz - p.z), reachGap(p, qx, qz));
          if (!L.pointReach(lp, qx, qz, S.SPOT_SLACK)) {
            if (s > 0) outside++;
            continue;
          }
          if (s > 0) n++;
          if (markStrength(Math.hypot(qx - p.x, qz - p.z), Math.hypot(qx - p.ax, qz - p.az) - p.reach) > 0) oldBoth++;
        }
      if (n) both.push(`${v.name}: ${lp.label} (${n})`);
      if (p.zone && !outside) unseen.push(`${v.name}: ${lp.label}`);
    }
  }
  ok(rooms > 30 && counters > 40 && zoned > 40, `room counters in every room built (${counters} in ${rooms} rooms, ${zoned} with a customer side)`);
  ok(tuikku > 0, `the panorama restaurant's counters are among them (${tuikku})`);
  ok(oldBoth > 0, `the old circle showed a mark where the order prompt shows (${oldBoth} grid points)`);
  ok(unseen.length === 0, `every counter with a customer side shows its mark outside its zone${unseen.length ? `: not ${unseen.slice(0, 6).join("; ")}` : ""}`);
  ok(both.length === 0, `no room counter shows its mark where its prompt shows${both.length ? `: ${both.slice(0, 6).join("; ")}` : ""}`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
