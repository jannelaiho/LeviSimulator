import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { DRAWN_FIGURE, drawFigure } from "./helpers/drawnFigure.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { staffAside, staffLook, staffPose, stationOf } from "./src/interiors/staff.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { FEAT, newPose, NUMERIC_POSE_KEYS, HELD_CLOTH, HELD_POLISH, HELD_POUR, HELD_SPOON } from "./src/npc/rig.ts";
export * as K from "./src/npc/skeleton.ts";
export * as THREE from "three";
${DRAWN_FIGURE}`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { K, THREE } = M;
const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

const FPS = 60;
const LATER = 100_000;
const ANGLES = M.NUMERIC_POSE_KEYS.filter((k) => !["expr", "held", "heldTilt", "rest", "restArms", "cig", "cigPuff"].includes(k));
const pose = M.newPose();
const at = new THREE.Vector3();
const tip = new THREE.Vector3();

/** Width, depth and height of what stands on a counter, as drawn. */
const ON_COUNTER = {
  pastryCase: [1.2, 0.5, 0.44],
  hotCase: [0.9, 0.45, 0.4],
  register: [0.35, 0.3, 0.12],
  tkMunkki: [0.7, 0.75, 0.24],
  tkSoup: [0.42, 1.02, 0.33],
  taps: [],
  coffeeMachine: [0.7, 0.45, 0.58],
};
const fixtures = (lay) =>
  lay.props
    .filter((p) => ON_COUNTER[p.t])
    .map((p) => {
      const [w, d, h] = p.t === "taps" ? [p.n * 0.16 + 0.1, 0.12, 0.5] : ON_COUNTER[p.t].with(0, p.w ?? ON_COUNTER[p.t][0]);
      const across = Math.abs(Math.sin(p.yaw ?? 0)) > 0.7;
      return { t: p.t, x: p.x, z: p.z, hx: (across ? d : w) / 2, hz: (across ? w : d) / 2, y0: p.y ?? 1.05, y1: (p.y ?? 1.05) + h };
    });

const colour = (h) => new THREE.Color(h);
const winter = {
  jacket: colour("#a03030"),
  pants: colour("#222222"),
  hat: colour("#3050a0"),
  skin: colour("#d8a880"),
  hair: colour("#4a3426"),
  glove: colour("#101010"),
  bulk: 1.2,
  scale: 1,
  seed: 0.4,
};
const WARM = M.FEAT.GLOVE | M.FEAT.MITTEN | M.FEAT.BACKPACK | M.FEAT.GOGGLES_UP | M.FEAT.FUR_TRIM;
for (const role of ["bartender", "chef"]) {
  const look = M.staffLook({ ...winter, feat: M.FEAT.HAIR | WARM }, role);
  ok(look.hatless && look.knit && look.glove.equals(winter.skin) && !(look.feat & WARM), `the ${role} is dressed for indoors`);
}

const kinds = new Set();
const used = new Set();
const rooms = venues.map((v) => [v, M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: 0 })]);
rooms.push([{ id: "airport", kind: "airport" }, M.airportLayout()]);
for (const [v, lay] of rooms) {
  const things = fixtures(lay);
  for (const s of lay.spots) {
    if (s.act !== "staff") continue;
    const st = M.stationOf(lay, s);
    const kind = [v.kind, s.role, st.ahead.toFixed(2), st.top.toFixed(2), JSON.stringify(st.places)].join();
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    const who = `${s.role} in ${v.id}`;
    if (!/ice/.test(s.role)) ok(st.top > 0.9 && st.top < 1.2, `${who} stands at something`);
    const seen = new Set();
    let last = null,
      foot = [null, null],
      slid = 0,
      low = 9,
      elbow = 0,
      busy = 0,
      typed = 0,
      astray = 0,
      spoon = 0,
      stirs = 0;
    const hit = new Set();
    const motions = new WeakMap();
    const look = M.staffLook(winter, s.role);
    const [sin, cos] = [Math.sin(s.yaw), Math.cos(s.yaw)];
    for (let f = 0; f < 150 * FPS; f++) {
      M.staffPose(pose, 40 + f / FPS, kinds.size * 1.37, st, look.bulk);
      const aside = M.staffAside();
      if (last) for (const [i, k] of ANGLES.entries()) ok(Math.abs(pose[k] - last[i]) < 0.35, `${who}: ${k} leaps`);
      last = ANGLES.map((k) => pose[k]);
      seen.add(pose.held);
      if (st.work === "till" && !pose.held && Math.min(pose.fistL, pose.fistR) > 0.24) {
        typed++;
        if (!st.places.some((q) => q.at?.till && Math.abs(q.step * 0.24 - aside) < 0.001)) astray++;
      }
      if (Math.max(pose.fistL, pose.fistR) > 0.18) busy++;
      const figure = drawFigure(M, pose, look, { time: LATER + f / FPS, motions });
      for (const [i, left] of [true, false].entries()) {
        const side = left ? -1 : 1;
        const [hip, knee, wide] = left ? [pose.hipL, pose.kneeL, pose.legOutL] : [pose.hipR, pose.kneeR, pose.legOutR];
        const down = K.THIGH * Math.cos(hip) + K.SHIN * Math.cos(hip - knee);
        const x = aside + side * (K.HIP_X + down * Math.sin(wide));
        const stands = K.LEG - pose.crouch - down * Math.cos(wide) < 0.002;
        if (stands && foot[i] !== null) slid = Math.max(slid, Math.abs(x - foot[i]));
        foot[i] = stands ? x : null;
        if (!st.top) continue;
        elbow = Math.max(elbow, at.setFromMatrixPosition(figure.arm(left).fore).y);
        at.copy(figure.hand(left, 0.06));
        const wx = s.x + (at.x + aside) * cos + (at.z - st.ahead) * sin,
          wz = s.z - (at.x + aside) * sin + (at.z - st.ahead) * cos,
          wy = at.y + (s.y ?? 0);
        for (const q of things) if (Math.abs(wx - q.x) < q.hx && Math.abs(wz - q.z) < q.hz && wy > q.y0 && wy < q.y1) hit.add(`hand in ${q.t}`);
        for (const out of [0.12, -0.16]) {
          const bx = s.x + aside * cos - (st.ahead + out) * sin,
            bz = s.z - aside * sin - (st.ahead + out) * cos;
          for (const q of things) if (Math.abs(bx - q.x) < q.hx && Math.abs(bz - q.z) < q.hz) hit.add(`body in ${q.t}`);
        }
        if (!left && pose.held === M.HELD_SPOON) {
          tip.copy(figure.hand(left, 0.3));
          const off = st.places.filter((q) => q.at).map((q) => Math.hypot(tip.x + aside - q.step * 0.24 - q.at.x, tip.y - q.at.y, tip.z + q.at.ahead));
          spoon++;
          if (Math.min(...off) < 0.08) stirs++;
        }
        if (at.z < -0.26) low = Math.min(low, at.y - st.top);
      }
    }
    ok(slid < 0.004, `${who}: standing feet stay where they are (${(slid * 100).toFixed(1)} cm)`);
    if (!/ice/.test(s.role)) ok(busy > 20 * FPS, `${who} has something to do (${(busy / FPS).toFixed(0)} s of 150)`);
    if (s.role === "cashier") ok(typed > 5 * FPS && !astray, `${who} types at the till only (${typed} moments, ${astray} elsewhere)`);
    if (!st.top) continue;
    ok(!hit.size, `${who}: ${[...hit].join(", ")}`);
    if (spoon) ok(stirs > spoon * 0.75, `${who} stirs in the pot (${Math.round((stirs / spoon) * 100)} % of the time)`);
    ok(low > -0.01, `${who}: hands stay over the counter (${(low * 100).toFixed(1)} cm)`);
    ok(low < (seen.has(M.HELD_CLOTH) ? 0.07 : 0.19), `${who}: hands reach it (${(low * 100).toFixed(1)} cm)`);
    ok(elbow < 1.36, `${who}: elbows stay below the shoulders (${elbow.toFixed(2)} m)`);
    if (st.work === "bar") for (const code of seen) used.add(code);
  }
}
for (const [name, code] of Object.entries({ cloth: M.HELD_CLOTH, glass: M.HELD_POLISH, bottle: M.HELD_POUR }))
  ok(used.has(code), `somebody behind a bar works with a ${name}`);
ok(kinds.size > 15, `${kinds.size} kinds of places to work`);

console.log(bad ? `staff: ${bad} FAILED` : "staff: ok");
process.exit(bad ? 1 : 0);
