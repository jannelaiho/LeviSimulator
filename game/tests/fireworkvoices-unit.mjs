import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
      export { audio, GameAudio } from "./src/audio/index.ts";
      export { Engine } from "./src/audio/engine.ts";
      export { playRecipe } from "./src/audio/sfx.ts";
      export { FireworksShow } from "./src/season/fireworks.ts";
      import "./src/season/fireworksAudio.ts";
      export { midnightShow, FINALE_S, SHOW_S } from "./src/season/newYear.ts";
      export { PerspectiveCamera } from "three";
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
const finaleFrom = (metres, big) => {
  const e = pool();
  const asked = {};
  const refused = {};
  m.audio.play = (name, _pos, o = {}) => {
    asked[name] = (asked[name] ?? 0) + 1;
    if (name.startsWith("fw") && !o.outside) asked.notOutside = (asked.notOutside ?? 0) + 1;
    const played = m.playRecipe(e, name, e.ctx.currentTime, null, o);
    if (!played) refused[name] = (refused[name] ?? 0) + 1;
    return played;
  };
  const show = m.midnightShow(1, { main: [[0, 0]], far: [], village: [] }, big);
  const due = show.map((l) => ({ ...l, at: (l.t - MIDNIGHT) / 0.5 })).filter((l) => l.at >= m.FINALE_S);
  const cam = new m.PerspectiveCamera();
  cam.position.set(0, 2, metres);
  const fw = new m.FireworksShow(() => 0, true);
  let next = 0;
  let step = 0;
  for (let t = m.FINALE_S; t < m.SHOW_S + 8; t += DT) {
    e.ctx.currentTime = t;
    while (next < due.length && due[next].at <= t) fw.launch(due[next++], 0, cam.position);
    fw.update(DT, cam, 720);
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

const close = finaleFrom(60, true);
check(n(close.asked, "notOutside") === 0 && n(close.asked, "fwBoom") > 100, "every sound of the show is marked as out in the open");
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

const heardThrough = (indoors, opts) => {
  const to = [];
  const wall = { wall: true };
  const bus = { bus: true };
  const reverbIn = { reverb: true };
  const a = new m.GameAudio();
  Object.assign(a, {
    indoors,
    outsideIn: wall,
    e: Object.assign(pool(), {
      ctx: { currentTime: 0, state: "running" },
      amb: bus,
      reverbIn,
      panner: () => ({ connect: (node) => to.push(node) }),
      gain: (_v, out) => ({ ...node(), out }),
    }),
  });
  a.play("fwBoomFar", { x: 0, y: 200, z: 400 }, { bus: "amb", reverb: 0.7, ...opts });
  return to.map((node) => (node === wall ? "wall" : node === bus ? "bus" : node.out === reverbIn ? "reverb" : "?")).join(",");
};
check(heardThrough(true, { outside: true }) === "wall", "indoors a sound from out in the open comes only through the wall");
check(heardThrough(false, { outside: true }) === "bus,reverb", "outdoors it sounds as it is, with its echo");
check(heardThrough(true, {}) === "bus,reverb", "a sound of the room itself is not dulled indoors");

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
