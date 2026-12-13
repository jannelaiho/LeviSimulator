// Node unit checks for the cutscene player's data and maths (src/cutscene): every scene passes the script checks,
// ids are unique and belong to a giver with an arc, the timeline picks the right shot, the scene frame puts "right"
// and "front" where a script expects, and the Locals list offers a replay only for scenes the character has seen.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-cutscene-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/cutscene/script.ts";`,
      `export { SCENES, SCENE_BY_ID } from "./src/cutscene/scenes.ts";`,
      `export { ARC_BY_GIVER } from "./src/legend/arcs.ts";`,
      `export { legendOf } from "./src/legend/state.ts";`,
      `export { localsHtml } from "./src/legend/locals.ts";`,
      `export * from "./src/cutscene/listen.ts";`,
      `export { PROMOTION } from "./src/cutscene/scenes.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const C = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;

// the scenes
ok(C.SCENES.length === 16, "sixteen scenes ship");
ok(new Set(C.SCENES.map((s) => s.id)).size === C.SCENES.length, "scene ids are unique");
for (const sc of C.SCENES) {
  const p = C.problems(sc);
  ok(p.length === 0, `${sc.id} passes the script checks${p.length ? `: ${p.join("; ")}` : ""}`);
  ok(C.ARC_BY_GIVER.has(sc.giver), `${sc.id} belongs to a giver with an arc`);
  ok(sc.id === `${sc.giver}_${sc.kind}`, `${sc.id} is named after its giver and kind`);
  const len = C.duration(sc);
  ok(sc.kind === "meet" ? len >= 5 && len <= 9 : len >= 12 && len <= 30, `${sc.id} lasts ${len.toFixed(1)} s`);
  ok(
    sc.shots.every((sh) => !sh.say || sh.say.text.length <= 90),
    `${sc.id} keeps every line short enough to read`,
  );
  ok(new Set((sc.cast ?? []).map((c) => c.key)).size === (sc.cast ?? []).length, `${sc.id} cast keys are unique`);
}
for (const g of ["bartender", "instructor", "teemu", "reception", "tourist", "sculptor", "herder", "guide"])
  for (const k of ["meet", "finale"]) ok(C.SCENE_BY_ID.has(`${g}_${k}`), `${g} has a ${k} scene`);

// the promotion
ok(C.PROMOTION.kind === "promotion" && C.SCENE_BY_ID.get("legend_promotion") === C.PROMOTION, "the promotion is a scene of its own");
ok(!C.SCENES.includes(C.PROMOTION), "the promotion is not one of a giver's scenes");
ok(C.problems(C.PROMOTION).length === 0, "the promotion passes the script checks");
ok(
  C.PROMOTION.shots.every((sh) => !sh.say || (sh.say.text.length <= 90 && sh.say.who !== "giver")),
  "the promotion's lines are short and name their speakers",
);

// the timeline
const sc = { id: "t", giver: "bartender", kind: "meet", shots: [{ s: 2 }, { s: 3 }] };
const at = { i: -1, u: -1 };
C.shotAt(sc, 0, at);
ok(at.i === 0 && at.u === 0, "time 0 is the start of the first shot");
C.shotAt(sc, 1, at);
ok(at.i === 0 && near(at.u, 0.5), "halfway through the first shot");
C.shotAt(sc, 2, at);
ok(at.i === 1 && at.u === 0, "the second shot starts when the first ends");
C.shotAt(sc, 99, at);
ok(at.i === 1 && at.u === 1, "past the end it holds the last shot");
ok(C.duration(sc) === 5, "duration adds the shots");
ok(C.ease(0) === 0 && C.ease(1) === 1 && near(C.ease(0.5), 0.5) && C.ease(-1) === 0 && C.ease(2) === 1, "the ease is clamped and symmetric");

// the frame: giver at the origin, player 2 m to the north (-z)
const f = C.frameOf(0, 0, 0, -2, 0);
ok(near(f.fx, 0) && near(f.fz, -1), "front points from the giver to the player");
const out = { x: 0, z: 0 };
C.place(f, "giver", 0, 3, out);
ok(near(out.x, 0) && near(out.z, -3), "front 3 is 3 m towards the player");
C.place(f, "giver", 1, 0, out);
ok(near(out.x, 1) && near(out.z, 0), "facing north, right is east (+x)");
C.place(f, "player", 0, 1, out);
ok(near(out.x, 0) && near(out.z, -3), "an offset from the player goes on past them");
const g = C.frameOf(5, 5, 5, 5, Math.PI / 2);
ok(near(g.fx, -1) && near(g.fz, 0), "standing on the giver falls back to the way the giver faces");

// the checks catch broken data
const broken = { id: "b", giver: "bartender", kind: "meet", shots: [{ s: 0, from: { at: "giver", eye: [0, 0.1, 0], look: [0, 0.2, 0] } }] };
ok(C.problems(broken).length >= 3, `broken shots are reported: ${C.problems(broken).join("; ")}`);

// seen list and replay buttons
const fresh = () => ({ player: {}, stats: {}, quests: { v: 1, active: [], done: {}, total: 0, focus: 0 } });
let s = fresh();
ok(!/data-replay/.test(C.localsHtml(s)), "no replay button before any scene is seen");
s.legend = { v: 1, steps: {}, seen: ["bartender_meet"] };
ok(/data-replay="bartender_meet"/.test(C.localsHtml(s)), "a seen first meeting can be replayed");
s.legend.seen.push("bartender_finale");
const html = C.localsHtml(s);
ok(/data-replay="bartender_finale"/.test(html) && !/data-replay="bartender_meet"/.test(html), "once the finale is seen, the row replays the finale");
ok(!/data-replay="instructor/.test(html), "Pirjo's row has no replay until her scenes are seen");
s = fresh();
s.legend = { v: 1, steps: {}, seen: "nope" };
C.legendOf(s);
ok(s.legend.seen === undefined, "a broken seen list is dropped");
s.legend = { v: 1, steps: {}, seen: ["a", 3] };
C.legendOf(s);
ok(s.legend.seen === undefined, "a seen list with a non-string is dropped");

// a scene viewer is seen listening: the minigame emote plus F.dance, on foot only, and nothing else matches
ok(C.isListening(C.LISTEN_BITS, "walk"), "the listening bits read back as listening");
ok(!C.isListening(C.LISTEN_BITS, "inside") && !C.isListening(C.LISTEN_BITS, "ski"), "only a walker can be listening");
ok(!C.isListening(15 << 20, "walk"), "a minigame player is not listening");
ok(!C.isListening(256, "walk") && !C.isListening((3 << 20) | 256, "walk"), "dance alone or with another emote is not listening");
{
  const p = { shL: 0, shR: 0, elbowL: 0, elbowR: 0, armOutL: 0, armOutR: 0, headYaw: 0, headPitch: 0, torsoRoll: 0, expr: 3 };
  ok(C.listenPose(p, 1) > 0 && p.elbowL > 1 && p.expr === 0, "the listening pose folds the arms");
}

if (bad) {
  console.log(`${bad} cutscene check(s) failed`);
  process.exit(1);
}
console.log("cutscene unit checks passed");
