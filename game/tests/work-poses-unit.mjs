import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { DRAWN_FIGURE, drawFigure } from "./helpers/drawnFigure.mjs";

const out = await build({
  stdin: {
    contents: `export { emoteToBits, emoteFromBits, emoteDef, remoteEmote, toolInHand, GAME_EMOTE } from "./src/player/emotes.ts"; export * from "./src/fallentree/pose.ts"; export { STROKE } from "./src/fallentree/rules.ts"; export * from "./src/frozencar/pose.ts"; export * from "./src/player/loadPose.ts"; export * from "./src/minigames/poses.ts"; export * from "./src/fishnet/pose.ts"; export { KNOCK_EMOTE, KNOCK_STANDS, knockPose, SWING_S } from "./src/snowcannon/pose.ts"; export { SHOVEL_EMOTE, shovelPose } from "./src/player/shovelPose.ts"; export { rollPose } from "./src/snowman/pose.ts"; export { castOf, ROLES } from "./src/npc/body/cast.ts"; ${DRAWN_FIGURE} export { takenByFriend } from "./src/player/workSpot.ts"; export { riderPose } from "./src/sledhill/pose.ts"; export { mushPose, benchPose } from "../places/levi/content/tours/pose.ts"; export { SLED } from "../places/levi/content/tours/dims.ts"; export { CHOP_EMOTE, CHOP_S, CHOP_STAND, chopPose, HIT_AT } from "./src/hut/pose.ts"; export { AXE_HEAD, BRACE } from "./src/npc/loads.ts"; export { HIP_H } from "./src/npc/skeleton.ts"; export { LISTEN_BITS } from "./src/cutscene/listen.ts"; export { LOAD, LOADS, TOOL } from "./src/npc/loads.ts"; export { JOB_BOARDS } from "./src/jobs/rules.ts"; export { newPose } from "./src/npc/rig.ts"; export { idlePose } from "./src/npc/anim.ts"; export { FLAGS_MAX, withoutExtEmote } from "./src/net/protocol.ts";`,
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

const shared = {
  "the near end of a saw": M.SAW_EMOTE,
  "the far end of a saw": M.SAW_FAR_EMOTE,
  "pushing a car": M.PUSH_EMOTE,
  "drilling a hole": M.DRILL_EMOTE,
  "aiming at mölkky pins": M.MOLKKY_EMOTE,
  "pulling a net": M.NET_EMOTE,
  "shovelling a roof": M.SHOVEL_EMOTE,
};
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
ok(new Set([...Object.values(shared), ...Object.values(M.LOAD_EMOTE)]).size === 10, "every kind of work has its own id");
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

{
  const who = 77;
  const p = M.newPose();
  const seen = (id, now) => M.remoteEmote(who, id ? M.emoteToBits(id) | 5 : 5, p, 3, false, now);
  seen(M.DRILL_EMOTE, 0);
  ok(M.toolInHand(who) === M.TOOL.auger, "a friend drilling holds the drill");
  seen(M.GAME_EMOTE, 3);
  ok(M.toolInHand(who) === M.TOOL.fishingRod && p.hipL > 1, "then sits down with the rod");
  seen(M.MOLKKY_EMOTE, 5);
  const back = p.shR;
  ok(M.toolInHand(who) === M.TOOL.molkkyStick && back < 0, "a friend aiming holds the stick behind them");
  seen(M.MOLKKY_EMOTE, 5.9);
  seen(0, 6);
  seen(0, 6.2);
  ok(M.toolInHand(who) === 0 && p.shR > 0.8, "the stick leaves the hand and the arm swings through");
  M.remoteEmote(who, M.LISTEN_BITS | 5, p, 3, false, 6.8);
  ok(M.toolInHand(who) === 0, "a friend watching a story scene holds no rod, although it shares the id");
  seen(0, 6.9);
  ok(seen(0, 7) === 3, "and then the friend stands as before");
  ok(
    [M.TOOL.auger, M.TOOL.molkkyStick, M.TOOL.fishingRod].every((c) => M.LOADS[c]),
    "every tool can be drawn",
  );
}
{
  const p = M.newPose();
  M.molkkyAimPose(p, 0, 2, 0.1);
  const soft = p.shR;
  M.molkkyAimPose(p, 0, 2, 0.9);
  ok(p.shR < soft, "a harder throw is drawn further back");
  M.drillPose(p, 0, 0, 0, 1, 1);
  const upright = p.torsoPitch;
  M.drillPose(p, 0, M.DRILL_DEEP, 0, 1, 1);
  ok(p.torsoPitch > upright && finite(p), "the back bends as the drill goes down");
}
{
  const p = M.newPose();
  const run = { lean: 0, brake: 0, kick: -1, running: false, speed: 5, dist: 0, time: 0 };
  for (const o of [run, { ...run, brake: 1 }, { ...run, lean: 1 }, { ...run, running: true }]) {
    M.mushPose(p, o, { scale: 1, bulk: 1 });
    ok(finite(p) && p.fistL === 0.9 && p.fistR === 0.9, `both hands close on the handlebar (${JSON.stringify(o).slice(1, 45)})`);
  }
  const ride = { speed: 2, lean: 0, brake: 0, flat: false, back: false, time: 0, seed: 0 };
  for (const kind of [0, 1]) {
    const q = M.riderPose(M.newPose(), { ...ride, kind });
    ok(finite(q) && q.fistL > 0.3 && q.shL < 1, `a slow rider holds on to the ${kind ? "tube" : "toboggan"}`);
  }
  ok(M.riderPose(M.newPose(), { ...ride, kind: 1, speed: 14 }).shL > 2, "a fast one on a tube throws both arms up");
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

{
  const flags = M.emoteToBits(M.KNOCK_EMOTE);
  const p = M.newPose();
  M.remoteEmote(77, flags, p, 3, false, 0);
  M.remoteEmote(77, flags, p, 3, false, M.SWING_S * 0.35);
  ok(M.emoteFromBits(flags) === M.KNOCK_EMOTE && M.toolInHand(77) === M.TOOL.mallet && p.shR > 2.5, "a friend lifts a mallet at the snow cannon");
  M.holdTool(p, M.TOOL.mallet);
  const back = p.heldTilt;
  M.knockPose(p, 0, M.SWING_S);
  M.holdTool(p, M.TOOL.mallet);
  ok(back > 0.4 && p.heldTilt < -1.2, "the mallet goes back over the shoulder and lands head first");
  M.remoteEmote(78, M.emoteToBits(M.NET_EMOTE), p, 3, false, 0);
  ok(M.toolInHand(78) === M.TOOL.fishnet, "a friend has the net in the hands");
}
{
  const up = M.newPose();
  const down = M.newPose();
  const quarter = Math.PI / 2 / M.PULL_RATE;
  M.netPose(up, quarter, M.PULL_RATE, 1, 1);
  M.netPose(down, 3 * quarter, M.PULL_RATE, 1, 1);
  ok(finite(up) && Math.abs(up.elbowL - down.elbowR) < 0.05 && Math.abs(up.elbowL - up.elbowR) > 0.5, "the hands take turns on the net");
}
{
  const MOMENTS = 40;
  const colour = { r: 0.5, g: 0.5, b: 0.5 };
  const dressed = { jacket: colour, pants: colour, hat: colour, skin: colour, hair: colour, glove: colour };
  const builds = {
    "the smallest player": { scale: 0.88, bulk: 0.95 },
    "an average player": { scale: 1, bulk: 1 },
    "the largest player": { scale: 1.1, bulk: 1.18 },
    "a stout safari tourist": { scale: 1.1, bulk: 1.24, cast: M.ROLES.safariTourist },
    "a stooping pensioner": { scale: 0.8, bulk: 1, stoop: 0.22, cast: M.ROLES.pensioner },
  };
  let ahead = Infinity;
  for (const [who, build] of Object.entries(builds)) {
    const look = { ...dressed, ...build, ...(build.cast && { cast: { ...M.castOf({ ...dressed, seed: 0.4 }), ...build.cast } }) };
    let worst = 0;
    for (let i = 0; i < MOMENTS; i++) {
      const at = i / MOMENTS;
      const p = M.newPose();
      M.idlePose(p, 0, 0, 0);
      M.shovelPose(p, at, look.scale, look.bulk);
      const figure = drawFigure(M, p, look);
      const right = figure.hand(false, 0.02);
      const e = figure.arm(false).fore.elements;
      const shaft = new M.Vector3(...[0, 1, 2].map((k) => -Math.cos(p.poleR) * e[4 + k] - Math.sin(p.poleR) * e[8 + k])).normalize();
      const to = figure.hand(true, 0.02).sub(right);
      worst = Math.max(worst, to.addScaledVector(shaft, -to.dot(shaft)).length());
      if (at < 0.2 && look.scale === 1) ahead = Math.min(ahead, -(right.z + 1.15 * shaft.z));
    }
    ok(worst < 0.05, `both hands of ${who} stay on the shovel (${worst.toFixed(3)} m)`);
  }
  const big = builds["the largest player"];
  const own = M.newPose();
  const seen = M.newPose();
  M.shovelPose(own, 0, big.scale, big.bulk);
  M.remoteEmote(79, M.emoteToBits(M.SHOVEL_EMOTE), seen, 3, false, 0, big);
  ok(seen.shL === own.shL && seen.shR === own.shR && seen.steady === 1, "a friend shovels with the arms of their own build");
  ok(ahead > 0.4, `the blade goes in ahead of the feet (${ahead.toFixed(2)} m)`);
  for (const [who, scale, bulk] of [
    ["small", 0.9, 0.95],
    ["average", 1, 1.05],
    ["large", 1.1, 1.18],
  ]) {
    const look = { ...dressed, scale, bulk };
    const handsAt = (p) => [true, false].map((left) => drawFigure(M, p, look).hand(left, 0.025));
    let loose = 0;
    let low = Infinity;
    let head;
    for (let i = 0; i <= MOMENTS; i++) {
      const p = M.newPose();
      M.chopPose(p, (i / MOMENTS) * M.HIT_AT * M.CHOP_S, scale, bulk);
      const [left, right] = handsAt(p);
      const along = right.clone().sub(left);
      loose = Math.max(loose, Math.abs(along.length() / scale - 0.22), Math.abs(along.x));
      head = right.clone().addScaledVector(along.normalize(), M.AXE_HEAD * scale);
      low = Math.min(low, head.y);
    }
    ok(loose < 0.03, `both hands of a ${who} player stay on the axe through the swing (${loose.toFixed(3)} m)`);
    ok(
      Math.abs(head.x) < 0.04 && Math.abs(head.z + M.CHOP_STAND) < 0.05 && Math.abs(head.y - 0.76) < 0.05 && head.y < low + 0.01,
      `the axe of a ${who} player lands on the log (${head.toArray().map((v) => v.toFixed(2))})`,
    );

    let missed = 0;
    for (const deep of [0, 0.5, 1])
      for (let i = 0; i < MOMENTS; i++) {
        const p = M.newPose();
        const turn = (i / MOMENTS) * 2 * Math.PI;
        const down = deep * M.DRILL_DEEP;
        M.drillPose(p, 1, down, turn, scale, bulk);
        const [pad, crank] = handsAt(p);
        const grip = new M.Vector3(M.BRACE.r * Math.sin(turn), M.DRILL_PAD - M.BRACE.grip - down, M.BRACE.r * Math.cos(turn) - M.DRILL_STAND);
        missed = Math.max(missed, crank.distanceTo(grip), pad.distanceTo(new M.Vector3(0, M.DRILL_PAD - down, -M.DRILL_STAND)));
      }
    ok(missed < 0.025, `a ${who} player keeps both hands on the ice drill all the way round (${missed.toFixed(3)} m)`);

    const run = { lean: 0, brake: 0, kick: -1, running: false, speed: 5, dist: 0.4, time: 0 };
    let off = 0;
    for (const o of [run, { ...run, speed: 0 }, { ...run, brake: 1 }, { ...run, lean: 1 }, { ...run, kick: 0.5 }, { ...run, running: true }]) {
      const p = M.newPose();
      M.mushPose(p, o, look);
      const ahead = (o.running ? M.SLED.runZ : M.SLED.footZ) - M.SLED.barZ;
      const up = M.SLED.barY - (o.running ? 0 : M.SLED.footY);
      for (const at of handsAt(p)) off = Math.max(off, Math.hypot(at.y - up, at.z + ahead));
    }
    ok(off < 0.03, `a ${who} player holds the husky sled's bar (${off.toFixed(3)} m)`);
    const p = M.newPose();
    M.benchPose(p, 0, 0, 0.7, look);
    ok(Math.abs((M.HIP_H - p.crouch) * scale - 0.7) < 1e-9, `a ${who} guest sits on the sleigh's bench`);
  }
  M.remoteEmote(80, M.emoteToBits(M.CHOP_EMOTE), seen, 3, false, 0, big);
  ok(M.toolInHand(80) === M.TOOL.axe && !!M.LOADS[M.TOOL.axe], "a friend chopping holds the axe");
  const walk = M.newPose();
  walk.hipL = 0.5;
  walk.hipR = -0.4;
  M.rollPose(walk, 0, 0.4, 0.4, 0.95, 1, 1);
  ok(walk.hipL - walk.hipR > 0.8 && finite(walk), "the legs keep walking behind a snowball");
}
const friends = [{ cur: null }, { cur: { x: 5, z: 5 } }];
ok(M.takenByFriend(friends, 5.4, 5) && !M.takenByFriend(friends, 7, 5), "a work spot is taken only where a friend stands");

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
