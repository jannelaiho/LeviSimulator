import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { Impacts } from "./src/drive/impacts.ts";
    export { HIT_CAR, HIT_SKI } from "./src/net/protocol.ts";
    export { newState } from "./src/sim/state.ts";`,
});
const { Impacts, HIT_CAR, HIT_SKI, newState } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const LOCAL_CAR = 0,
  SKI_BUS = 2,
  GROOMER = 5;
const hit = (mode, by, change = noop) => {
  const s = newState(0, 0, 1);
  s.player.mode = mode;
  change(s);
  const impacts = Object.assign(Object.create(Impacts.prototype), {
    d: { getState: () => s, simWorld: {}, npcs: { pow: noop, say: noop } },
    net: null,
    yard: { mute: 0 },
    lastHits: [{}],
    hitCount: 0,
    trafficHitT: new Map(),
    time: 10,
    stats: { flattened: 0, staggered: 0 },
  });
  by(impacts, s);
  return JSON.stringify(s.deeds ?? {});
};
const traffic = (type) => (impacts, s) => impacts.flattenedByTraffic(s, { type, box: null, x: 1, y: 0, z: 0, v: 8 }, 0, 1, 1);
const player = (kind) => (impacts) => impacts.hitByPlayer(kind, "Friend", 1, 0, 60);

for (const [mode, how] of [
  ["walk", "on foot"],
  ["ski", "on skis"],
]) {
  ok(hit(mode, traffic(SKI_BUS)) === '{"bus":1}', `the ski bus running you over counts ${how}`);
  ok(hit(mode, traffic(GROOMER)) === '{"groomer":1}', `the piste groomer running you over counts ${how}`);
  ok(hit(mode, player(HIT_CAR)) === '{"runover":1}', `another player's car running you over counts ${how}`);
  ok(hit(mode, traffic(LOCAL_CAR)) === "{}", `a local's car is neither, ${how}`);
}
ok(hit("walk", player(HIT_SKI)) === "{}", "another player skiing into you is not a car");
ok(hit("lift", traffic(GROOMER)) === "{}", "nobody is run over on a lift");
ok(hit("walk", traffic(SKI_BUS), (s) => (s.brawl = { ...(s.brawl ?? {}), downT: 2 })) === "{}", "a player already lying down is not run over again");

const said = (mode, by, friend = "walk") => {
  let state;
  hit(mode, (impacts, s) => {
    state = s;
    const cur = { mode: friend, x: 0.5, y: 0, z: 0, vcol: 0 };
    impacts.net = {
      remotes: { map: new Map([[2, { nick: "Friend", visible: true, cur, head: { y: 1.6 }, velocityX: 0, velocityZ: 0 }]]), selfId: 1 },
      sendImpact: noop,
      strikeId: noop,
    };
    impacts.remoteHitT = new Map();
    impacts.stats.remote = 0;
    s.player.x = s.player.z = 0;
    by(impacts, s);
  });
  return state.events.map((m) => m.text).join(" | ");
};
const bumps = (impacts, s) => {
  s.player.vx = 8;
  impacts.skiRemotes(s);
};
const bumped = (impacts) => impacts.hitByPlayer(HIT_SKI, "Friend", 1, 0, 26);
for (const [mode, verb, wrong] of [
  ["walk", "ran into", "skied into"],
  ["ski", "skied into", "ran into"],
]) {
  const mine = said(mode, bumps);
  ok(mine.includes(`You ${verb} Friend`) && !mine.includes(wrong), `running into a friend ${mode === "ski" ? "on skis" : "on foot"} says so: ${mine}`);
  const theirs = said("walk", bumped, mode);
  ok(theirs.includes(`Friend ${verb} you`) && !theirs.includes(wrong), `and the friend reads the same: ${theirs}`);
}

process.exit(bad ? 1 : 0);
