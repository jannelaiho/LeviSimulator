import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
      export { audio } from "./src/audio/index.ts";
      export { Engine } from "./src/audio/engine.ts";
      export { playRecipe } from "./src/audio/sfx.ts";
      export { FireworksShow } from "./src/season/fireworks.ts";
      import "./src/season/fireworksAudio.ts";
      export { midnightShow, FINALE_S, SHOW_S } from "./src/season/newYear.ts";
      export { PerspectiveCamera } from "three";
      export { Fizz } from "./src/season/sparklerCrowd.ts";
    `,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  nodePaths: [`${root}/node_modules`],
  loader: { ".css": "empty", ".woff2": "empty", ".png": "empty", ".webp": "empty" },
  define: { "import.meta.env.DEV": "false", "import.meta.env.VITE_FLAGS": '""' },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const check = (ok, msg) => {
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", msg);
};

const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
const node = () => ({ gain: param(), frequency: param(), detune: param(), connect() {} });
const pool = () =>
  Object.assign(Object.create(m.Engine.prototype), {
    ctx: { currentTime: 0 },
    voices: [],
    sharing: [],
    maxVoices: 24,
    gain: node,
    filter: node,
    noise: node,
    osc: node,
    env() {},
  });

const MIDNIGHT = 1440;
const DT = 1 / 60;
const STEP_EVERY = 0.45;
const finaleFrom = (metres, big, sparklers = 0) => {
  const e = pool();
  const asked = {};
  const refused = {};
  m.audio.play = (name, _pos, o = {}) => {
    asked[name] = (asked[name] ?? 0) + 1;
    const played = m.playRecipe(e, name, e.ctx.currentTime, null, o);
    if (!played) refused[name] = (refused[name] ?? 0) + 1;
    return played;
  };
  const show = m.midnightShow(1, { main: [[0, 0]], far: [], village: [] }, big);
  const due = show.map((l) => ({ ...l, at: (l.t - MIDNIGHT) / 0.5 })).filter((l) => l.at >= m.FINALE_S);
  const cam = new m.PerspectiveCamera();
  cam.position.set(0, 2, metres);
  const fw = new m.FireworksShow(() => 0, true);
  const fizz = new m.Fizz((x, y, z) => m.audio.play("fizz", { x, y, z }));
  let next = 0;
  let step = 0;
  for (let t = m.FINALE_S; t < m.SHOW_S + 8; t += DT) {
    e.ctx.currentTime = t;
    while (next < due.length && due[next].at <= t) fw.launch(due[next++], 0, cam.position);
    fw.update(DT, cam, 720);
    fizz.clear();
    for (let i = 0; i < sparklers; i++) fizz.burning(i, 2, metres, i === 0);
    fizz.tick(DT);
    if (t >= step) {
      step = t + STEP_EVERY;
      m.audio.play("step");
    }
  }
  return { asked, refused, shells: due.length };
};
const n = (o, ...names) => names.reduce((sum, name) => sum + (o[name] ?? 0), 0);

for (const big of [false, true]) {
  const { asked, refused, shells } = finaleFrom(420, big);
  const bangs = n(asked, "fwBoomFar");
  const lost = n(refused, "fwBoomFar");
  const night = big ? "the real New Year's" : "an ordinary";
  check(
    bangs > shells * 0.9 && n(asked, "fwBoom", "fwCrackle", "fwLaunch") === 0,
    `from the square ${night} finale asks only for far bangs and no launch thumps (${bangs} bangs of ${shells} shells)`,
  );
  check(lost < bangs * 0.1, `${lost} of ${bangs} bangs of ${night} finale are refused a voice`);
  check(asked.step > 80 && n(refused, "step") === 0, `no footstep of ${asked.step} is refused during ${night} finale`);
}

{
  const alone = finaleFrom(420, true);
  const { asked, refused } = finaleFrom(420, true, 30);
  const lost = n(refused, "fwBoomFar");
  const more = lost - n(alone.refused, "fwBoomFar");
  check(more === 0, `thirty sparklers on the square cost the real New Year's finale ${more} more bangs (${lost} lost)`);
  check(asked.fizz > 15 && n(refused, "fizz") === 0, `and fizz through it (${asked.fizz} pieces)`);
  check(n(refused, "step") === 0, "with no footstep refused");
}

const close = finaleFrom(60, true);
check(
  n(close.asked, "fwLaunch") === n(close.asked, "fwBoom") && n(close.asked, "fwBoomFar") === 0,
  "beside the mortars every shell has its launch thump and its full bang",
);

const e = pool();
const shares = [];
m.audio.play = (name, _pos, o = {}) => {
  if (name.startsWith("fwBoom")) shares.push([name, o.share ?? 0]);
  return m.playRecipe(e, name, 0, null, o);
};
const cam = new m.PerspectiveCamera();
cam.position.set(0, 2, 6);
const own = new m.FireworksShow(() => 0, true);
for (let k = 0; k < 4; k++) own.launch({ t: 0, x: 0, z: 0, kind: "small", size: 0, seed: 50 + k, rocket: true, lean: 0 }, 0, cam.position);
for (let t = 0; t < 4; t += DT) own.update(DT, cam, 720);
check(
  shares.length === 4 && shares.every(([name, share]) => name === "fwBoom" && share === 0),
  "a rocket lit beside the player may use every voice for its bang",
);

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
