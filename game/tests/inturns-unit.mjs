import assert from "node:assert/strict";
import { crowdScript } from "./e2e/helpers/crowd.mjs";
import { combineRounds, measureInTurns, turnOrder } from "./e2e/helpers/inTurns.mjs";

const wobble = (n) => 1 + 0.2 * Math.sin(n * 12.9898);
const turn = (ms) => ({ ms, calls: 6000, triangles: 1e6 });
/** Pairs of turns where the machine is `drift` slower each turn and `after` really costs `factor` times as much. */
const round = (factor, { pairs = 90, drift = 0, first = 1 } = {}) => {
  let slow = 1;
  return Array.from({ length: pairs }, (_, n) => {
    const pair = {};
    for (const side of turnOrder(n)) {
      slow += drift;
      pair[side] = turn(100 * slow * wobble(n * 2 + (side === "after" ? 1 : 0)) * (side === "after" ? factor * first : 1));
    }
    return pair;
  });
};

const same = combineRounds([round(1), round(1)]);
assert.equal(same.verdict, "no difference this can tell");
assert.ok(same.range[0] < 0 && same.range[1] > 0, `equal sides have 0 inside the range (${same.range})`);
assert.equal(same.framesEach, 1800);
assert.equal(same.after.calls, 600);

const slower = combineRounds([round(1.12), round(1.12)]);
assert.ok(slower.changePct > 10 && slower.changePct < 14 && slower.verdict === "after is slower", JSON.stringify(slower));
assert.equal(combineRounds([round(0.88), round(0.88)]).verdict, "after is faster");
assert.equal(combineRounds([round(1.12), round(1.12)]).range.join(), slower.range.join(), "one measurement gives one answer");

assert.match(combineRounds([round(1.12, { pairs: 10 }), round(1.12, { pairs: 10 })]).verdict, /^too few turns/);

const warming = combineRounds([round(1, { pairs: 20, drift: 0.1 }), round(1, { pairs: 20, drift: 0.1 })]);
assert.ok(Math.abs(warming.changePct) < 1.5, `a machine that gets slower all the time blames neither side (${warming.changePct})`);

/** Every pair the same, but for `noise` percent up and down by turns. */
const plain = (factor, { pairs = 90, noise = 0 } = {}) =>
  Array.from({ length: pairs }, (_, n) => ({ after: turn(100 * factor * (1 + (n % 2 ? noise : -noise) / 100)), before: turn(100) }));
const NONE = "no difference this can tell";
const verdict = (...rounds) => combineRounds(rounds).verdict;
assert.equal(verdict(plain(1.01), plain(1.01)), NONE, "one percent is too little, however steady");
assert.equal(verdict(plain(1.025), plain(1.025)), "after is slower", "a steady 2.5 percent is seen");
assert.equal(verdict(plain(1.03, { noise: 40 }), plain(1.03, { noise: 40 })), NONE, "three percent drowns in wild turns");
assert.equal(verdict(plain(0.96), plain(1.09)), NONE, "rounds that contradict each other tell nothing");
assert.match(verdict(plain(1.12, { pairs: 59 }), plain(1.12, { pairs: 60 })), /^too few turns/);
assert.equal(verdict(plain(1.12, { pairs: 60 }), plain(1.12, { pairs: 60 })), "after is slower");

const turnsOf = [];
const fakePage = (ms) => ({
  context: () => ({ newCDPSession: async () => ({ send: async () => {}, detach: async () => {} }) }),
  evaluate: async (_fn, arg) => {
    if (!arg?.frames) return;
    turnsOf.push(arg);
    return turn(ms(arg, turnsOf.length));
  },
});
const two = await measureInTurns({ after: fakePage((_, n) => (n > 120 ? 7 : 1000)), before: fakePage(() => 5) }, { pairs: 4 });
assert.deepEqual(
  two.map(({ after, before }) => [after.ms, before.ms]),
  Array.from({ length: 4 }, () => [7, 5]),
  "each page's time lands on its own side, and the turns of the warm-up are left out",
);
const only = fakePage(({ name, on }) => (name === "__new" && on ? 7 : 5));
const switched = await measureInTurns({ after: only, before: only }, { pairs: 4, name: "__new" });
assert.ok(
  switched.every(({ after, before }) => after.ms === 7 && before.ms === 5),
  "the switch is on in the turns of `after`",
);

const lead = combineRounds([round(1, { first: 0.96 }), round(1, { first: 1 / 0.96 })]);
assert.ok(Math.abs(lead.changePct) < 1, `the lead of the page opened first cancels out over two rounds (${lead.changePct})`);
assert.ok(lead.perRoundPct[0] < -3 && lead.perRoundPct[1] > 3, "and shows in the rounds");

const script = crowdScript({ count: 39, seconds: 3 });
assert.deepEqual(crowdScript({ count: 39, seconds: 3 }), script, "the crowd walks the same way every time");
assert.equal(script.welcome.players.length, 39);
assert.ok(
  script.welcome.players.every((p) => p.id !== script.welcome.id),
  "nobody has the player's own number",
);
assert.equal(script.batches.length, 30);
const xOf = (batch) => batch.find(([id]) => id === script.welcome.players[0].id)[2];
assert.notEqual(xOf(script.batches[0]), xOf(script.batches.at(-1)), "they move");
assert.throws(() => crowdScript({ count: 40, seconds: 1 }), /from 1 to 39/);
console.log("PASS two sides measured by turns");
