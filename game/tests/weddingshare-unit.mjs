import { build } from "esbuild";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
globalThis.document = { createElement: () => ({ getContext: () => null, style: {} }) };
const out = await build({
  stdin: {
    contents: [
      `export { default as feature } from "./src/weddingCake/weddingCake.feature.ts";`,
      `export { LINES } from "./src/weddingCake/rules.ts";`,
      `export { actionById } from "./src/player/actions.ts";`,
      `export { Group, Vector3 } from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  define: { __PLACE__: "undefined" },
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 0.1;
const ME = 1;
const FRIEND = 2;
const DAY = 620_000;
const COUPLE = [0, 0];
const SHOP = [0, 150];

/** The wedding as the game runs it: only the map, the keys' labels and the connection are stand-ins. */
function game({ keep = false } = {}) {
  if (!keep) store.clear();
  const g = { paid: [], toasts: [], sent: [], frames: {}, errand: null };
  const start = (DAY - 1) * 1440 + 600;
  const wedding = { id: `${DAY}:wedding:0`, kind: "wedding", x: COUPLE[0], z: COUPLE[1], start, end: start + 240 };
  g.state = { time: start + 1, interior: null, blackout: null, player: { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, mode: "walk" } };
  let hear;
  const net = {
    selfId: ME,
    client: { isOnline: true, room: "levi" },
    remotes: { map: new Map(), list: [], serverNow: () => 0 },
    listenQuest: (_qid, f) => {
      hear = f;
      return () => {};
    },
    sendQuest: (op, _qid, data) => {
      g.sent.push([op, ...data]);
      return net.client.isOnline;
    },
  };
  g.net = net;
  g.hear = (op, data) => hear(FRIEND, "Friend", op, data);
  const parts = {
    net,
    events: { places: { shops: [SHOP], hotels: [COUPLE] }, rules: { active: () => wedding }, setErrand: (_k, t) => (g.errand = t && { ...t }) },
  };
  const none = () => {};
  g.handle = M.feature.mount({
    get: (k) => parts[k],
    world: { heightAt: () => 0, features: { buildings: [] } },
    scene: new M.Group(),
    npcs: { extras: [], bubbles: { say: none } },
    avatar: { emote: null },
    state: () => g.state,
    push: (c) => g.paid.push(c.cmd.amount),
    toast: (t) => g.toasts.push(t),
    debug: none,
    onDispose: none,
    onTick: none,
    onFrame: (phase, f) => {
      g.frames[phase] = f;
    },
  });
  const pos = new M.Vector3();
  g.secs = (n) => {
    for (let t = 0; t < n - 1e-9; t += DT) {
      pos.set(g.state.player.x, 0, g.state.player.z);
      const f = { state: g.state, dt: DT, paused: false, playing: true, pos };
      g.frames.afterNpcs(f);
      g.frames.afterRemotes(f);
    }
  };
  g.go = ([x, z]) => {
    Object.assign(g.state.player, { x, z });
    g.secs(DT);
  };
  g.friend = (x, z) => {
    const p = { id: FRIEND, cur: { x, z, mode: "walk", veh: 0, interior: "" }, velocityX: 0, velocityZ: 0, heardWithin: (_now, ms) => (g.quiet ?? 0) < ms };
    net.remotes.map.set(FRIEND, p);
    net.remotes.list = [p];
  };
  g.label = (id) => M.actionById(`weddingCake.${id}`).label(g.state);
  g.press = (id) => {
    const l = g.label(id);
    if (l) M.actionById(`weddingCake.${id}`).run(g.state);
    g.secs(DT);
    return l;
  };
  g.fetch = () => {
    g.go(COUPLE);
    g.press("couple");
    g.go(SHOP);
  };
  g.secs(DT);
  return g;
}
/** Both ends held, midway between the shop and the couple. */
const together = (g) => {
  g.friend(2, 150);
  g.press("shop");
  g.press("lift");
  const b = g.handle.share.job.mine;
  const k = b.ends[0] ? 1.3 : -1.3;
  g.friend(b.x + Math.sin(b.yaw) * k, b.z + Math.cos(b.yaw) * k);
  g.hear("join", [DAY, ME]);
  g.secs(0.5);
};
const arrive = (g) => {
  const p = g.net.remotes.map.get(FRIEND).cur;
  g.state.player.x = p.x = 0;
  g.state.player.z = 1;
  p.z = 3.6;
  g.secs(0.5);
};

{
  const g = game();
  g.fetch();
  ok(g.press("shop") === "Collect the wedding cake" && g.handle.stage === "carry", "with nobody near, E at the shop gives a cake to carry alone");
  ok(g.label("lift") === null, "and no end to take");
  g.hear("prog", [DAY, 900, 0, 0, 1500, 0, 0, FRIEND]);
  g.secs(0.3);
  ok(g.label("lift") === null, "hands full, a friend's long cake is not offered");
  g.go(COUPLE);
  g.press("couple");
  ok(g.paid.length === 1 && g.paid[0] === 120, `it is paid as before (${g.paid})`);
}
{
  const g = game();
  g.fetch();
  together(g);
  g.press("letGo");
  g.hear("leave", [DAY, ME, 0]);
  g.quiet = 19_900;
  g.secs(0.5);
  ok(g.label("alone") === null && g.label("lift") !== null, "a friend who has stood still for a while is not taken for gone");
  g.quiet = 25_000;
  ok(g.label("alone") !== null, "a friend who has not been heard for longer than that is");
}
{
  const g = game();
  g.fetch();
  together(g);
  ok(
    g.handle.stage === "share" && g.handle.share.job.held && g.label("letGo") === "Put the cake down",
    "with a friend there it comes out long, and each takes an end",
  );
  ok(g.errand.label === "Wedding", "the marker shows the couple while it is carried");
  arrive(g);
  ok(g.paid.length === 1 && g.paid[0] === 150 && g.handle.stage === null, `arriving pays without a key press (${g.paid})`);
  ok(
    g.sent.some(([op, day, mate]) => op === "done" && day === DAY && mate === FRIEND),
    "and tells the friend",
  );
  g.secs(2);
  g.go(COUPLE);
  ok(g.label("couple") === null && g.paid.length === 1, "one wedding pays once");
  const again = game({ keep: true });
  again.go([0, 131.3]);
  again.friend(0, 128.7);
  const carried = [DAY, 900, 100, 0, 1300, 0, FRIEND, ME];
  again.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, 0]);
  again.secs(0.3);
  ok(again.press("lift") !== null, "somebody already paid may still help a friend");
  again.hear("prog", carried);
  again.go([0, 3]);
  again.friend(0, 1);
  again.secs(0.3);
  again.hear("done", [DAY, ME, 900, 400, 0]);
  again.secs(0.3);
  ok(!again.paid.length && again.toasts.includes(M.LINES.helped) && again.handle.stage === null, "and is thanked, not paid again");
}
{
  const g = game();
  g.fetch();
  g.friend(2, 150);
  g.press("shop");
  g.press("lift");
  g.secs(5);
  ok(g.label("alone") === null, "a friend who does not answer, as on an older version, is waited for");
  g.secs(6);
  ok(g.press("alone") === "Carry a piece alone" && g.handle.stage === "carry" && g.handle.cake === 100, "then the player can go on with a piece");
  g.go(COUPLE);
  g.press("couple");
  ok(g.paid.length === 1, "and is paid for it");
}
{
  const g = game();
  g.fetch();
  together(g);
  g.net.client.isOnline = false;
  g.secs(1);
  ok(g.press("alone") === "Carry a piece alone" && g.handle.stage === "carry", "with the connection gone the owner can take a piece at once");
}
{
  const g = game();
  g.fetch();
  together(g);
  g.handle.share.job.mine.cond = 0.2;
  g.handle.share.job.letGo();
  g.handle.share.job.take(g.handle.share.job.mine);
  g.state.player.mode = "crashed";
  g.secs(0.3);
  g.state.player.mode = "walk";
  ok(g.handle.stage === "fetch" && g.toasts.includes(M.LINES.ruined), "a ruined cake sends the player back to the shop");
  g.net.remotes.map.clear();
  g.net.remotes.list = [];
  g.go(SHOP);
  g.press("shop");
  g.go(COUPLE);
  g.press("couple");
  ok(g.paid[0] === 110, `and lowers the pay for one carried alone (${g.paid})`);
}
{
  const g = game();
  g.go([0, 131.3]);
  g.friend(0, 128.7);
  g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, 0]);
  g.secs(0.3);
  g.press("lift");
  g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, ME]);
  g.secs(0.3);
  ok(g.handle.stage === "share", "a passer-by can take an end");
  g.press("letGo");
  g.go([0, 60]);
  ok(g.handle.stage === null && g.errand === null, "and walks away without an errand they never asked for");
  g.go(COUPLE);
  ok(g.label("couple") !== null, "which the couple can still give them");
}
for (const asked of [false, true])
  for (const [news, theirs, own] of [
    [["prog", [DAY, 0, 100, 0, 1300, 0, 0, 0]], M.LINES.ruinedOther, M.LINES.ruined],
    [["leave", [DAY, FRIEND, 0]], M.LINES.goneOther, M.LINES.gone],
  ]) {
    const g = game();
    if (asked) g.fetch();
    g.go([0, 131.3]);
    g.friend(0, 128.7);
    g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, 0]);
    g.secs(0.3);
    g.press("lift");
    g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, ME]);
    g.secs(0.3);
    const before = g.toasts.length;
    g.hear(...news);
    g.secs(0.3);
    const told = g.toasts.slice(before);
    const line = asked ? own : theirs;
    ok(told.length === 1 && told[0] === line && g.handle.stage === (asked ? "fetch" : null), `${asked ? "with the errand" : "a passer-by"}: "${line}"`);
  }

{
  const g = game();
  g.go([0, 131.3]);
  g.friend(0, 128.7);
  g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, 0]);
  g.secs(0.3);
  g.press("lift");
  g.hear("prog", [DAY, 900, 100, 0, 1300, 0, FRIEND, ME]);
  g.secs(9);
  ok(g.toasts.includes(M.LINES.inherited), "a passer-by inherits the cake of a friend who leaves");
  g.net.remotes.map.clear();
  g.net.remotes.list = [];
  g.secs(11);
  g.press("alone");
  Object.assign(g.state.player, { vx: 30 });
  g.secs(4);
  g.state.player.vx = 0;
  ok(g.handle.stage === "fetch" && g.errand.x === SHOP[0] && g.errand.z === SHOP[1], "and having ruined it is sent to the real shop");
}

process.exit(bad ? 1 : 0);
