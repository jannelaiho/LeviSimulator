import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { Impacts } from "./src/drive/impacts.ts";
    export { SnowballGlue } from "./src/snowball/index.ts";
    export { SledHill } from "./src/sledhill/index.ts";
    export { sledToWire } from "./src/sledhill/wire.ts";
    export { SocialSystem } from "./src/social/index.ts";
    export { FrostaFeed } from "./src/player/frostafeed.ts";
    export { CallManager } from "./src/voice/calls.ts";
    export { F } from "./src/net/protocol.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const as = (Class, fields) => Object.assign(Object.create(Class.prototype), fields);

const remote = (muted, cur = {}) => ({
  id: 2,
  nick: "Rude",
  muted,
  visible: true,
  velocityX: 0,
  velocityZ: 0,
  delay: 0,
  head: { y: 2 },
  cur: { x: 0, y: 0, z: 0.5, yaw: 0, speed: 0, mode: "walk", flags: 0, vcol: 0, interior: "", ...cur },
});
const netWith = (r, more = {}) => ({
  selfId: 1,
  remotes: { map: new Map([[2, r]]), list: [r] },
  isMuted: () => r.muted,
  client: { isOnline: true, send: noop },
  ...more,
});

const ski = (muted) => {
  let falls = 0;
  const impacts = as(M.Impacts, {
    net: netWith(remote(muted), { sendImpact: noop }),
    d: { npcs: { pow: noop } },
    remoteHitT: new Map(),
    time: 10,
    stats: { remote: 0 },
    skiCrash: () => (falls++, true),
  });
  impacts.skiRemotes({ player: { x: 0, y: 0, z: 0, vx: 0, vz: 12 }, events: [] });
  return falls;
};
ok(ski(false) === 1 && ski(true) === 0, "you ski through a muted player, and into any other");

const fightWith = (joined) => ({ matchOfFighter: () => null, teamOf: () => (joined ? 0 : -1) });
const snowball = (muted, mine = null, joined = false) => {
  let flying = 0;
  const glue = as(M.SnowballGlue, {
    o: { net: netWith(remote(muted)), getState: () => ({ interior: "", player: { x: 0, z: 0 } }) },
    now: () => 1000,
    balls: { list: [], launch: () => flying++ },
    fight: fightWith(joined),
    myMatch: () => mine,
    wind: () => [0, 0],
    anim: () => ({}),
    stats: { recvThrows: 0 },
  });
  glue.recvSnow(2, "prog", [1, 0, 100, 0, 0, 0, 100, 1000]);
  return flying;
};
const match = { key: 5 };
ok(snowball(false) === 1 && snowball(true) === 0, "a muted player's snowball never flies at you");
ok(snowball(true, match, true) === 1, "but in a snow fight you are both in they play on, so a mute is no shield there");
ok(snowball(true, match) === 0 && snowball(true, null, true) === 0, "a fight that one of you is not in gives them no way to pelt you");

const throwAt = (muted, { match = null, joined = false, vx = 0, ...cur } = {}) => {
  const sent = [];
  const glue = as(M.SnowballGlue, {
    o: { net: netWith(Object.assign(remote(muted, { z: 15, ...cur }), { velocityX: vx })) },
    fight: fightWith(joined),
    now: () => 1000,
    wind: () => [0, 0],
    myMatch: () => match,
    selfId: () => 1,
    balls: { launch: noop },
    stats: { thrown: 0, sent: 0 },
    send: (op) => (sent.push(op), true),
  });
  glue.fire({ interior: "", stats: { intox: 0 } }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 14, length: () => 14 });
  return sent.length;
};
ok(throwAt(false) === 1 && throwAt(true) === 0, "nor does yours reach a muted player in its way");
ok(throwAt(true, { match }) === 1, "but in a snow fight you throw freely, so a muted onlooker does not spoil it");
ok(throwAt(true, { x: 15, z: 0 }) === 1 && throwAt(true, { interior: "v12" }) === 1, "a muted player off to the side or indoors does not stop your snowballs");
ok(throwAt(true, { x: -9, vx: 8 }) === 0, "a throw ahead of a muted skier does not reach them either");

const sled = (muted) => {
  const r = remote(muted, { mode: "ski", flags: M.F.seated, vcol: M.sledToWire({ kind: 0 }), x: -1, z: 0 });
  const hill = as(M.SledHill, {
    o: { net: netWith(r) },
    ride: { behind: null, sled: { x: 0, z: 0, vx: 0, vz: 0, kind: 0 } },
    bumpT: new Map(),
    time: 5,
    bumpIn: null,
    stats: { bumpsHeard: 0 },
  });
  hill.bumpFrom(2, [1, 300, 0]);
  return !!hill.bumpIn;
};
ok(sled(false) && !sled(true), "a muted player's sled does not push yours");

const social = (muted) => as(M.SocialSystem, { o: { net: netWith(remote(muted)) } });
ok(social(false).others === 1 && social(true).others === 0, "nobody is asked to invite a muted player");

const feed = (muted) => {
  let loads = 0;
  const f = as(M.FrostaFeed, {
    o: { net: { id: { nick: "Me" }, mutes: { hasName: () => muted } } },
    st: { mine: [], seen: 0, selfLiked: [] },
    newest: 0,
    view: { pill: { classList: { add: () => loads++ } }, list: { querySelector: () => ({ querySelector: () => ({}) }) } },
    loadComments: () => loads++,
  });
  f.onPush(["p", 7, "Rude", [], 0]);
  f.onPush(["c", 7, "Rude", 1]);
  return loads;
};
ok(feed(false) === 2 && feed(true) === 0, `a muted player's new photo and comment make no stir (${feed(false)}, ${feed(true)})`);

const call = (st, peer, others) => {
  const sent = [];
  const c = as(M.CallManager, {
    st,
    peer,
    members: new Set(others),
    nicks: new Map(),
    keep: { leave: noop },
    v: { net: { remotes: { map: new Map() }, client: { send: (m) => sent.push(m[1]) } } },
    end: noop,
  });
  c.part(2);
  return sent.join();
};
ok(call("in", 2, []) === "decline" && call("out", 2, []) === "cancel", "a ringing call with a muted player ends");
ok(call("live", 2, [2]) === "hangup" && call("live", 2, [2, 3]) === "" && call("live", 3, [3]) === "", "a call for two ends, a group call goes on");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
