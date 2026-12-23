import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installStorageStub } from "./helpers/browser.mjs";
import { FriendScreen, friendClock, friendState } from "./helpers/friend.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
const noop = () => {};
const ctx = new Proxy({}, { get: (t, k) => (k === "measureText" ? () => ({ width: 10 }) : k in t ? t[k] : noop), set: (t, k, v) => ((t[k] = v), true) });
globalThis.window = globalThis;
globalThis.document = {
  createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx }),
  addEventListener: noop,
  documentElement: { classList: { add: noop } },
};
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
globalThis.screen = { width: 1920, height: 1080 };
const out = await build({
  stdin: {
    contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { RemotePlayer, RemotePlayers, sampleFrom } from "./src/net/remotes.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
installBody(M);
const { RemotePlayer, RemotePlayers, sampleFrom } = M;

const LOOK = { jacket: 1, pants: 1, hat: 1, skin: 1, gear: 1, scale: 1 };
const LAG_MS = 60;
const FRAME_MS = 20;

/** Plays a player whose place at `t` ms is `path(t)`, sending every `gapAt(t)` ms, and returns the drawn x of every frame. */
function play({ path, gapAt, ms, speed, mode = "drive", take = "hear" }) {
  const r = new RemotePlayer(2, "x", LOOK);
  const frames = [];
  const mail = [];
  let nextSend = 0;
  for (let t = 0; t < ms; t += FRAME_MS) {
    if (t >= nextSend) {
      nextSend = t + gapAt(t);
      const x = path(t);
      if (x !== null) mail.push({ at: t + LAG_MS, t, x });
    }
    while (mail.length && mail[0].at <= t) {
      const m = mail.shift();
      r[take](sampleFrom(m.t, friendState({ mode, x: m.x, speed })), t);
    }
    const s = r.sampleAt(r.renderTime(t, FRAME_MS / 1000));
    if (s) frames.push({ t, x: s.x, late: path(t) === null ? 0 : ((path(t) - s.x) / speed) * 1000 });
  }
  return frames;
}
const paces = (frames, speed, from, to = Infinity) =>
  frames
    .slice(1)
    .map((f, i) => ({ t: f.t, v: (f.x - frames[i].x) / (speed * (FRAME_MS / 1000)) }))
    .filter((f) => f.t >= from && f.t < to)
    .map((f) => f.v);
const range = (v) => [Math.min(...v), Math.max(...v)];
const show = ([lo, hi]) => `${lo.toFixed(2)} to ${hi.toFixed(2)} of the real speed`;

for (const [mode, speed] of [
  ["walk", 1.4],
  ["drive", 30],
  ["drive", 60],
]) {
  const slow = range(paces(play({ mode, speed, path: (t) => (t / 1000) * speed, gapAt: () => 500, ms: 20_000 }), speed, 6000));
  ok(slow[0] > 0.9 && slow[1] < 1.1, `at two poses a second a ${mode} at ${speed} m/s moves evenly (${show(slow)})`);
}

const speed = 30;
const nearing = play({ speed, path: (t) => (t / 1000) * speed, gapAt: (t) => (t < 10_000 ? 500 : 100), ms: 20_000 });
const change = range(paces(nearing, speed, 9000, 20_000));
ok(change[0] > 0.7 && change[1] < 1.3, `coming near, the change of rate shows no jump (${show(change)})`);
const lateAt = (t) => nearing.find((f) => f.t >= t).late;
ok(
  lateAt(9500) > 450 && lateAt(13_500) < 200,
  `and three seconds later the drawing has caught up (${Math.round(lateAt(9500))} ms late, then ${Math.round(lateAt(13_500))} ms)`,
);

const leaving = range(paces(play({ speed, path: (t) => (t / 1000) * speed, gapAt: (t) => (t < 10_000 ? 100 : 500), ms: 20_000 }), speed, 13_000));
ok(leaving[0] > 0.9 && leaving[1] < 1.1, `going away settles into an even movement (${show(leaving)})`);

const extra = range(
  paces(play({ speed, path: (t) => (t / 1000) * speed, gapAt: (t) => (t % 3500 === 3000 ? 200 : t % 3500 === 3200 ? 300 : 500), ms: 24_000 }), speed, 6000),
);
ok(extra[0] > 0.7 && extra[1] < 1.1, `an extra pose in between, sent before another message, makes no jump (${show(extra)})`);

const start = play({ mode: "walk", speed: 2, path: (t) => (t < 5000 ? (t === 0 ? 0 : null) : ((t - 5000) / 1000) * 2), gapAt: () => 100, ms: 8000 });
const crept = start.filter((f) => f.t < 5000).every((f) => f.x === 0);
ok(crept && start.at(-1).late < 200, "a near player who stands and then walks starts at once, as before");

const hiccup = (take) =>
  play({ take, speed, path: (t) => (t / 1000) * speed, gapAt: (t) => (t === 5000 || t === 8000 || t === 11_000 ? 500 : 100), ms: 14_000 });
ok(JSON.stringify(hiccup("hear")) === JSON.stringify(hiccup("push")), "long gaps now and then in the full rate are not taken for the slow rate");

const pause = play({
  mode: "walk",
  speed: 2,
  path: (t) => (t <= 8000 ? (t / 1000) * 2 : t < 14_000 ? null : 16 + ((t - 14_000) / 1000) * 2),
  gapAt: (t) => (t < 8000 ? 500 : 100),
  ms: 18_000,
});
ok(
  pause.filter((f) => f.t > 14_300).every((f) => f.late < 250),
  "one who stopped far away and starts again next to me is not drawn late",
);

const jump = play({ speed: 2, mode: "walk", path: (t) => (t / 1000) * 2 + (t >= 10_000 ? 3000 : 0), gapAt: () => 500, ms: 14_000 });
ok(
  jump.every((f) => f.x < 25 || f.x > 3015),
  "a teleport at the slow rate is not drawn as a slide",
);

const heard = [];
const remotes = new RemotePlayers({ add: noop }, {});
Object.assign(remotes.add(2, "x", LOOK), { hear: (s) => heard.push(s.x) });
new FriendScreen(remotes, null, friendClock()).hear([{ id: 2, mode: "walk", x: 7 }]);
ok(heard.join() === "7", "poses from the room go through the pace check");

if (bad) process.exit(1);
