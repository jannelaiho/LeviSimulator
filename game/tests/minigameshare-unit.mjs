import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "esbuild";
import { questNet } from "./helpers/questNet.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/minigames/molkkyWire.ts"; export { validMinigame, MINIGAME_NEAR_CM } from "./src/net/protocol.ts"; export { applyMinigameCommand } from "./src/sim/minigames.ts"; export { Molkky } from "../places/levi/content/minigames/molkky.ts"; export { default as shareFeature } from "../places/levi/content/minigames/share.feature.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const pins = [];
for (let n = 1; n <= 12; n++) pins.push({ n, across: ((n % 5) - 2) * 0.37 + 0.004 * n, along: 3.5 + n * 0.21 });
pins.push({ n: 3, across: -2.81, along: 8.6 }); // a later entry for the same pin wins (pins are listed once in the game)
const [a, b] = m.packPins(pins);
check(a.length === 24 && b.length === 24 && /^[0-9a-z]+$/.test(a + b), "pins pack into two 24-character base-36 strings");
const back = m.unpackPins(a, b);
check(back && back.length === 12, "they unpack into twelve pins");
check(
  back.every((p) => {
    const want = [...pins].reverse().find((q) => q.n === p.n);
    return Math.abs(p.across - want.across) <= 0.005 && Math.abs(p.along - want.along) <= 0.005;
  }),
  "each pin comes back within half a centimetre",
);
const edge = m.unpackPins(...m.packPins([{ n: 1, across: -9, along: 20 }]));
check(edge[0].across === -4 && edge[0].along === 8.95, "offsets past the field are clamped, not wrapped");
check(m.unpackPins(a, b.slice(1)) === null && m.unpackPins(a, "!".repeat(24)) === null && m.unpackPins(1, b) === null, "malformed pins are refused");

const seats = [
  { score: 50, misses: 0, out: false },
  { score: 12, misses: 2, out: false },
  { score: 0, misses: 3, out: true },
  { score: 37, misses: 1, out: false },
];
const ss = m.packSeats(seats);
check(ss.length === 8, "four seats pack into eight characters");
check(JSON.stringify(m.unpackSeats(ss)) === JSON.stringify(seats), "scores, misses and who is out come back");
check(
  m.unpackSeats("00") === null && m.unpackSeats("zz0000") === null && m.unpackSeats("0".repeat(12)) === null,
  "too few, too many or impossible seats are refused",
);
for (const [next, winner] of [
  [0, -1],
  [4, -2],
  [2, 3],
])
  check(
    JSON.stringify(m.readCode(m.resultCode(next, winner))) === JSON.stringify({ next, winner }),
    `next ${next} and winner ${winner} survive the result code`,
  );

check(m.seatFor([0, 0], 7, false) === 3 && m.seatFor([7, 0], 9, false) === 4, "friends take seats 3 then 4");
check(m.seatFor([7, 9], 11, false) === -1, "nobody gets in when both friend seats were taken");
check(m.seatFor([7, 0], 7, false) === 3, "a friend who asks again keeps their seat");
check(m.seatFor([0, 0], 7, true) === -1 && m.seatFor([0, 0], 0, false) === -1, "no seat once the game is over, or for nobody");

const me = 5;
const f = new m.MolkkyFollow(() => me);
const open = (host, run, extra = {}) => [
  host,
  run,
  extra.bet ?? 10,
  extra.turn ?? 0,
  extra.seats ?? m.packSeats(seats.slice(0, 3)),
  extra.f1 ?? 0,
  extra.f2 ?? 0,
];
let r = f.onMsg(2, "open", open(2, 77), 0);
check(r?.op === "open" && f.game?.host === 2 && f.game.bet === 10, "the first game heard is followed");
check(f.onMsg(3, "open", open(3, 5), 1) === null && f.game.host === 2, "a second host's game is ignored while the first is alive");
check(f.onMsg(3, "open", open(2, 78), 1) === null, "only the host announces its game");
check(f.onMsg(me, "open", open(me, 9), 1) === null, "our own game is not followed");
check(f.onMsg(2, "open", open(2, 77, { bet: 500 }), 1) === null && f.game.bet === 10, "the stake cannot be raised once the game is announced");
check(new m.MolkkyFollow(() => me).onMsg(2, "open", open(2, 77, { bet: 500 }), 1)?.game.bet === 20, "a stake is capped at the largest one the game offers");
check(f.onMsg(2, "mark", [2, 77, 1, 120, 500, 100, 200], 2)?.op === "mark", "the host throws for a local");
const mk = f.onMsg(2, "mark", [2, 77, 0, -314, 640, 12345, -678], 2);
check(mk && mk.yaw === -0.314 && mk.power === 0.64 && mk.x === 123.45 && mk.z === -6.78, "a throw comes back in radians, a 0..1 power and metres");
check(f.onMsg(9, "mark", [2, 77, 0, 0, 500, 0, 0], 2) === null, "a stranger cannot throw for the host");
check(f.onMsg(2, "mark", [2, 77, 3, 0, 500, 0, 0], 2) === null, "the host does not throw for a friend's empty seat");
check(f.onMsg(2, "mark", [2, 76, 1, 0, 500, 0, 0], 2) === null, "a throw from an older game is dropped");
check(f.mySeat() === -1, "we have no seat before the host gives one");
r = f.onMsg(2, "open", open(2, 77, { seats: m.packSeats(seats), f1: me }), 3);
check(f.mySeat() === 3, "the host's roster gives us seat 3");
const noId = new m.MolkkyFollow(() => 0);
noId.onMsg(2, "open", open(2, 77, { seats: m.packSeats(seats), f1: me }), 3);
check(noId.mySeat() === -1, "a player without an id does not take the free seat");
check(f.onMsg(me, "mark", [2, 77, 3, 0, 500, 0, 0], 3)?.seat === 3, "a friend throws from their own seat");
check(f.onMsg(me, "mark", [2, 77, 0, 0, 500, 0, 0], 3) === null, "but not from the host's");
const done = [2, 77, 1, a, b, m.packSeats(seats), m.resultCode(3, -1), 7];
r = f.onMsg(2, "done", done, 4);
check(
  r?.op === "done" && r.next === 3 && r.winner === -1 && r.pts === 7 && r.pins.length === 12,
  "the host's result carries the pins, the scores and the next turn",
);
check(f.game.turn === 3 && f.game.heard === 4, "a result keeps the game alive and moves its turn");
check(f.onMsg(me, "done", done, 4) === null, "only the host scores a throw");
check(f.onMsg(2, "done", [2, 77, 1, a, "x", m.packSeats(seats), 0, 0], 4) === null, "a result with broken pins is dropped");
check(f.onMsg(2, "done", [2, 77, 1, a, b, m.packSeats(seats), m.resultCode(6, -1), 0], 4) === null, "a result naming a seat that is not there is dropped");
const pg = f.onMsg(2, "prog", [2, 77, a, b], 4);
check(pg?.op === "prog" && pg.pins.length === 12 && Math.abs(pg.pins[0].along - back[0].along) < 1e-9, "the host's pin snapshot reaches a late onlooker");
check(f.onMsg(me, "prog", [2, 77, a, b], 4) === null && f.onMsg(2, "prog", [2, 77, a], 4) === null, "only the host sends a whole snapshot");
check(f.onMsg(me, "leave", [2, 77], 5)?.who === me && f.game, "a friend leaving does not end the game");
check(!f.expire(4 + m.GAME_LOST_S - 1) && f.expire(4 + m.GAME_LOST_S), "a game that goes quiet is forgotten");
f.onMsg(2, "open", open(2, 80), 20);
check(f.onMsg(3, "open", open(3, 5), 20 + m.GAME_LOST_S) !== null && f.game.host === 3, "another host's game is followed once the first has gone quiet");
check(f.onMsg(3, "leave", [3, 5], 21 + m.GAME_LOST_S)?.op === "leave" && f.game === null, "the host's leave ends it");

const V = m.validMinigame;
const at = (x, z, interior = "") => [x, 0, z, 0, 1, 0, 0, 0, 0, 0, 0, interior];
const s = at(10_000, -5_000);
check(V("molkky", "open", open(4, 9), 4, s), "the host's open passes");
check(!V("molkky", "open", open(4, 9), 6, s), "another player's open for the host is refused");
check(!V("molkky", "open", open(4, 9, { bet: 21 }), 4, s) && !V("molkky", "open", open(4, 9, { turn: 5 }), 4, s), "a stake or turn out of range is refused");
check(V("molkky", "join", [4, 9], 6, s) && !V("molkky", "join", [4, 9], 4, s), "players join someone else's game, not their own");
check(V("molkky", "mark", [4, 9, 3, 100, 500, 10_500, -5_000], 6, s), "a throw next to the thrower passes");
check(!V("molkky", "mark", [4, 9, 3, 100, 500, 10_000 + m.MINIGAME_NEAR_CM + 1, -5_000], 6, s), "a throw from far away is refused");
check(!V("molkky", "mark", [4, 9, 3, 100, 500, 10_000, -5_000], 6, at(10_000, -5_000, "bar")), "a throw from indoors is refused");
check(!V("molkky", "mark", [4, 9, 3, 100, 1001, 10_000, -5_000], 6, s), "a power over 1000 is refused");
check(
  V(
    "molkky",
    "done",
    done.map((v, i) => (i === 0 ? 4 : v)),
    4,
    s,
  ) &&
    !V(
      "molkky",
      "done",
      done.map((v, i) => (i === 0 ? 4 : v)),
      6,
      s,
    ),
  "only the host sends a result",
);
check(V("molkky", "leave", [4, 9], 6, s) && !V("molkky", "leave", [4, 9, 1], 6, s), "leave is two numbers");
check(V("molkky", "prog", [4, 9, a, b], 4, s) && !V("molkky", "prog", [4, 9, a, b], 6, s), "only the host sends a pin snapshot");
check(!V("molkky", "roster", [4, 9], 4, s) && !V("molkky", "join", [0, 9], 6, s), "unknown ops and a missing host are refused");
check(V("icefish", "mark", [10_200, -4_900], 6, s) && !V("icefish", "mark", [90_000, -4_900], 6, s), "a hole must be next to the fisher");
check(V("icefish", "done", [10_200, -4_900, 6, 1250], 6, s), "a landed fish passes");
check(
  !V("icefish", "done", [10_200, -4_900, 16, 1250], 6, s) && !V("icefish", "done", [10_200, -4_900, 1, 0], 6, s),
  "an unknown fish or one weighing nothing is refused",
);
check(!V("icefish", "mark", [10_200, -4_900], 6, null), "nothing passes before the sender has a position");
check(m.FISH_ORDER.length === 7 && new Set(m.FISH_ORDER).size === 7, "every fish species has one wire number");

const sim = () => ({ stats: { money: 100, fun: 0 }, minigames: undefined });
let st = sim();
m.applyMinigameCommand(st, { a: "molkkyStake", bet: 10 });
m.applyMinigameCommand(st, { a: "molkkyEnd", won: false, bet: 10, pot: 0, quit: true, refund: true });
check(st.stats.money === 100 && st.minigames.molkky.won === 0, "a game whose host left gives the friend's stake back, and is no win");
st = sim();
m.applyMinigameCommand(st, { a: "molkkyStake", bet: 10 });
m.applyMinigameCommand(st, { a: "molkkyEnd", won: true, bet: 10, pot: 50 });
check(st.stats.money === 140, "a winner with two friends in takes all five stakes");
st = sim();
m.applyMinigameCommand(st, { a: "molkkyEnd", won: true, bet: 10, pot: 999 });
check(st.stats.money === 150, "the pot is capped at five stakes");

const fresh = { turn: 0, seats: seats.slice(0, 3).map(() => ({ score: 0, misses: 0, out: false })) };
const underWay = { turn: 1, seats: seats.slice(0, 3) };
check(
  m.givesUpPitch(5, fresh, { ...fresh, host: 2 }) && !m.givesUpPitch(2, fresh, { ...fresh, host: 5 }),
  "of two untouched games the higher id gives up the pitch",
);
check(m.givesUpPitch(2, fresh, { ...underWay, host: 5 }), "a new game gives way to one under way, whoever has the lower id");
check(!m.givesUpPitch(5, underWay, { ...fresh, host: 2 }), "a game under way is never given up");

const rejoin = new m.MolkkyFollow(() => me);
const roster = (out) => m.packSeats([...seats.slice(0, 3), { score: 4, misses: 0, out }]);
rejoin.onMsg(2, "open", open(2, 90, { seats: roster(false), f1: me }), 0);
check(rejoin.keepsMySeat(), "a host who comes back still has our seat");
rejoin.onMsg(2, "open", open(2, 90, { seats: roster(true), f1: me }), 1);
check(!rejoin.keepsMySeat(), "a seat we already left is not left again");
rejoin.onMsg(2, "open", open(2, 90), 2);
check(!rejoin.keepsMySeat(), "nor is one we never had");

const table = (over) => {
  const g = Object.create(m.Molkky.prototype);
  const commands = [];
  const said = [];
  Object.assign(g, {
    c: { commands, npcs: { say: (t) => said.push(t) }, world: { heightAt: () => 0 }, rig: {} },
    siteAt: { x: 0, z: 0, y: 0, dx: 1, dz: 0 },
    locals: [{ x: 0, z: 0 }],
    ui: { el: { classList: { remove: noop } } },
    stick: {},
    arcDots: {},
    ring: {},
    keys: new Set(),
    pins: [],
    resetPins: noop,
    share: null,
    pending: null,
    players: seats.map((q) => ({ ...q, name: "x" })),
    bet: 10,
    mySeat: 3,
    guest: true,
    phase: "fly",
    othersPlaying: false,
    ...over,
  });
  return { g, said, ends: () => commands.filter((q) => q.cmd?.a === "molkkyEnd").map((q) => q.cmd) };
};
const last = (winner) => ({ pins: [], seats, seat: 3, next: 3, winner, pts: 12 });
let tb = table({ pending: last(3) });
tb.g.hostGone();
check(tb.ends().length === 1 && tb.ends()[0].won && tb.ends()[0].pot === 40, "a winner whose screen is behind gets the pot when the host closes the game");
tb.g.hostGone();
check(tb.ends().length === 1 && tb.g.phase === "end", "and the host going away during the closing screen pays nothing more");
tb.g.othersPlaying = true;
tb.g.throwFrom = () => (tb.g.phase = "fly");
tb.g.remoteThrow(0, 0, 0.5, 0, 0);
tb.g.remoteResult(last(3));
tb.g.guestRoster({ friends: [0, 0], turn: 1, seats: seats.map(() => ({ score: 1, misses: 0, out: false })) }, []);
tb.g.hostGone();
check(
  tb.g.phase === "end" && tb.ends().length === 1 && tb.g.players[3].score === seats[3].score,
  "somebody's next game does not pull in a player still on the closing screen",
);
tb = table({ pending: last(0) });
tb.g.hostGone();
check(tb.ends().length === 1 && !tb.ends()[0].won && !tb.ends()[0].refund, "a loser whose screen is behind gets no refund");
tb = table({ pending: last(-1) });
tb.g.hostGone();
check(tb.ends().length === 1 && tb.ends()[0].refund && tb.g.phase === "idle", "a host leaving an unfinished game still refunds the friend");
tb = table({ guest: false, phase: "aim", mySeat: 0 });
tb.g.giveUpPitch();
check(tb.ends().length === 1 && tb.ends()[0].refund && tb.g.phase === "idle", "giving up the pitch returns the stake");
tb = table({ guest: false, phase: "pick" });
tb.g.othersGame(true, true);
check(tb.g.phase === "idle" && tb.said.length === 1 && !tb.ends().length, "somebody else's game closes the stake choice, and Kaija says why");

const handles = {};
const sent = [];
const calls = [];
const remotes = new Map([
  [2, { nick: "Two", cur: { x: 0, z: 0, interior: "" } }],
  [9, { nick: "Nine", cur: { x: 0, z: 0, interior: "" } }],
]);
handles.net = { client: { isOnline: true }, selfId: 5, remotes: { map: remotes }, sendQuest: (...q) => (sent.push(q), true), ...questNet() };
const mine = { ...fresh, bet: 10, friends: [0, 0] };
const game = {
  site: { x: 0, z: 0 },
  hosting: true,
  guest: false,
  active: true,
  phase: "aim",
  seatsNow: () => mine,
  pinsNow: () => [],
  giveUpPitch: () => calls.push("giveUp"),
  othersGame: noop,
  hostGone: noop,
};
handles.minigames = { whenLoaded: (fn) => fn(game, {}) };
let frame = noop;
m.shareFeature.mount({
  get: (k) => handles[k],
  state: () => ({ player: { x: 0, z: 0, mode: "walk" }, stats: { money: 100 } }),
  onFrame: (_at, fn) => (frame = fn),
  onDispose: noop,
  debug: noop,
});
const zero = m.packSeats(fresh.seats);
handles.net.hearQuest(9, "Nine", "open", "molkky", open(9, 1, { seats: zero }));
check(!calls.length, "a host keeps the pitch against a higher id's untouched game");
handles.net.hearQuest(9, "Nine", "leave", "molkky", [9, 1]);
handles.net.hearQuest(2, "Two", "open", "molkky", open(2, 1, { seats: zero }));
check(calls.join() === "giveUp", "and gives it up to a lower id's");
Object.assign(game, { hosting: false, active: false, phase: "idle" });
sent.length = 0;
const kept = m.packSeats([...fresh.seats, { score: 0, misses: 0, out: false }]);
handles.net.hearQuest(2, "Two", "open", "molkky", open(2, 1, { seats: kept, f1: 5 }));
check(JSON.stringify(sent) === JSON.stringify([["leave", "molkky", [2, 1]]]), "someone with a seat in a game they do not play tells the host they are gone");

{
  const clock = performance.now;
  const wall = Date.now;
  let t = 1e6;
  let slept = 0;
  performance.now = () => t;
  Date.now = () => t + slept;
  let gone = 0;
  const turns = [];
  const { net } = handles;
  net.resumed = true;
  net.sendQuest = (...q) => !!sent.push(q);
  Object.assign(game, {
    hosting: false,
    guest: true,
    active: true,
    phase: "aim",
    hostGone: () => gone++,
    remoteResult: noop,
    guestRoster: (_g, _n, again) => turns.push(again),
  });
  const me = (score, misses) => ({ seats: m.packSeats([...fresh.seats, { score, misses, out: false }]), turn: 3, f1: 5 });
  const hostSays = (extra) => net.hearQuest(2, "Two", "open", "molkky", open(2, 1, extra));
  const drop = (secs) => {
    Object.assign(net, { selfId: 0 });
    net.client.isOnline = false;
    frame();
    t += secs * 1000;
    frame();
  };
  const back = (id = 5, resumed = true) => {
    Object.assign(net, { selfId: id, resumed });
    net.client.isOnline = true;
    frame();
  };
  const marks = () => sent.splice(0).filter((q) => q[0] === "mark");
  const start = () => {
    gone = 0;
    game.phase = "aim";
    net.hearQuest(2, "Two", "leave", "molkky", [2, 1]);
    gone = 0;
    back();
    hostSays(me(12, 0));
    marks();
  };
  const throwOne = () => {
    game.share.threw(3, 0.1, 0.5, { x: 1, z: 1 });
    game.phase = "wait";
  };

  start();
  drop(20);
  check(!gone, "a friend whose connection is away for 20 s stays in the game");
  throwOne();
  check(!marks().length, "a throw made meanwhile cannot be sent yet");
  back();
  t += 9000;
  frame();
  check(!gone, "the host then has a while to be heard again");
  hostSays(me(12, 0));
  const again = marks();
  check(again.length === 1 && again[0][2][2] === 3, "the host still waits for the throw, so it is sent");
  t += 3000;
  hostSays(me(12, 0));
  check(!marks().length, "but not with every word from the host");
  t += 6000;
  hostSays(me(12, 0));
  check(marks().length === 1, "until it is answered it is tried again, since the room may have refused it");
  net.hearQuest(2, "Two", "done", "molkky", [2, 1, 3, ...m.packPins([]), me(15, 0).seats, m.resultCode(0, -1), 3]);
  t += 9000;
  hostSays({ ...me(15, 0), turn: 0 });
  check(!marks().length, "after its result it is not");

  start();
  throwOne();
  marks();
  drop(20);
  back();
  turns.length = 0;
  hostSays(me(12, 1));
  hostSays(me(12, 1));
  check(!marks().length && turns.join() === "true,false", "a friend who missed a whole round gets a new turn, once");

  start();
  throwOne();
  marks();
  t += 1000;
  drop(2);
  back();
  hostSays(me(12, 0));
  check(marks().length === 1, "a throw from just before the drop is sent as soon as the host is heard again");

  start();
  throwOne();
  marks();
  turns.length = 0;
  hostSays({ ...me(12, 3), seats: m.packSeats([...fresh.seats, { score: 12, misses: 3, out: true }]) });
  check(turns.join() === "false", "a throw that put them out gives no new turn");

  start();
  drop(26);
  check(gone === 1, "away for too long, they get their stake back");
  start();
  drop(5);
  back(8);
  check(gone === 1, "so do they when they come back under another id, which the host does not know");
  start();
  drop(5);
  back(5, false);
  check(gone === 1, "or as somebody new");
  start();
  drop(0);
  slept += 60_000;
  frame();
  check(gone === 1, "time a phone spent asleep counts");
  back();
  performance.now = clock;
  Date.now = wall;
}
{
  const g = Object.create(m.Molkky.prototype);
  let begun = 0;
  Object.assign(g, { guest: true, mySeat: 3, turn: 3, phase: "wait", players: [{}, {}, {}, {}], beginTurn: () => begun++ });
  const heard = { turn: 3, friends: [5, 0], seats: seats.map(() => ({ score: 5, misses: 0, out: false })) };
  g.guestRoster(heard, []);
  check(!begun, "a friend waiting for their own throw's result does not throw again");
  g.guestRoster(heard, [], true);
  check(begun === 1, "but does when the result was missed and it is their turn anew");
  const wonBy = (seat) => ({ ...heard, seats: heard.seats.map((q, i) => (i === seat ? { ...q, score: 50 } : q)) });
  let t = table({ phase: "wait", turn: 3 });
  t.g.guestRoster(wonBy(3), [], true);
  t.g.hostGone();
  check(t.ends().length === 1 && t.ends()[0].won && t.ends()[0].pot === 40, "a friend who missed the news of their own win gets the pot, once");
  t = table({ phase: "wait", turn: 3 });
  t.g.guestRoster(wonBy(1), []);
  t.g.hostGone();
  check(t.ends().length === 1 && !t.ends()[0].won && !t.ends()[0].refund, "and one who missed somebody else's has lost");
}

{
  const clock = performance.now;
  let t = 5e6;
  performance.now = () => t;
  const { net } = handles;
  Object.assign(net, { selfId: 5, resumed: true });
  net.client.isOnline = true;
  net.sendQuest = (...q) => !!sent.push(q);
  net.hearQuest(2, "Two", "leave", "molkky", [2, 1]);
  remotes.set(7, { nick: "Seven", cur: { x: 0, z: 0, interior: "" } });
  const run = (secs) => {
    for (let i = 0; i < secs * 2; i++) {
      t += 500;
      frame();
    }
  };
  const ops = (r) => sent.splice(0).filter((q) => ["done", "leave"].includes(q[0]) && q[2][1] === r);
  const host = (friends) => {
    Object.assign(game, { hosting: true, guest: false, active: true, phase: "aim", addFriend: noop, friendGone: noop });
    game.seatsNow = () => ({ ...mine, friends });
    game.share.ended();
    sent.length = 0;
    frame();
    run(4);
    return sent.splice(0).find((q) => q[0] === "open")[2][1];
  };
  const close = () => {
    game.share.ended();
    game.hosting = false;
  };

  const first = host([7, 0]);
  game.share.resolved(3, 3, 3, 12);
  close();
  const said = ops(first);
  check(said.map((q) => q[0]).join() === "done,leave", "the end of a game is told as it happens");
  run(12);
  check(
    ops(first)
      .map((q) => JSON.stringify(q))
      .join() === [...said, ...said].map((q) => JSON.stringify(q)).join(),
    "and again every five seconds, for a friend who lost the connection",
  );
  const second = host([7, 0]);
  run(4);
  check(second !== first && ops(first).length >= 2, "also while the next game is on");
  run(20);
  ops(first);
  run(20);
  check(!ops(first).length, "but not for ever");
  close();

  const going = host([7, 0]);
  game.share.resolved(0, 1, -1, 4);
  ops(going);
  run(12);
  check(!ops(going).length, "a throw in the middle of a game is told once");
  close();

  const alone = host([0, 0]);
  game.share.resolved(0, 0, 0, 12);
  close();
  ops(alone);
  run(12);
  check(!ops(alone).length, "a game without friends is not told again");

  const pot = (label, want, ...msgs) => {
    const r = host([0, 0]);
    for (const [op, wait = 0] of msgs) {
      if (op === "join") net.hearQuest(7, "Seven", op, "molkky", [5, r]);
      game.seatsNow = () => ({ ...mine, friends: [7, 0] });
      if (op === "leave") net.hearQuest(7, "Seven", op, "molkky", [5, r]);
      t += wait * 1000;
    }
    check(game.share.staked(7) === want, label);
    close();
  };
  pot("a friend in the game has a stake in the pot", true, ["join", 5]);
  pot("one who quits leaves it there", true, ["join", 5], ["leave"]);
  pot("also one who quits right after joining", true, ["join"], ["leave"]);
  pot("one who got it back takes it out", false, ["join", 5], ["join"], ["leave"]);
  pot("which a second goodbye does not change", false, ["join", 5], ["join"], ["leave", 5], ["leave"]);
  pot("in the next game they have a new one", true, ["join", 5]);
  remotes.delete(7);
  check(!game.share.staked(7), "one who is gone from the room counts as having it back");
  remotes.set(7, { nick: "Seven", cur: { x: 0, z: 0, interior: "" } });
  const quit = host([7, 0]);
  net.hearQuest(7, "Seven", "leave", "molkky", [5, quit]);
  remotes.delete(7);
  check(game.share.staked(7), "but not one who quit before going");
  close();
  performance.now = clock;
}
{
  const five = (over = {}) => {
    const t = table({ phase: "wait", share: { staked: (id) => id !== 7, ended: noop, resolved: noop }, ...over });
    t.g.players = [0, 0, 0, 5, 7].map((friend) => ({ name: "x", score: 5, misses: 0, out: false, friend }));
    return t;
  };
  const result = (winner, out = []) => ({
    pins: [],
    seats: m.unpackSeats(m.packSeats([0, 1, 2, 3, 4].map((i) => ({ score: 5, misses: 0, out: out.includes(i) })))),
    seat: 0,
    next: 3,
    winner,
    pts: 0,
  });
  let t = five();
  t.g.remoteResult(result(3, [0, 1, 2, 4]));
  t.g.hostGone();
  check(
    t.ends().length === 1 && t.ends()[0].won && t.ends()[0].pot === 40,
    "the last one standing hears of the win late and gets the pot, without the stake a friend took back",
  );
  t = five();
  t.g.remoteResult(result(1));
  t.g.hostGone();
  check(t.ends().length === 1 && !t.ends()[0].won && !t.ends()[0].refund, "a friend who lost while away has lost the stake");
}

{
  const perf = performance.now;
  const wall = Date.now;
  let t = 9e6;
  performance.now = Date.now = () => t;
  const nobody = { classList: { add: noop, remove: noop } };
  const evening = (lastMoney = 100) => {
    const all = [];
    const seen = [];
    const player = (id) => {
      const p = { id, nick: `P${id}`, on: true, goneAt: Infinity, money: 100, frame: noop };
      const { g } = table({ guest: false, phase: "idle", players: [], bet: 0, localSays: noop, stand: noop, powerFor: () => 0.5 });
      g.ui = { el: nobody, cv: { style: {} } };
      g.locals = [{ name: "Kaija" }, { name: "Pentti" }];
      g.c.commands = { push: (c) => c.cmd && m.applyMinigameCommand(p.state, c.cmd) };
      g.c.getState = () => p.state;
      g.setPins = noop;
      p.state = { stats: { money: 100, fun: 0 } };
      p.g = g;
      p.net = {
        client: { isOnline: true },
        selfId: id,
        resumed: true,
        remotes: { map: new Map() },
        ...questNet(),
        sendQuest: (op, qid, data) => {
          if (!p.on) return false;
          if (!m.validMinigame(qid, op, data, p.id, [0, 0, 0])) throw new Error(`refused ${op} ${data}`);
          seen.push([p.id, op, ...data]);
          for (const q of all) if (q.on) q.net.hearQuest(p.id, p.nick, op, qid, [...data]);
          return true;
        },
      };
      const parts = { net: p.net, minigames: { whenLoaded: (fn) => fn(g, { share: null }) } };
      m.shareFeature.mount({
        get: (k) => parts[k],
        state: () => ({ ...p.state, player: { x: 0, z: 0, mode: "walk" } }),
        onFrame: (_at, fn) => (p.frame = fn),
        onDispose: noop,
        debug: (_n, o) => (p.link = o.link),
      });
      all.push(p);
      return p;
    };
    const run = (secs) => {
      for (let i = 0; i < secs * 2; i++) {
        t += 500;
        for (const p of all) {
          p.net.remotes.map.clear();
          for (const q of all) if (q !== p && (q.on || t - q.goneAt < 30_000)) p.net.remotes.map.set(q.id, { nick: q.nick, cur: { x: 0, z: 0, interior: "" } });
          p.frame();
          if (p.g.phase === "settle" && (p.g.waitT -= 0.5) <= 0) p.g.phase = p.g.guest ? "wait" : "aim";
          if (p.g.phase === "end" && (p.g.waitT -= 0.5) <= 0) p.g.close();
        }
      }
    };
    const drop = (p) => {
      p.on = p.net.client.isOnline = false;
      p.goneAt = t;
      p.net.selfId = 0;
    };
    const back = (p) => {
      p.on = p.net.client.isOnline = true;
      p.net.selfId = p.id;
    };
    const [h, a, b] = [player(1), player(2), player(3)];
    h.g.start(10);
    run(5);
    for (const p of [a, b]) {
      p.link().join({ ...p.state, player: { x: 0, z: 0, mode: "walk" } });
      if (p === b && lastMoney < 100) b.state.stats.money = lastMoney;
      run(4);
    }
    const win = (seat) => {
      h.g.players[seat].score = 50;
      h.g.turn = seat;
      h.g.finish(seat, seat, 10);
    };
    const money = () => [h, a, b].map((p) => p.state.stats.money).join();
    return { h, a, b, run, drop, back, win, money, seen };
  };
  const check3 = (label, want, play) => {
    const e = evening();
    if (e.money() !== "90,90,90") return check(false, `${label}: everyone pays the stake (${e.money()})`);
    play(e);
    e.run(45);
    check(e.money() === want, `${label} (host, friends: ${e.money()})`);
  };
  check3("a friend wins and is paid once, however often the result is told", "90,140,90", ({ win }) => win(3));
  for (const away of [2, 12, 22])
    check3(`a friend away for ${away} s as they win gets the pot`, "90,140,90", ({ a, drop, back, run, win }) => {
      drop(a);
      win(3);
      run(away);
      back(a);
    });
  check3("a friend away as they lose has lost the stake", "140,90,90", ({ a, drop, back, run, win }) => {
    drop(a);
    win(0);
    run(10);
    back(a);
  });
  for (const [who, seat, want] of [
    ["the host", 0, "130,90,100"],
    ["another friend", 3, "90,130,100"],
  ]) {
    check3(`${who} wins without the stake a friend took back`, want, ({ h, b, drop, back, run, win }) => {
      drop(b);
      run(27);
      h.g.friendGone(4);
      back(b);
      run(6);
      win(seat);
    });
    check3(`${who} wins while that friend is still away`, want, ({ b, drop, run, win }) => {
      drop(b);
      run(32);
      win(seat);
    });
    check3(`${who} wins the stake of a friend who quit`, seat ? "90,140,90" : "140,90,90", ({ b, run, win }) => {
      b.g.quit();
      run(6);
      win(seat);
    });
    check3(`${who} wins the stake of a friend who quit while away`, seat ? "90,140,90" : "140,90,90", ({ b, drop, back, run, win }) => {
      drop(b);
      run(2);
      b.g.quit();
      run(3);
      back(b);
      run(6);
      win(seat);
    });
  }
  check3("a host who wins after the friends gave up on them gets no stakes of theirs", "120,100,100", ({ h, drop, back, run, win }) => {
    drop(h);
    run(13);
    win(0);
    run(2);
    back(h);
  });
  for (const [away, seat, want, what] of [
    [5, 0, "140,90,90", "a host back under another number after 5 s goes on with the game and wins the pot"],
    [5, 3, "90,140,90", "and so does a friend"],
    [16, 0, "120,100,100", "after 16 s the friends have their stakes back and the pot holds none of them"],
  ])
    check3(what, want, ({ h, drop, back, run, win }) => {
      drop(h);
      run(away);
      h.id = 4;
      back(h);
      run(6);
      win(seat);
    });
  check3("a friend who wins while the host is away is paid when the host comes back under another number", "90,140,90", ({ h, drop, back, run, win }) => {
    drop(h);
    win(3);
    run(5);
    h.id = 4;
    back(h);
  });
  check3("a friend who quit stays a loser when the host comes back under another number", "90,140,90", ({ h, b, drop, back, run, win }) => {
    b.g.quit();
    run(4);
    drop(h);
    run(5);
    h.id = 4;
    back(h);
    drop(b);
    b.goneAt = -Infinity;
    run(6);
    win(3);
  });
  check3("a friend away as another one quits and closes the page still wins that stake", "90,140,90", ({ a, b, drop, back, run, win }) => {
    drop(a);
    run(2);
    b.g.quit();
    run(1);
    drop(b);
    b.goneAt = -Infinity;
    run(2);
    back(a);
    run(4);
    win(3);
  });
  check3("a friend who lost the connection before the winner did has the stake back", "90,130,100", ({ h, a, b, drop, back, run, win }) => {
    drop(b);
    run(38);
    drop(a);
    run(2);
    h.g.friendGone(4);
    run(2);
    back(a);
    run(4);
    win(3);
  });
  check3("so has one put out while the winner is there, also after an earlier short drop", "90,130,100", ({ h, a, b, drop, back, run, win }) => {
    drop(a);
    run(2);
    back(a);
    run(6);
    drop(b);
    run(20);
    h.g.friendGone(4);
    run(12);
    win(3);
  });
  check3("and one put out by a third miss who is lost later", "90,130,100", ({ h, a, b, drop, back, run, win }) => {
    h.g.players[4].misses = 2;
    run(4);
    drop(a);
    Object.assign(h.g.players[4], { misses: 3, out: true });
    run(2);
    back(a);
    run(4);
    drop(b);
    run(35);
    win(3);
  });
  check3("a throw told just before the host drops counts as having heard the host", "140,90,90", ({ h, drop, back, run, win, seen }) => {
    const opens = () => seen.filter((q) => q[1] === "open").length;
    const had = opens();
    while (opens() === had) run(0.5);
    run(2.5);
    h.g.share.resolved(0, 0, -1, 4);
    drop(h);
    run(10);
    win(0);
    run(0.5);
    back(h);
  });
  {
    const e = evening();
    e.a.net.hearQuest(9, "Stranger", "leave", "molkky", [9, e.a.link().follow.game.run]);
    check(e.a.link().follow.game?.host === 1, "a stranger cannot pass for a host who is back under another number");
    e.h.g.players[0].score = 5;
    e.b.g.quit();
    e.run(4);
    e.drop(e.b);
    e.b.goneAt = -Infinity;
    e.h.net.remotes.map.set(8, { nick: "Rival", cur: { x: 0, z: 0, interior: "" } });
    e.h.net.hearQuest(8, "Rival", "open", "molkky", open(8, 5, { turn: 1 }));
    e.run(1);
    e.win(0);
    e.run(45);
    check(e.money() === "140,90,90", `a rival game on the pitch does not make the host forget who quit (${e.money()})`);
  }
  check3("a host away for a moment as the game ends still tells the friends", "90,140,90", ({ h, drop, back, run, win }) => {
    drop(h);
    win(3);
    run(5);
    back(h);
  });
  const poor = evening(5);
  poor.win(0);
  poor.run(45);
  check(poor.money() === "130,90,5", `one who could not pay when the seat came has no stake in the pot (${poor.money()})`);
  const e = evening();
  e.h.g.finish(0, 0, 10);
  e.run(5);
  const [, , run1] = e.seen.find((q) => q[1] === "done");
  e.h.g.start(10);
  e.run(3);
  e.a.link().join({ ...e.a.state, player: { x: 0, z: 0, mode: "walk" } });
  e.run(8);
  check(
    e.seen.filter((q) => q[1] === "done" && q[2] === run1).length > 1 && e.a.g.guest && e.a.g.phase !== "end",
    "the old result told again does not end a friend's next game",
  );
  performance.now = perf;
  Date.now = wall;
}

{
  const lies = new m.MolkkyFollow(() => me);
  const two = [{ score: 40, misses: 0, out: false }, ...seats.slice(1, 3)];
  lies.onMsg(2, "open", open(2, 7, { seats: m.packSeats(two) }), 0);
  const says = (s, winner, pts = 5) => lies.onMsg(2, "done", [2, 7, 0, a, b, m.packSeats(s), m.resultCode(1, winner), pts], 1);
  check(says(two, 0) === null, "nobody wins without fifty points");
  check(says([...two, two[0]], -1) === null, "a result cannot add a seat");
  check(says(two, -1, 900) === null, "nor score more than the pins give");
  check(says([{ ...two[0], score: 50 }, ...two.slice(1)], 0)?.winner === 0, "fifty points win");
  check(says([two[0], ...two.slice(1).map((q) => ({ ...q, out: true }))], 0)?.winner === 0, "and so does the last one left");
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall minigame share checks passed");
