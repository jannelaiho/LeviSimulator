import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/season/newYear.ts"; export { CameraRig } from "./src/player/cameraRig.ts"; export { SkyTilt, SHOW_PITCH, watches } from "./src/season/skyTilt.ts"; export { rocketsAllowed } from "./src/season/rockets.ts"; export { validQuest } from "./src/net/protocol.ts"; export { TIME_SCALE } from "./src/sim/timeScale.ts"; export { newYearNear } from "./src/season/calendar.ts"; export { onScreen } from "./src/season/signPlate.ts"; export { PerspectiveCamera, Object3D, Vector3 } from "three";`,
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
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const sign = (toMid, month = 12, year = 2026) => M.signText(M.signStep(toMid), month, year);
const inSeconds = (s) => sign(s * M.TIME_SCALE);

ok(Array.from({ length: 10 }, (_, i) => inSeconds(10 - i)).join(" ") === "10 9 8 7 6 5 4 3 2 1", "the last ten numbers are one real second apart");
ok(inSeconds(10.1) === "NEW YEAR IN\n6 MIN" && sign(30) === "NEW YEAR IN\n30 MIN", "before them the sign counts minutes of the game clock");
ok(
  sign(0) === "HYVÄÄ UUTTA\nVUOTTA 2027!" && sign(-1, 1, 2027) === "HYVÄÄ UUTTA\nVUOTTA 2027!" && sign(31) === "" && sign(-30) === "",
  "the greeting starts at midnight and names the coming year, in December and in January",
);

const square = [100, 200];
const sites = M.showSites(square, (along) => [square[0] + 600 * (1 - along), square[1]]);
ok(
  sites.main.every(([x, z]) => Math.hypot(x - square[0], z - square[1]) > 250),
  "every shell goes up far enough from the square to be seen without looking straight up",
);
ok(sites.main[0][1] * sites.main[1][1] !== 0 && Math.abs(sites.main[0][1] - sites.main[1][1]) > 100, "the two launch sites stand side by side");

const [signX, signZ] = M.signSpot(square, sites);
ok(signX > square[0] + 50 && Math.abs(signZ - square[1]) < 1, "the sign hangs between the square and the launch sites");

{
  const at = (s) => 5 * 1440 + s * M.TIME_SCALE;
  ok(M.shellsUp(at(-29), null) && M.shellsUp(at(M.SHOW_S + 5), null), "the shells of a game midnight are up from the countdown to the last burst");
  ok(!M.shellsUp(at(-40), null) && !M.shellsUp(at(M.SHOW_S + 20), null), "and not before or after");
  ok(!M.shellsUp(at(0), 5) && M.shellsUp(at(-3000), 0.4) && M.shellsUp(at(-3000), -15), "near the real New Year only the real clock counts");

  const down = (s, real = null) => M.roomMusicAt(at(s), real) < 0.5;
  ok(down(-9) && down(60) && down(M.SHOW_S + 5), "a room's music is turned down from the countdown to the last shell of a game midnight");
  ok(!down(-15) && !down(M.SHOW_S + 20) && M.roomMusicAt(at(-15), null) === 1, "and plays at its own level before and after");
  ok(!down(-3000, 0.5) && down(-3000, 0.1) && down(-3000, -4) && !down(-3000, -6), "on the real night it is down from the real countdown for five minutes");
  ok(down(30, 8) && down(30, -12), "and for a game midnight that falls outside those");

  const YAW_TO_SHOW = -Math.PI / 2;
  const stand = (rig, o = {}) => {
    const tilt = new M.SkyTilt([0, 0], [400, 0]);
    const run = (seconds, more = {}) => {
      const q = { x: 0, on: true, watching: true, cut: false, ...o, ...more };
      for (let t = 0; t < seconds; t += 1 / 60) tilt.update(rig, q.x, 0, q.on, q.watching, q.cut, 1 / 60);
    };
    return { run, tilt };
  };
  const view = (rig) => rig.pitch - rig.lookUp;
  const fresh = (yaw = YAW_TO_SHOW, pitch = 0.3) => ({
    yaw,
    pitch,
    lookUp: 0,
    free: true,
    snaps: 0,
    snap() {
      this.snaps++;
    },
  });
  const near = (a, b) => Math.abs(a - b) < 0.01;

  let rig = fresh();
  let s = stand(rig);
  s.run(1);
  ok(rig.lookUp === 0, "a short stop does not move the view");
  s.run(8);
  ok(near(view(rig), M.SHOW_PITCH) && rig.pitch === 0.3, "a player who stands on the square looks up at the show, and their own pitch is kept");
  s.run(4, { watching: false });
  ok(rig.lookUp === 0, "the view goes back when they walk on");
  s.run(10);
  s.run(4, { on: false });
  ok(rig.lookUp === 0, "and when the show ends");

  let fastest = 0;
  rig = fresh();
  s = stand(rig);
  for (let i = 0; i < 600; i++) {
    const was = rig.lookUp;
    s.run(1 / 60);
    fastest = Math.max(fastest, (rig.lookUp - was) * 60);
  }
  ok(fastest < 0.3, "the view rises gently");
  rig.pitch += 0.2;
  const seen = view(rig);
  s.run(1 / 60);
  ok(near(view(rig), seen) && rig.lookUp === 0, "a drag takes the view over without a jump");
  s.run(1, { watching: false });
  s.run(20);
  ok(near(view(rig), seen) && rig.lookUp === 0, "and it is left alone for the rest of the show");

  for (const [name, r, o] of [
    ["somebody who faces away", fresh(Math.PI / 2), {}],
    ["somebody far from the square", fresh(), { x: -100 }],
    ["a view from above", fresh(YAW_TO_SHOW, 0.9), {}],
    ["a view that is up already", fresh(YAW_TO_SHOW, -0.2), {}],
    ["a night without shells", fresh(), { on: false }],
  ]) {
    stand(r, o).run(10);
    ok(r.lookUp === 0, `${name} is not turned`);
  }
  rig = fresh();
  s = stand(rig, { cut: true });
  s.run(1.4);
  ok(rig.lookUp === 0, "with calm motion the view waits too");
  s.run(0.2);
  ok(near(view(rig), M.SHOW_PITCH), "and then changes at once instead of moving");
  ok(rig.snaps === 1, "the camera is told to cut");
  rig = fresh();
  s = stand(rig);
  s.run(10);
  rig.yaw += Math.PI;
  s.run(3);
  ok(rig.lookUp < 0.01 && rig.pitch === 0.3, "somebody who turns round gets the usual view back");
  rig.yaw -= Math.PI;
  s.run(8);
  ok(near(view(rig), M.SHOW_PITCH), "and the show again when they turn back");
  s.run(3, { x: -100 });
  ok(rig.lookUp < 0.01, "somebody carried off the square gets the usual view back");
  const walker = { speed: 0, mode: "walk" };
  ok(M.watches({ free: true }, walker) && !M.watches({ free: false }, walker), "a passenger, a fighter or anybody whose camera is taken does not watch");
  ok(!M.watches({ free: true }, { speed: 2, mode: "walk" }) && !M.watches({ free: true }, { speed: 0, mode: "lift" }), "nor does a walker or a lift rider");

  const camera = new M.PerspectiveCamera(65, 16 / 9, 0.3, 100);
  const real = new M.CameraRig(camera);
  real.yaw = YAW_TO_SHOW;
  real.free = true;
  const player = { x: 0, y: 0, z: 0, yaw: YAW_TO_SHOW, speed: 0, mode: "walk", grounded: true, airTime: 0 };
  const still = { dx: 0, dy: 0, wheel: 0 };
  const dir = new M.Vector3();
  const up = () => Math.asin(camera.getWorldDirection(dir).y);
  const calm = new M.SkyTilt([0, 0], [400, 0]);
  const frame = () => {
    calm.update(real, 0, 0, true, true, true, 1 / 60);
    real.update(0, 0, 0, player, still, 1 / 60, 0, 0, () => 0);
  };
  for (let i = 0; i < 60; i++) frame();
  const usual = up();
  for (let i = 0; i < 31; i++) frame();
  const cut = up();
  for (let i = 0; i < 120; i++) frame();
  ok(real.lookUp > 0.3 && cut - usual > 0.3 && Math.abs(up() - cut) < 0.01, "with calm motion the camera itself is at the new view in one frame");
  s.tilt.drop(rig);
  ok(rig.lookUp === 0, "indoors nothing is left of it");
}

const day = 5;
const seconds = M.midnightShow(day, sites)
  .filter((l) => !l.rocket)
  .map((l) => (l.t - day * 1440) / M.TIME_SCALE);
const village = M.midnightShow(day, sites)
  .filter((l) => l.rocket)
  .map((l) => (l.t - day * 1440) / M.TIME_SCALE);
ok(
  Math.min(...village) >= -150 && Math.min(...village) < -100 && Math.max(...village) > 100,
  "the village lights its own rockets from two and a half real minutes before",
);
const finale = seconds.filter((t) => t >= M.FINALE_S);
ok(seconds[0] === 0 && seconds.at(-1) > M.SHOW_S - 1 && seconds.at(-1) <= M.SHOW_S, `the show lasts ${M.SHOW_S} real seconds`);
ok(finale.length / (M.SHOW_S - M.FINALE_S) > 3, "the finale fires more than three shells a real second");
ok(
  M.crowdSize(-M.SHOW_S * M.TIME_SCALE) === 30 && M.crowdSize(-90) === 0 && M.crowdSize(60) === 0 && M.crowdSize(0) === 30,
  "the crowd stays until the finale is over",
);

const old = M.validQuest("prog", "rocket", [-133700, -165450, 1, 7233721]);
const now = M.validQuest("prog", "rocket", [-133700, -165450, 1, 7233721, -157]);
ok(old.data.length === 4 && now.data[4] === -157, "a rocket is relayed with and without its direction");

const allowed = (month, date, hour, gameHour, id = "nye") => M.rocketsAllowed({ id, month, day: date, hour }, gameHour);
ok(allowed(12, 28, 12, 18) && allowed(12, 28, 12, 1.9) && !allowed(12, 28, 12, 17.9) && !allowed(12, 28, 12, 2), "rockets are for the nights of the season");
ok(allowed(12, 31, 23, 10) && allowed(1, 1, 0, 10), "nobody is fined for a rocket at the real New Year, whatever the game clock says");
ok(!allowed(12, 31, 17, 10) && !allowed(1, 1, 2, 10) && !allowed(12, 30, 23, 10), "that is one night");
ok(!allowed(12, 20, 12, 20, "xmas"), "and only in the New Year season");

const finnish = (iso) => Date.parse(`${iso}+02:00`);
const helsinki = (iso) => M.newYearNear(finnish(iso)) !== null;
ok(
  !helsinki("2026-12-31T22:55:00") && !helsinki("2026-12-31T23:49:59") && helsinki("2026-12-31T23:50:00") && helsinki("2027-01-01T00:19:59"),
  "the real New Year starts at ten to midnight in Finland",
);
ok(!helsinki("2027-01-01T00:20:00") && !helsinki("2026-12-30T23:55:00") && !helsinki("2027-01-02T00:05:00"), "and is over at twenty past");
ok(
  ["2026-12-31T23:50:00", "2026-12-31T23:59:59.9", "2027-01-01T00:00:00", "2027-01-01T00:19:59"].every(
    (t) => M.newYearNear(finnish(t)) === finnish("2027-01-01T00:00:00"),
  ),
  "all through it the same midnight is counted to",
);
const realSign = (min) => M.signText(M.signStep(min * 60 * M.TIME_SCALE, min), 12, 2026);
ok(
  realSign(9.5) === "NEW YEAR IN\n10 MIN" &&
    realSign(0.5) === "NEW YEAR IN\n1 MIN" &&
    realSign(5 / 60) === "5" &&
    realSign(-19) === "HYVÄÄ UUTTA\nVUOTTA 2027!",
  "at the real New Year the sign counts real minutes, then the last ten seconds",
);
ok(
  M.realCrowdSize(10) === 0 && M.realCrowdSize(5) === 30 && M.realCrowdSize(-15) === 30 && M.realCrowdSize(-20) === 0,
  "the crowd is there for the real midnight",
);
const trees = [
  [130, 205, 0],
  [100, 180, 0],
  [130, 230, 0],
  [120, 195, 0],
  [80, 200, 0],
];
ok(
  JSON.stringify(M.signViewLast(trees, square, [160, 200])) === JSON.stringify([trees[1], trees[2], trees[4], trees[0], trees[3]]),
  "trees that hide the sign from the square are the last to be put up",
);

const camera = new M.PerspectiveCamera(90, 2, 0.1, 1000);
camera.updateMatrixWorld();
const hung = new M.Object3D();
hung.position.set(0, 0, -10);
hung.scale.set(20, 10, 1);
const box = {};
M.onScreen(hung, camera, 800, 400, box);
ok([box.left, box.right, box.top, box.bottom].map(Math.round).join() === "200,600,100,300", `the sign's place on the screen is known (${JSON.stringify(box)})`);
hung.position.z = 10;
M.onScreen(hung, camera, 800, 400, box);
ok(box.right === 0 && box.bottom === 0, "a sign behind the player takes no place");
hung.position.z = -10;
hung.visible = false;
M.onScreen(hung, camera, 800, 400, box);
ok(box.right === 0 && box.bottom === 0, "a hidden sign takes no place");

if (bad) {
  console.error(`SOME FAILED (${bad})`);
  process.exit(1);
}
