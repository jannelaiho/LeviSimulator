import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
    export { InteriorSystem } from "./src/interiors/index.ts";
    export { SharedSeat } from "./src/player/sharedSeat.ts";
    export { initSitting, sharedSeatGivesWay } from "./src/player/sit.ts";
    export { F } from "./src/net/protocol.ts";`,
});
const { F, InteriorSystem, SharedSeat, initSitting, sharedSeatGivesWay } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const STEP_S = 0.1;
/** Seconds until `gives` first says yes, or null when it never does in ten seconds. */
const upAfter = (gives) => {
  for (let t = 0; t <= 10; t += STEP_S) if (gives(t)) return t;
  return null;
};

{
  const high = new SharedSeat();
  const low = new SharedSeat();
  const tHigh = upAfter((t) => high.givesWay(t, 7, 3));
  ok(tHigh !== null && tHigh > 0.3 && tHigh < 1.2, `the higher id gets up within about a second (${tHigh?.toFixed(1)} s)`);
  const tLow = upAfter((t) => (t < tHigh + 0.5 ? low.givesWay(t, 3, 7) : low.givesWay(t, 3, -1)));
  ok(tLow === null, "the lower id keeps the seat once the friend has got up");
  const old = new SharedSeat();
  const tOld = upAfter((t) => old.givesWay(t, 3, 7));
  ok(tOld !== null && tOld > 3 && tOld < 6, `the lower id gets up when the friend stays, as an older version does (${tOld?.toFixed(1)} s)`);

  const passing = new SharedSeat();
  ok(
    !passing.givesWay(0, 7, 3) && !passing.givesWay(0.3, 7, -1) && !passing.givesWay(5, 7, 3),
    "a friend who was leaving the seat does not count against a later one",
  );
  const two = new SharedSeat();
  two.givesWay(0, 7, 3);
  ok(!two.givesWay(0.5, 7, 5) && two.givesWay(1.2, 7, 5), "another friend in the seat is waited for from the start");
}

const SEATS = [
  { x: 0, z: 0, yaw: 0, type: "chair" },
  { x: 1, z: 0, yaw: 0, type: "chair" },
  { x: 3, z: 0, yaw: 0, type: "bed" },
];
/** One player's game in a room: the real seat bookkeeping, told about the friend twice a second as in play. */
function roomPlayer(selfId, seat) {
  const state = { interior: { id: "v1", x: SEATS[seat].x, z: SEATS[seat].z, seat } };
  const friends = [];
  const room = Object.create(InteriorSystem.prototype, {
    cur: { value: "v1" },
    life: { value: { playerSeats: new Set(), players: 0 } },
    remotes: { value: () => friends },
    selfId: { value: () => selfId },
    sharedSeat: { value: new SharedSeat() },
    o: {
      value: {
        hooks: {
          push: (c) => {
            if (c.type === "sit") state.interior.seat = c.seat;
          },
        },
      },
    },
    t: { value: 0, writable: true },
  });
  return {
    state,
    wire: () => ({ id: selfId, cur: { interior: "v1", x: SEATS[seat].x, z: SEATS[seat].z, flags: state.interior.seat >= 0 ? F.seated : 0 } }),
    step(t, others) {
      friends.length = 0;
      friends.push(...others);
      room.t = t;
      room.syncPlayers(state, { seats: SEATS });
    },
  };
}
const LAG_S = 0.2;
/** Both sit down at once and each hears of the other a moment late. */
function together(seatA, seatB, seconds = 8) {
  const a = roomPlayer(1, seatA);
  const b = roomPlayer(2, seatB);
  const told = [];
  for (let t = 0; t <= seconds; t += 0.5) {
    told.push({ t: t + LAG_S, a: a.wire(), b: b.wire() });
    const heard = told.findLast((m) => m.t <= t);
    if (heard) {
      a.step(t, [heard.b]);
      b.step(t, [heard.a]);
    }
  }
  return [a.state.interior.seat, b.state.interior.seat];
}
{
  const [a, b] = together(0, 0);
  ok(a === 0 && b === -1, `two friends who took one chair in the same moment: the lower id sits, the other stands (${a}, ${b})`);
  const [c, d] = together(0, 1);
  ok(c === 0 && d === 1, "friends on chairs side by side both stay seated");
  const [e, f] = together(2, 2);
  ok(e === 2 && f === 2, "a bed is left to its own rules");

  const alone = roomPlayer(1, 0);
  const stays = { id: 2, cur: { interior: "v1", x: 0, z: 0, flags: F.seated } };
  for (let t = 0; t <= 8; t += 0.5) alone.step(t, [stays]);
  ok(alone.state.interior.seat === -1, "beside a friend who never gets up, the lower id stands up in the end");
  const unseen = roomPlayer(2, 0);
  for (let t = 0; t <= 8; t += 0.5) unseen.step(t, [{ id: 1, muted: true, cur: { interior: "v1", x: 0, z: 0, flags: F.seated } }]);
  ok(unseen.state.interior.seat === 0, "a muted friend, who is not drawn, makes nobody get up");
  const elsewhere = roomPlayer(2, 0);
  for (let t = 0; t <= 8; t += 0.5) elsewhere.step(t, [{ id: 1, cur: { interior: "v2", x: 0, z: 0, flags: F.seated } }]);
  ok(elsewhere.state.interior.seat === 0, "a friend seated in another room does not count");
}

{
  const friends = [];
  const state = { player: { mode: "walk", bench: { x: 10, z: 20, key: "b1:0" } }, interior: null };
  initSitting({ world: {}, getState: () => state, remotes: () => friends, selfId: () => 5 });
  const friend = (id, over = {}) => ({ id, visible: true, cur: { x: 10, z: 20, mode: "walk", flags: F.seated, interior: "", ...over } });
  const after = (list, from = 0) => {
    friends.length = 0;
    friends.push(...list);
    return upAfter((t) => sharedSeatGivesWay(state, from + t));
  };
  ok(after([]) === null, "outdoors: alone on a bench, nobody gets up");
  ok(after([friend(2, { x: 10.6 })], 100) === null, "outdoors: a friend on the next place of the bench is no reason to get up");
  ok(after([friend(2, { flags: 0 })], 200) === null, "outdoors: a friend standing at the seat is no reason either");
  ok(after([friend(2, { interior: "v1" })], 300) === null, "outdoors: nor one seated in a room");
  ok(after([{ ...friend(2), muted: true }], 350) === null, "outdoors: nor a muted one");
  const t = after([friend(2)], 400);
  ok(t !== null && t < 1.2, `outdoors: a friend with a lower id in the same place: get up (${t?.toFixed(1)} s)`);
  after([], 500);
  const tLow = after([friend(9)], 600);
  ok(tLow !== null && tLow > 3, `outdoors: one with a higher id is given a few seconds to get up first (${tLow?.toFixed(1)} s)`);
  after([], 700);
  state.player.bench = null;
  ok(after([friend(2)], 800) === null, "outdoors: standing, there is nothing to give up");
}

if (bad) {
  console.log(`\n${bad} FAILED`);
  process.exit(1);
}
console.log("\nAll shared seat checks passed");
