import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { emoteToBits, emoteFromBits, emoteDef, remoteEmote } from "./src/player/emotes.ts"; export * from "./src/fallentree/pose.ts"; export { STROKE } from "./src/fallentree/rules.ts"; export * from "./src/frozencar/pose.ts"; export * from "./src/player/loadPose.ts"; export { LOAD, LOADS } from "./src/npc/loads.ts"; export { JOB_BOARDS } from "./src/jobs/rules.ts"; export { newPose } from "./src/npc/rig.ts"; export { idlePose } from "./src/npc/anim.ts"; export { FLAGS_MAX, withoutExtEmote } from "./src/net/protocol.ts";`,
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
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const finite = (p) => Object.values(p).every((v) => typeof v !== "number" || Number.isFinite(v));

const shared = { "the near end of a saw": M.SAW_EMOTE, "the far end of a saw": M.SAW_FAR_EMOTE, "pushing a car": M.PUSH_EMOTE };
for (const [what, id] of Object.entries(shared)) {
  const flags = M.emoteToBits(id) | 5;
  ok(
    M.emoteFromBits(flags) === id && flags <= M.FLAGS_MAX && M.withoutExtEmote(flags) === 5 && M.emoteDef(id) === null,
    `${what} round-trips on the second page only`,
  );
  const p = M.newPose();
  M.remoteEmote(id, flags, p, 3, false, 0);
  ok(p.torsoPitch > 0.2 && finite(p), `a friend is seen at ${what}`);
}
for (const [load, id] of Object.entries(M.LOAD_EMOTE)) {
  const flags = M.emoteToBits(id) | 5;
  ok(
    M.loadOfEmote(M.emoteFromBits(flags)) === load && flags <= M.FLAGS_MAX && M.withoutExtEmote(flags) === 5,
    `carrying ${load} round-trips on the second page only`,
  );
}
ok(new Set([...Object.values(shared), ...Object.values(M.LOAD_EMOTE)]).size === 6, "every kind of work has its own id");
ok(M.loadOfEmote(0) === null && M.loadOfEmote(M.PUSH_EMOTE) === null, "other emotes carry nothing");

ok(Math.abs(M.sawSlide(0) + M.sawSlide(M.STROKE)) < 1e-9 && M.sawSlide(0) > 0.2, "the saw stands at its ends exactly when a press counts");
ok(M.cutAt(1) < M.cutAt(0), "the cut sinks into the trunk");

for (const board of M.JOB_BOARDS) {
  const p = M.newPose();
  M.idlePose(p, 0, 0, 0);
  const code = M.loadPose(p, board.load, 1);
  M.holdLoad(p, code);
  ok(!!M.LOADS[code] && p.held === code && finite(p), `the courier holds the ${board.load}`);
  const busy = M.newPose();
  M.idlePose(busy, 0, 0, 0);
  busy.phone = true;
  const right = [busy.shR, busy.elbowR];
  const alone = M.loadPose(busy, board.load, 1);
  ok(busy.shR === right[0] && busy.elbowR === right[1] && !M.LOADS[alone].both, `the ${board.load} leave a hand with a phone alone`);
}
{
  const p = M.newPose();
  p.held = 3;
  M.holdLoad(p, M.LOAD.pizzas);
  ok(p.held === 3, "a drink on its way to the mouth stays in the hand");
}

for (const side of [false, true]) {
  const car = { x: 10, z: 20, yaw: 0.6 };
  const { x, z, yaw } = M.pushSpot(car, 13, 24, side);
  const to = [car.x - x, car.z - z];
  const d = Math.hypot(...to);
  ok(
    d > 1.4 && d < 3 && Math.abs(-Math.sin(yaw) - to[0] / d) < 1e-6 && Math.abs(-Math.cos(yaw) - to[1] / d) < 1e-6,
    `whoever pushes faces the car from ${side ? "its side" : "an end"}`,
  );
}
ok(M.heave(-1) === 0 && M.heave(M.HEAVE_S) === 0 && M.heave(M.HEAVE_S * 0.35) > 0.99, "a shove swells and ends");

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
