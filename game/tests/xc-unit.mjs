import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { stepXc, tickXc, xcOf, XT } from "./src/sim/xc.ts";`,
      `export { pathAtTrackEnds } from "./src/world/pathAtTrackEnds.ts";`,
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { newState, stepXc, tickXc, xcOf, XT, pathAtTrackEnds } = M;

let failed = 0;
const check = (condition, name) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) failed++;
};

const track = {
  id: "t",
  name: "",
  type: "nordic",
  difficulty: "unknown",
  area: false,
  points: [
    [0, 100],
    [0, -100],
  ],
};
const flat = {
  features: { buildings: [], pistes: [track], lifts: [], roads: [] },
  heightAt: () => 0,
  normalAt: (_x, _z, o) => {
    o.x = 0;
    o.y = 1;
    o.z = 0;
    return o;
  },
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => null,
};

const DT = 1 / 60;
function skier(yaw = 0) {
  const s = newState(0, 80, 1);
  s.time = 15 * 3600;
  s.stats.hasSkis = true;
  s.stats.xcSkis = "classic";
  Object.assign(s.player, { mode: "ski", x: 0, y: 0, z: 80, yaw, vx: 0, vy: 0, vz: 0, grounded: true, butt: false });
  return s;
}
function input(forward = 0, right = 0, jumpHeld = false) {
  return { forward, right, run: false, jump: false, jumpHeld, camYaw: 0 };
}
function ride(s, seconds, make) {
  for (let i = 0; i < seconds / DT; i++) stepXc(s, make(i * DT), flat, DT);
}

{
  const s = skier();
  ride(s, 12, () => input(1));
  const x = xcOf(s);
  check(s.player.mode === "ski", "holding W on a flat track never crashes");
  check(s.player.speed > 3, `holding W keeps a good cruising speed (${s.player.speed.toFixed(2)} m/s)`);
  check(80 - s.player.z > 28, `holding W covers ground (${(80 - s.player.z).toFixed(1)} m in 12 s)`);
  check(x.tech === XT.stride, "holding W on the flat is a diagonal stride");
  check(x.stam > 50, `twelve seconds of held striding leaves plenty of stamina (${x.stam.toFixed(0)})`);
}

{
  const held = skier();
  ride(held, 12, () => input(1));
  const tapped = skier();
  ride(tapped, 12, (t) => input(t % 0.72 < 0.1 ? 1 : 0));
  check(80 - tapped.player.z > 80 - held.player.z, "well-timed W taps beat simply holding W");
}

{
  const s = skier();
  ride(s, 8, () => input(0, 0, true));
  check(s.player.speed > 2.5, `holding Space double-poles along (${s.player.speed.toFixed(2)} m/s)`);
}

{
  const s = skier();
  ride(s, 4, () => input(1));
  const yaw0 = s.player.yaw;
  ride(s, 0.5, () => input(1, 1));
  check(Math.abs(s.player.yaw - yaw0) > 0.3, `D turns you out of the classic tracks right away (${(s.player.yaw - yaw0).toFixed(2)} rad)`);
}

{
  const s = skier(0.25);
  ride(s, 3, () => input(1, 0.2));
  check(Math.abs(s.player.yaw) < 0.15, `a slightly off-centre stick still follows the track (yaw ${s.player.yaw.toFixed(3)})`);
}

// after the first press, held strokes never flash the rhythm bar green; that is kept for taps on the beat
{
  const s = skier();
  let green = false;
  for (let i = 0; i < 8 / DT; i++) {
    stepXc(s, input(1), flat, DT);
    if (i * DT > 1 && xcOf(s).flash > 0.5) green = true;
  }
  check(!green, "holding W never flashes the rhythm bar green");
}

{
  const s = skier(0.25);
  ride(s, 3, () => input(1));
  check(Math.abs(s.player.yaw) < 0.08, `the track lines up a skier who is not steering (yaw ${s.player.yaw.toFixed(3)})`);
}

// a herringbone climb on a steady uphill is brisk, yet slower than walking pace (2.4 m/s off road) and never slides back
for (const grade of [0.12, 0.18]) {
  const hill = {
    ...flat,
    heightAt: (_x, z) => (80 - z) * grade,
    normalAt: (_x, _z, o) => {
      const l = Math.hypot(1, grade);
      o.x = 0;
      o.y = 1 / l;
      o.z = grade / l;
      return o;
    },
  };
  const tapped = skier();
  for (let i = 0; i < 10 / DT; i++) stepXc(tapped, input((i * DT) % 0.52 < 0.1 ? 1 : 0), hill, DT);
  check(
    tapped.player.speed < 2.4,
    `tapping W on the beat up ${(grade * 100).toFixed(1)}% is still slower than walking (${tapped.player.speed.toFixed(2)} m/s)`,
  );
  const s = skier();
  for (let i = 0; i < 10 / DT; i++) stepXc(s, input(1), hill, DT);
  check(xcOf(s).tech === XT.herring, `holding W up a ${(grade * 100).toFixed(1)}% hill is a herringbone climb`);
  check(
    s.player.speed > 1.8 && s.player.speed < 2.4,
    `herringbone at ${(grade * 100).toFixed(1)}% is brisk but slower than walking (${s.player.speed.toFixed(2)} m/s)`,
  );
  check(80 - s.player.z > 18, `herringbone makes real progress uphill (${(80 - s.player.z).toFixed(1)} m in 10 s)`);
}

// the lit trail climbs for minutes at a time: whoever only holds W gets tired and slow there, but keeps going
const longTrack = {
  ...track,
  points: [
    [0, 100],
    [0, -2500],
  ],
};
for (const style of ["classic", "skate"])
  for (const grade of [0, 0.03, 0.04, 0.044, 0.046, 0.05, 0.055, 0.06, 0.062, 0.064, 0.066, 0.07, 0.08, 0.1, 0.12]) {
    const hill = {
      ...flat,
      features: { ...flat.features, pistes: [longTrack] },
      heightAt: (_x, z) => (80 - z) * grade,
      normalAt: (_x, _z, o) => {
        const l = Math.hypot(1, grade);
        o.x = 0;
        o.y = 1 / l;
        o.z = grade / l;
        return o;
      },
    };
    const pace = (make, strength = 100, after = 300, during = 100) => {
      const s = skier();
      s.stats.xcSkis = style;
      xcOf(s).stam = strength;
      let from = 0;
      for (let i = 0; i < (after + during) / DT; i++) {
        if (i === Math.round(after / DT)) from = s.player.z;
        stepXc(s, input(make(i * DT)), hill, DT);
        tickXc(s, hill, DT);
      }
      return { speed: (from - s.player.z) / during, onTrail: xcOf(s).lane > 0 };
    };
    const held = pace(() => 1);
    check(
      held.onTrail && held.speed > 1,
      `${style}, ${(grade * 100).toFixed(1)}% uphill: after five minutes of holding W you still move (${held.speed.toFixed(2)} m/s)`,
    );
    const spent = [0, 15].map((strength) => pace(() => 1, strength, 5).speed);
    check(
      Math.min(...spent) > 0.98,
      `${style}, ${(grade * 100).toFixed(1)}%: starting out worn out still moves (${spent.map((v) => v.toFixed(2)).join(", ")} m/s)`,
    );
    const firstMinute = pace(() => 1, 0, 0, 60).speed;
    check(firstMinute > 1, `${style}, ${(grade * 100).toFixed(1)}%: with no strength left the first minute is no crawl (${firstMinute.toFixed(2)} m/s)`);
    if (grade === 0.03) {
      const rested = pace(() => 1, 20, 0, 60).speed;
      check(rested > 2, `${style}, ${(grade * 100).toFixed(1)}%: with some strength left strides still carry from standstill (${rested.toFixed(2)} m/s)`);
    }
    const beat = style === "skate" ? 0.82 : 0.72;
    const tapped = pace((t) => (t % beat < 0.1 ? 1 : 0));
    check(tapped.speed > held.speed, `${style}, ${(grade * 100).toFixed(1)}%: kicking in rhythm is faster (${tapped.speed.toFixed(2)} m/s)`);
    // these hills lie between where a tired skier's strides carry and where they do not
    if (style === "classic" ? grade === 0.055 : grade === 0.04) {
      const pushed = pace((t) => (t % 0.8 < 0.55 ? 1 : 0), 10, 0);
      check(pushed.speed > 2, `${style}, ${(grade * 100).toFixed(1)}%: long pushes in rhythm carry a tired skier too (${pushed.speed.toFixed(2)} m/s)`);
    }
  }

if (failed) {
  console.log(`${failed} xc check(s) failed`);
  {
    const path = [
      [0, 0],
      [5, 0],
      [20, 0],
      [40, 0],
    ];
    const span = (p) => `${p[0]} ${p[p.length - 1]}`;
    check(span(pathAtTrackEnds(path, [[1, 0]])) === "8,0 40,0", "a path under a ski track starts past the track's fade-in");
    check(span(pathAtTrackEnds(path, [[40, 1]])) === "0,0 32,0", "a path under a ski track stops short of the track's far end");
    check(pathAtTrackEnds(path, [[20, 30]]) === path, "a path away from the track ends is drawn whole");
    check(pathAtTrackEnds(path.slice(0, 2), [[0, 0]]).length === 0, "a path shorter than the fade-in is not drawn");
  }
  process.exit(1);
}
console.log("xc: all checks passed");
