import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export { staffAside, staffPose, stationOf } from "./src/interiors/staff.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { newPose, NUMERIC_POSE_KEYS, HELD_CLOTH, HELD_POLISH, HELD_POUR, HELD_SPOON } from "./src/npc/rig.ts";
export * as K from "./src/npc/skeleton.ts";
export * as THREE from "three";`,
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
const ANGLES = M.NUMERIC_POSE_KEYS.filter((k) => !["expr", "held", "heldTilt", "rest", "restArms", "cig", "cigPuff"].includes(k));
const pose = M.newPose();
const body = K.newBodyFrame();
const arm = K.newArmFrame();
const at = new THREE.Vector3();

const kinds = new Set();
const used = new Set();
for (const v of venues) {
  const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area: 0 });
  for (const s of lay.spots) {
    if (s.act !== "staff") continue;
    const st = M.stationOf(lay, s);
    const kind = [v.kind, s.role, st.ahead.toFixed(2), st.top.toFixed(2), st.from, st.to].join();
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    const who = `${s.role} in ${v.id}`;
    if (!/ice|cook/.test(s.role)) ok(st.top > 0.9 && st.top < 1.2, `${who} stands at something`);
    const seen = new Set();
    let last = null,
      foot = [null, null],
      slid = 0,
      through = 0,
      nearest = 9,
      elbow = 0;
    for (let f = 0; f < 150 * FPS; f++) {
      M.staffPose(pose, 40 + f / FPS, kinds.size * 1.37, st);
      const aside = M.staffAside();
      if (last) for (const [i, k] of ANGLES.entries()) ok(Math.abs(pose[k] - last[i]) < 0.35, `${who}: ${k} leaps`);
      last = ANGLES.map((k) => pose[k]);
      seen.add(pose.held);
      for (const [i, left] of [true, false].entries()) {
        const side = left ? -1 : 1;
        const [hip, knee, wide] = left ? [pose.hipL, pose.kneeL, pose.legOutL] : [pose.hipR, pose.kneeR, pose.legOutR];
        const down = K.THIGH * Math.cos(hip) + K.SHIN * Math.cos(hip - knee);
        const x = aside + side * (K.HIP_X + down * Math.sin(wide));
        const stands = K.LEG - pose.crouch - down * Math.cos(wide) < 0.002;
        if (stands && foot[i] !== null) slid = Math.max(slid, Math.abs(x - foot[i]));
        foot[i] = stands ? x : null;
        if (!st.top) continue;
        K.placeRoot(body.root, 0, 0, 0, 0, pose, 1);
        K.placeBody(body, pose, 0);
        K.placeArm(arm, body.torso, pose, left, 1);
        at.setFromMatrixPosition(arm.fore);
        elbow = Math.max(elbow, at.y);
        at.set(0, -K.FARM - 0.06, 0).applyMatrix4(arm.fore);
        if (at.z < -0.3) through = Math.min(through, at.y - st.top);
        if (at.z < -0.26) nearest = Math.min(nearest, at.y - st.top);
      }
    }
    ok(slid < 0.004, `${who}: standing feet stay where they are (${(slid * 100).toFixed(1)} cm)`);
    if (!st.top) continue;
    ok(through > -0.01, `${who}: hands stay over the counter (${(through * 100).toFixed(1)} cm)`);
    ok(nearest < 0.07, `${who}: hands reach it (${(nearest * 100).toFixed(1)} cm)`);
    ok(elbow < 1.36, `${who}: elbows stay below the shoulders (${elbow.toFixed(2)} m)`);
    if (st.work === "bar") for (const code of seen) used.add(code);
  }
}
for (const [name, code] of Object.entries({ cloth: M.HELD_CLOTH, glass: M.HELD_POLISH, bottle: M.HELD_POUR }))
  ok(used.has(code), `somebody behind a bar works with a ${name}`);
ok(kinds.size > 15, `${kinds.size} kinds of places to work`);

console.log(bad ? `staff: ${bad} FAILED` : "staff: ok");
process.exit(bad ? 1 : 0);
