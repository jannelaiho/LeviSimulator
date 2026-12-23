import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: [
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { BLACKOUT_FADE, stepBlackout } from "./src/sim/stats.ts";`,
      `export { startDream, stepDream, tickDream, canDream, dreaming, watched, chaseSpeed, DREAM_LEN, HOME_R, CAUGHT_R } from "./src/sim/dream.ts";`,
      `export { DreamView } from "./src/dream/view.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  define: { "import.meta.env": '{"DEV":false}' },
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const venue = (id, kind, x, z) => ({ id, name: id, kind, x: x - 5, z, door: [x, z] });
const VENUES = [
  venue("Too Near Bar", "bar", 20, 0),
  venue("Hotel Far", "hotel", 100, 0),
  venue("Cafe Far", "cafe", 0, -110),
  venue("Out Of Reach Hotel", "hotel", 400, 0),
];
const world = (venues = VENUES) => ({
  features: { lifts: [], pistes: [], buildings: [], roads: [], venues, spawns: [{ id: "village", name: "village", x: -300, z: 300 }] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => ((o.x = 0), (o.y = 1), (o.z = 0), o),
  pisteAt: () => null,
  isOnRoad: () => true,
  collide: () => false,
});
const fresh = (seed = 3) => {
  const s = M.newState(0, 0, seed);
  s.player.mode = "walk";
  s.player.yaw = 0;
  s.stats.intox = 90;
  s.stats.money = 100;
  return s;
};
const dreamer = (seed, venues) => {
  const s = fresh(seed);
  s.blackout = { t: M.BLACKOUT_FADE, applied: false, dream: M.startDream(s, world(venues)) };
  return s;
};

{
  const s = dreamer(3);
  const d = s.blackout.dream;
  ok(d.home === "Hotel Far" && Math.abs(d.lx - 103) < 1e-9 && d.lz === 0, `the light hangs 3 m out from the hotel door in range (${d.home} ${d.lx},${d.lz})`);
  ok(Math.abs(Math.hypot(d.rx, d.rz) - 32) < 1e-9 && d.rx < 0, "the thing starts 32 m behind, away from the light");
  ok(s.stats.intox === 60, "the dream sobers the player to 60 intox so they can walk");
  ok(M.dreaming(s), "dreaming() is true while it runs");
  const noHotel = dreamer(3, [VENUES[0], VENUES[2]]).blackout.dream;
  ok(noHotel.home === "Cafe Far", "with no hotel in range, another venue's door has the light");
  const none = dreamer(3, []).blackout.dream;
  ok(none.home === "a cabin in the trees" && Math.abs(Math.hypot(none.lx, none.lz) - 90) < 1e-9, "with no venue in range, the light is 90 m ahead");
}

{
  const s = fresh();
  ok(M.canDream(s), "walking outdoors can dream");
  for (const [what, set] of [
    ["skiing", (s) => (s.player.mode = "ski")],
    ["driving", (s) => (s.player.mode = "drive")],
    ["inside", (s) => (s.player.mode = "inside")],
    ["in a venue", (s) => (s.player.venueId = "bar")],
  ]) {
    const t = fresh();
    set(t);
    ok(!M.canDream(t), `${what} cannot dream`);
  }
}

{
  ok(M.chaseSpeed(0) === 3 && M.chaseSpeed(40) === 7 && M.chaseSpeed(400) === 7, "the thing speeds up from 3 to 7 m/s over 40 s, under a road sprint");
  const s = dreamer(3);
  const d = s.blackout.dream;
  d.look = -Math.PI / 2; // camera facing +x, the thing behind
  ok(!M.watched(s, d), "with the thing behind the camera, it is not watched");
  const r0 = d.rx;
  M.stepDream(s, 1);
  ok(Math.abs(d.rx - r0 - M.chaseSpeed(1)) < 1e-6, "unwatched it closes in at its speed");
  d.look = Math.PI / 2; // camera turned to -x, at the thing
  ok(M.watched(s, d), "with the camera turned round, the player watches it");
  const r1 = d.rx;
  M.stepDream(s, 1);
  ok(d.rx === r1, "watched, it holds still");
}

const runOut = (s, pre) => {
  pre(s);
  for (let i = 0; i < 2000 && M.dreaming(s); i++) M.stepDream(s, 0.05);
  const end = s.blackout.dream.end;
  M.stepBlackout(s, world(), 0.05);
  return end;
};
{
  const s = dreamer(5);
  const end = runOut(s, (s) => {
    s.player.x = 101;
  });
  ok(end === "home", "standing at the light ends it home");
  ok(s.blackout.applied && s.player.x === 101 && s.player.z === 0, "home: the player wakes where they stand");
  ok(s.stats.money === 100, "home: nothing is taken from the wallet");
  ok(
    s.events.some((e) => /doorstep of Hotel Far/.test(e.text)),
    "home: the wake line names the door",
  );
}
{
  const s = dreamer(5);
  const end = runOut(s, (s) => {
    s.blackout.dream.look = -Math.PI / 2;
  });
  ok(end === "caught", "standing still with the back turned, the thing catches the player");
  ok(s.blackout.applied && s.events.some((e) => /antlers/.test(e.text)), "caught: the wake line says so");
  ok(s.player.x !== 0 || s.player.z !== 0, "caught: the usual blackout carries the player off");
}
{
  const s = dreamer(5);
  const end = runOut(s, (s) => {
    s.blackout.dream.look = Math.PI / 2; // watching it the whole time
  });
  ok(end === "time", `watching it, the dream runs out after ${M.DREAM_LEN} s`);
  ok(
    s.events.some((e) => /ran from it all night/.test(e.text)),
    "time: the wake line says so",
  );
}

{
  const s = dreamer(7);
  M.stepBlackout(s, world(), 1);
  ok(s.blackout.t === M.BLACKOUT_FADE && !s.blackout.applied, "while the dream runs, the blackout holds and wakes nobody");
  const x0 = s.player.x;
  const input = { forward: 1, right: 0, run: true, jump: false, camYaw: 0 };
  for (let i = 0; i < 30; i++) M.tickDream(s, input, world(), 1 / 30);
  ok(s.player.x !== x0 || s.player.z !== 0, "tickDream walks the player");
  ok(s.blackout.dream.t > 0.9, "tickDream advances the dream");
  ok(s.blackout.dream.look === 0, "tickDream takes the camera's yaw as where the player looks");
  s.player.mode = "crashed";
  M.tickDream(s, input, world(), 1 / 30);
  ok(s.blackout.dream.end === "caught", "a fall out of walking ends the dream instead of freezing it");
  M.stepBlackout(s, world(), 0.05);
  ok(s.blackout.applied && s.player.mode === "walk", "and the wake-up stands the player up again");
  const back = M.deserialize(M.serialize(s));
  ok(back && back.blackout === null, "a save never brings back a dream");
}

// the real entry: a drink blackout rolls the dream once, about half the time while walking, never while skiing
{
  let dreams = 0;
  let skiDreams = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = fresh(seed);
    s.blackout = { t: 0, applied: false };
    M.stepBlackout(s, world(), M.BLACKOUT_FADE);
    if (s.blackout.dream) dreams++;
    else ok(s.blackout.dream === null && s.blackout.applied, `seed ${seed}: no dream, so the plain wake-up runs`);
    const k = fresh(seed);
    k.player.mode = "ski";
    k.blackout = { t: 0, applied: false };
    M.stepBlackout(k, world(), M.BLACKOUT_FADE);
    if (k.blackout.dream) skiDreams++;
  }
  ok(dreams > 70 && dreams < 130, `about half the walking blackouts dream (${dreams} of 200)`);
  ok(skiDreams === 0, "a blackout on skis never dreams");
}

{
  const shown = [];
  document.documentElement = { classList: { toggle: (_name, on) => shown.push(on ? "hidden" : "shown") } };
  const at = () => ({ position: { set() {} }, rotation: {}, scale: { setScalar() {} } });
  const view = Object.assign(Object.create(M.DreamView.prototype), {
    o: { scene: { fog: null }, heightAt: () => 0 },
    thing: at(),
    light: at(),
    away: [],
    on: true,
    hudHidden: true,
    remotes: () => null,
  });
  const s = { player: { x: 0, z: 0 }, blackout: { dream: { lx: 0, lz: 0, rx: 1, rz: 1 } } };
  view.frame(s, true, true);
  view.frame(s, true, true);
  ok(shown.join() === "shown", "a menu opened in the dream can be seen");
  view.frame(s, true, false);
  ok(shown.join() === "shown,hidden", "and closing it hides the buttons again");
}

if (bad) {
  console.error(`${bad} dream check(s) failed`);
  process.exit(1);
}
console.log("dream unit checks passed");
