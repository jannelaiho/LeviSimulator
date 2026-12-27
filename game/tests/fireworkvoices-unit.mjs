import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
      export { audio, GameAudio, wallInto } from "./src/audio/index.ts";
      export { Engine } from "./src/audio/engine.ts";
      export { playRecipe } from "./src/audio/sfx.ts";
      export { FireworksShow, heardFrom } from "./src/season/fireworks.ts";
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
check(n(close.asked, "notOutside") === 0 && n(close.asked, "fwBoom") > 100, "every sound of the show is marked as out in the open");
{
  const { asked, refused } = close;
  const shells = n(asked, "fwBoom");
  const silent = n(refused, "fwBoomFar");
  check(n(asked, "fwLaunch") === shells, "beside the mortars every shell asks for its launch thump and its full bang");
  check(n(asked, "fwBoomFar") === n(refused, "fwBoom"), "a full bang that does not fit is played as the far one");
  const thumps = n(asked, "fwLaunch") - n(refused, "fwLaunch");
  check(
    silent < shells * 0.1 && thumps > shells * 0.2,
    `beside the mortars ${silent} of ${shells} bangs are silent in the finale, and ${thumps} launch thumps are heard`,
  );
  check(n(refused, "step") === 0, "and no footstep is refused there");
}

const e = pool();
{
  const e = pool();
  const played = [];
  m.audio.play = (name, _pos, o = {}) => {
    const ok = m.playRecipe(e, name, e.ctx.currentTime, null, o);
    if (ok) played.push(name);
    return ok;
  };
  const cam = new m.PerspectiveCamera();
  cam.position.set(0, 2, 60);
  const fw = new m.FireworksShow(() => 0, true);
  let next = 0;
  for (let t = 0; t < 20; t += DT) {
    e.ctx.currentTime = t;
    if (t >= next) {
      fw.launch({ t: 0, x: 0, z: 0, kind: "peony", size: 1, seed: 900 + next }, 0, cam.position);
      next += 2;
    }
    fw.update(DT, cam, 720);
  }
  const full = played.filter((name) => name === "fwBoom").length;
  check(full >= 7 && !played.includes("fwBoomFar"), `beside the mortars a shell every two seconds keeps its full bang (${full})`);
}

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
  const at = [];
  const wall = { wall: true };
  const bus = { bus: true };
  const sfx = { sfx: true };
  const reverbIn = { reverb: true };
  const a = new m.GameAudio();
  Object.assign(a, {
    indoors,
    outsideIn: wall,
    cam: [3, 1.5, -2],
    door: [-1400, 200, -1600],
    e: Object.assign(pool(), {
      ctx: { currentTime: 0, state: "running" },
      amb: bus,
      sfx,
      reverbIn,
      panner: (x, y, z) => {
        at.push(x, y, z);
        return { connect: (node) => to.push(node) };
      },
      gain: (_v, out) => ({ ...node(), out }),
    }),
  });
  a.play("fwBoomFar", { x: -1400, y: 500, z: -1200 }, { bus: "amb", reverb: 0.7, ...opts });
  const route = to.map((node) => (node === wall ? "wall" : node === bus ? "bus" : node === sfx ? "sfx" : node.out === reverbIn ? "reverb" : "?")).join(",");
  return `${route} at ${at.join(" ")}`;
};
check(
  heardThrough(true, { outside: true }) === "wall at 3 301.5 398",
  "indoors a sound from out in the open comes only through the wall, from where it is as seen from the door",
);
check(heardThrough(false, { outside: true }) === "bus,reverb at -1400 500 -1200", "outdoors it sounds as it is, with its echo");
check(heardThrough(true, {}) === "bus,reverb at -1400 500 -1200", "a sound of the room itself is not dulled indoors");
check(
  heardThrough(true, { outside: true, bus: "sfx" }) === "sfx,reverb at -1400 500 -1200",
  "a sound of another bus keeps its bus and its volume slider indoors",
);

const built = [];
const made = m.wallInto({
  amb: "amb",
  gain: (v, out) => (built.push(["gain", v, out]), "gain"),
  filter: (type, hz, _q, out) => (built.push([type, hz, out]), "filter"),
});
const [[, wallGain, wallOut], [wallType, wallHz, filterOut]] = built;
check(made === "filter" && wallType === "lowpass" && wallHz >= 1500 && wallHz <= 2500 && filterOut === "gain", `the wall is a low-pass at ${wallHz} Hz`);
check(wallGain >= 0.35 && wallGain <= 0.6 && wallOut === "amb", `the wall lets ${wallGain} of the sound into the ambience bus`);

{
  const names = [];
  m.audio.play = (name) => names.push(name);
  const room = new m.PerspectiveCamera();
  room.position.set(2, 1.5, 3);
  const fw = new m.FireworksShow(() => 0, true);
  const inRoom = { interior: { id: "v0" }, player: { mode: "inside", x: 0, y: 0.4, z: 400 } };
  const door = m.heardFrom(room.position.clone(), inRoom, room.position);
  check(door.x === 0 && door.y === 2 && door.z === 400, "a player in a room listens from their place in the village");
  const out = m.heardFrom(door.clone(), { interior: null, player: { ...inRoom.player, mode: "walk" } }, room.position);
  check(out.equals(room.position), "and from the camera when outdoors");
  fw.launch({ t: 0, x: 0, z: 0, kind: "peony", size: 1, seed: 7 }, 0, door);
  for (let t = 0; t < 8; t += DT) fw.update(DT, room, 720, false, door);
  check(
    !names.includes("fwLaunch") && names.includes("fwBoomFar") && !names.includes("fwBoom"),
    "in a room the show is heard from the player's place in the village, not from the room's camera",
  );
}

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
