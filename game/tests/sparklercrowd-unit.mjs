import { build } from "./helpers/build.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
      export { Fizz, Nearest, MAX_SPARKLERS, FIZZING } from "./src/season/sparklerCrowd.ts";
      export { SPARKLER_BURN_S } from "./src/season/sparklers.ts";
      export { JoinView, burnPoint } from "./src/events/joinView.ts";
      export { EventJoin } from "./src/events/join.ts";
      export { remoteSled } from "./src/net/remotes.ts";
      export { JK, joinToWire } from "./src/bus/wire.ts";
      export { actionById } from "./src/player/actions.ts";
      export { weather } from "./src/render/weather.ts";
      export { newPose } from "./src/npc/rig.ts";
      export { FIZZ_S } from "./src/audio/sfx.ts";
      export { Object3D, Scene, Vector3 } from "three";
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
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
installStorageStub();
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, msg) => {
  console.log(`${c ? "PASS" : "FAIL"} ${msg}`);
  if (!c) bad++;
};
const DT = 1 / 60;

{
  const near = new m.Nearest(3);
  [9, 2, 7, 1, 8, 2.5].forEach((d, id) => near.offer(id, d));
  ok(near.count === 3 && [...near.ids].join() === "3,1,5", `of six the nearest three are kept, nearest first (${[...near.ids].join()})`);
  near.clear();
  near.offer(4, 6);
  ok(near.count === 1 && near.ids[0] === 4, "fewer than there is room for are all kept");
}

const crowd = (sparklers, seconds, refuse = false) => {
  const heard = [];
  let now = 0;
  let asked = 0;
  let most = 0;
  const fizz = new m.Fizz((x, _y, _z, own) => {
    asked++;
    if (refuse) return false;
    heard.push({ x, own, at: now });
    return true;
  });
  for (now = 0; now < seconds; now += DT) {
    fizz.clear();
    for (let i = 0; i < sparklers; i++) fizz.burning(i, 0, 0, i === 0);
    fizz.tick(DT);
    most = Math.max(most, heard.filter((h) => h.at > now - m.FIZZ_S + DT / 2).length);
  }
  return { heard, most, asked };
};
const gaps = (heard, x) => {
  const at = heard.filter((h) => h.x === x).map((h) => h.at);
  return at.slice(1).map((t, i) => t - at[i]);
};

{
  const one = crowd(1, 20);
  const g = gaps(one.heard, 0);
  ok(one.most === 1 && one.heard.every((h) => h.own), "one sparkler is one sound at a time");
  ok(
    g.length >= 18 && g.every((d) => d > m.FIZZ_S - DT / 2 && d < m.FIZZ_S + 0.05),
    `its pieces follow each other without a gap or an overlap (${g.length} joins)`,
  );
  const many = crowd(30, 20);
  ok(many.most === m.FIZZING && m.FIZZING === 2, `thirty sparklers are ${many.most} sounds at a time`);
  ok(
    many.heard.every((h) => h.x < m.FIZZING) && gaps(many.heard, 0).length >= 18 && gaps(many.heard, 1).length >= 18,
    "and the two nearest are the ones that fizz, each all the time",
  );
  ok(many.heard.filter((h) => h.own).every((h) => h.x === 0) && many.heard.some((h) => !h.own), "a friend's fizz is told from the holder's own");
  const indoors = crowd(3, 5, true);
  ok(indoors.asked > 40 && indoors.asked < 120, `a fizz that could not start is asked for again, a few times a second (${indoors.asked} in 5 s)`);
  const paused = new m.Fizz(() => ok(false, "a paused game asked for a fizz"));
  paused.burning(0, 0, 0, true);
  paused.tick(0);
}

{
  const scene = new m.Scene();
  const remotes = new Map();
  const fizzed = [];
  const lit = { kind: m.JK.sparkler, lift: 0, left: 1 };
  let local = null;
  const avatar = { emote: null, root: new m.Object3D(), renderedYaw: 0, pose: m.newPose(), renderedLook: {} };
  const view = new m.JoinView({
    scene,
    avatar,
    net: { remotes: { map: remotes } },
    local: () => local,
    pinLight() {},
    fizz: (x, y, z, own) => fizzed.push({ x, y, z, own }) > 0,
  });
  const wire = m.joinToWire(m.JK.sparkler, 0);
  const friend = (id, x, z) => {
    const pose = m.newPose();
    remotes.set(id, { visible: true, held: { x, y: 0, z, yaw: 0 }, drawnPose: pose, renderedLook: {} });
  };
  const frame = (seconds = DT) => {
    for (let t = 0; t < seconds; t += DT) {
      for (const id of remotes.keys()) m.remoteSled.pose(id, { vcol: wire }, "walk", false, m.newPose(), 0, t, DT);
      view.frame(DT);
    }
  };
  const wires = () => {
    const found = [];
    scene.traverse((o) => {
      if (o.isMesh && o.visible && o.geometry.parameters?.radiusTop === 0.007) found.push(o.position);
    });
    return found;
  };

  friend(1, 30, 40);
  m.remoteSled.pose(1, { vcol: wire }, "walk", false, m.newPose(), 500, 0, DT);
  view.frame(DT);
  const w = wires().map((p) => p.clone());
  ok(
    w.length === 1 && Math.hypot(w[0].x - 30, w[0].z - 40) < 1 && w[0].y > 0.5 && w[0].y < 2.2,
    `a friend's sparkler is in the hand of the body that is drawn (${w[0]?.x.toFixed(2)}, ${w[0]?.y.toFixed(2)}, ${w[0]?.z.toFixed(2)})`,
  );
  remotes.get(1).held.x = 33;
  frame();
  ok(Math.abs(wires()[0].x - w[0].x - 3) < 0.6, "and follows that body when it moves");
  remotes.get(1).visible = false;
  frame();
  ok(wires().length === 0, "a friend who is not drawn holds none");

  remotes.clear();
  for (let id = 1; id <= 12; id++) friend(id, id <= 6 ? 100 + id * 10 : (id - 6) * 3, 0);
  fizzed.length = 0;
  frame(1.2);
  const drawn = wires()
    .map((p) => Math.round(p.x / 3) * 3)
    .sort((a, b) => a - b);
  ok(drawn.length === m.MAX_SPARKLERS, `of twelve lit ${drawn.length} sparklers are drawn`);
  ok(drawn.slice(0, 6).every((x, i) => Math.abs(x - (i + 1) * 3) <= 3) && drawn[7] < 125, `the nearest ones, though they joined last (${drawn.join(" ")})`);
  ok(fizzed.length >= 2 && fizzed.every((f) => !f.own && f.x < 9), `the two nearest fizz (${fizzed.map((f) => f.x.toFixed(0)).join(" ")})`);

  local = lit;
  fizzed.length = 0;
  frame(1.2);
  ok(wires().length === m.MAX_SPARKLERS, "the player's own takes one of the eight");
  ok(fizzed.some((f) => f.own && Math.hypot(f.x, f.z) < 1.5) && fizzed.filter((f) => !f.own).every((f) => f.x < 6), "and fizzes with the nearest friend's");

  remotes.clear();
  frame();
  const flat = wires()[0].clone();
  avatar.root.position.y = -0.2;
  frame();
  ok(Math.abs(flat.y - wires()[0].y - 0.2) < 1e-6, "the player's own sinks into loose snow with the body");
  avatar.renderedYaw = Math.PI / 2;
  frame();
  ok(Math.abs(wires()[0].x - flat.z) < 1e-6 && Math.abs(wires()[0].z + flat.x) < 1e-6, "it turns with a body drawn across a snowboard");
  avatar.renderedYaw = 0;
  avatar.root.position.y = 1.9;
  avatar.root.quaternion.setFromAxisAngle(new m.Vector3(1, 0, 0), Math.PI);
  frame();
  ok(Math.abs(wires()[0].y - (1.9 - flat.y)) < 1e-6, "and hangs below a body that is upside down in a flip");
  local = null;
}

{
  let aurora = false;
  const join = new m.EventJoin(
    {
      getState: () => ({}),
      wheels: { equipExtras: [] },
      rules: { active: (_t, kind) => (kind === "aurora" && aurora ? {} : null), around: () => [], P: { square: [0, 0] } },
      seasonStars: () => 0,
      lastShot: () => null,
      toast() {},
    },
    {},
  );
  const s = { time: 1380, day: 3, seasonSparklers: 3, interior: null, player: { mode: "walk", x: 900, z: 900 }, stats: { money: 0 } };
  const sparkler = m.actionById("join:sparkler");
  const lie = m.actionById("join:aurora-lie");
  m.weather.aurora = 0;
  ok(sparkler.label(s) === "Light a sparkler (3 left)" && lie.label(s) === null, "at night with a pack the prompt offers a sparkler");
  aurora = true;
  ok(sparkler.label(s) === null && lie.label(s) === "Lie in the snow", "on foot under northern lights the prompt is Lie in the snow");
  s.player.mode = "ski";
  ok(sparkler.label(s) === "Light a sparkler (3 left)" && lie.label(s) === null, "on skis under northern lights the sparkler has the prompt");
  void join;
}

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
