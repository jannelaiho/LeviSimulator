import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { ActionKeys, available, debugAction, PEOPLE, promptFor, registerAction, HOLD_S, theftIsMeant } from "./src/player/actions.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const code = `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`;
const { ActionKeys, available, debugAction, PEOPLE, promptFor, registerAction, HOLD_S, theftIsMeant } = await import(code);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const state = {
  player: { x: 0, z: 0, yaw: 0, mode: "walk" },
  interior: null,
  blackout: false,
};
const log = [];
const e = registerAction({
  id: "test:e",
  priority: 100,
  label: () => "Interact",
  holdLabel: () => "Hold interact",
  run: () => void log.push("E tap"),
  hold: () => void log.push("E hold"),
});
const q = registerAction({
  id: "test:q",
  key: "Q",
  priority: 100,
  label: () => "Personal action",
  run: () => void log.push("Q"),
});
const keys = new ActionKeys([]);
/** A punch ends the pause after another action, so the next check starts afresh. */
const punch = () => {
  state.brawl = { swing: {} };
  available("E", state);
  state.brawl = undefined;
};

try {
  ok(
    available("E", state).some(({ a }) => a.id === "test:e"),
    "registered E actions are available on foot",
  );
  ok(
    available("Q", state).some(({ a }) => a.id === "test:q"),
    "registered Q actions are available on foot",
  );

  state.player.clm = { k: 7 };
  ok(available("E", state).length === 0 && available("Q", state).length === 0, "a wall ladder blocks every registered E and Q action");
  ok(promptFor("E", state) === "" && promptFor("Q", state) === "", "a wall ladder clears action prompts immediately");
  ok(!keys.press("E", state) && !keys.press("Q", state) && log.length === 0, "ladder key presses run no registered action");

  state.player.clm = { k: 2 };
  ok(available("E", state).length === 1 && available("Q", state).length === 1, "other climb acts keep their existing action behavior");
  state.player.clm = null;

  keys.press("E", state, 10);
  state.player.clm = { k: 7 };
  keys.tick(state, 10 + HOLD_S + 0.1);
  keys.release("E", state);
  ok(log.length === 0, "starting a ladder climb cancels a pending action hold");
  state.player.clm = null;

  let busy = true;
  const blocker = registerAction({
    id: "test:blocker",
    priority: 200,
    blocks: true,
    label: () => (busy ? "" : null),
    run: () => void log.push("blocker"),
  });
  try {
    const list = available("E", state);
    ok(list.length === 1 && list[0].a.id === "test:blocker", "a blocking action hides every lower-priority action on its key");
    ok(
      available("Q", state).some(({ a }) => a.id === "test:q"),
      "a blocking action leaves the other key alone",
    );
    ok(promptFor("E", state) === "", "a silent blocking action shows no E prompt");
    keys.press("E", state, 20);
    keys.release("E", state);
    ok(log.join() === "blocker", "E runs the blocking action, not the one beneath it");
    busy = false;
    log.length = 0;
    ok(
      available("E", state).some(({ a }) => a.id === "test:e"),
      "an unavailable blocking action hides nothing",
    );
  } finally {
    blocker();
  }

  let winding = true;
  const wind = registerAction({
    id: "test:wind",
    key: "C",
    priority: 100,
    label: () => "Wind up",
    run: () => void log.push("tap"),
    hold: () => void log.push("wind"),
    release: () => void log.push("let go"),
    latches: () => winding,
  });
  const stash = registerAction({
    id: "test:stash",
    key: "Q",
    priority: 300,
    label: () => "Stash",
    run: () => void log.push("stash tap"),
    hold: () => void log.push("stash"),
    release: () => void log.push("stash release"),
    latches: () => false,
  });
  try {
    const latch = new ActionKeys([]);
    log.length = 0;
    latch.press("C", state, 20);
    latch.tick(state, 20 + HOLD_S + 0.1);
    latch.release("C", state);
    ok(log.join() === "wind,let go", `without the setting, letting go ends the hold (${log.join()})`);
    latch.latchHolds = true;
    log.length = 0;
    latch.press("C", state, 30);
    latch.tick(state, 30 + HOLD_S + 0.1);
    latch.release("C", state);
    ok(log.join() === "wind" && latch.holding("C")?.id === "test:wind", `with it, the hold stays on after the key is let go (${log.join()})`);
    latch.press("C", state, 31);
    latch.release("C", state);
    ok(log.join() === "wind,let go" && !latch.holding("C"), `the next press ends it and starts nothing new (${log.join()})`);
    latch.press("C", state, 32);
    latch.tick(state, 32 + HOLD_S + 0.1);
    ok(latch.goesOn("C", "test:wind", true, state) && !latch.goesOn("C", "test:wind", false, state), "a hold goes on while its key is down, and not after");
    latch.release("C", state);
    ok(latch.goesOn("C", "test:wind", false, state) && !latch.goesOn("C", "test:stash", false, state), "with the setting it goes on after the key is let go");
    winding = false;
    ok(!latch.goesOn("C", "test:wind", false, state) && !latch.holding("C"), "and ends by itself when there is nothing left to do");
    winding = true;
    latch.cancel(state);
    latch.holdOnly(() => latch.press("C", state, 33));
    latch.tick(state, 34);
    latch.release("C", state);
    ok(!latch.holding("C"), "a hold that a touch button keeps going ends when the button says so");
    let over = false;
    const spent = registerAction({
      id: "test:spent",
      key: "C",
      priority: 200,
      label: () => "Spent",
      run: () => void log.push("spent tap"),
      hold: () => void log.push("spent"),
      release: () => void log.push("spent release"),
      latches: () => !over,
    });
    log.length = 0;
    wind();
    latch.press("C", state, 35);
    latch.tick(state, 35 + HOLD_S + 0.1);
    latch.release("C", state);
    over = true;
    latch.press("C", state, 36);
    latch.release("C", state);
    spent();
    ok(log.join() === "spent,spent release,spent tap", `a latched hold that ended by itself does not swallow the next press (${log.join()})`);
    log.length = 0;
    latch.press("Q", state, 40);
    latch.tick(state, 40 + HOLD_S + 0.1);
    latch.release("Q", state);
    latch.press("Q", state, 41);
    latch.release("Q", state);
    ok(log.join() === "stash,stash release,stash tap", `a hold that does not last is not latched: the next press acts at once (${log.join()})`);
  } finally {
    wind();
    stash();
  }
  log.length = 0;
  let offered = false;
  const plain = registerAction({
    id: "test:hold-off",
    key: "Q",
    priority: 300,
    label: () => "Slide",
    holdLabel: () => (offered ? "Stash" : null),
    run: () => void log.push("slide"),
    hold: () => void log.push("stash"),
  });
  try {
    keys.press("Q", state, 30);
    keys.tick(state, 30 + HOLD_S + 0.1);
    keys.release("Q", state);
    ok(log.join() === "slide", `a long press on an action with no hold on offer runs it as a tap (${log.join()})`);
    log.length = 0;
    offered = true;
    keys.press("Q", state, 40);
    keys.tick(state, 40 + HOLD_S + 0.1);
    keys.release("Q", state);
    ok(log.join() === "stash", `with a hold on offer a long press still holds (${log.join()})`);
    log.length = 0;
    // a slow frame: the tick runs past HOLD_S, but the keys were last seen down at the frame's start, before it
    keys.press("Q", state, 50);
    keys.tick(state, 50 + HOLD_S + 0.1, 50 + HOLD_S - 0.1);
    keys.release("Q", state);
    ok(log.join() === "slide", `a tap whose key-up waited behind a slow frame stays a tap (${log.join()})`);
    log.length = 0;
  } finally {
    plain();
  }
  const door = registerAction({ id: "test:door", priority: 500, label: () => "Door", run: () => false });
  try {
    for (const now of [100, 101]) {
      keys.press("E", state, now);
      keys.release("E", state);
    }
    const before = debugAction(state);
    ok(before.offered === "test:door", `the debug handle names the action E offers (${before.offered})`);
    keys.press("E", state, 102);
    keys.release("E", state);
    const after = debugAction(state);
    ok(after.ran === "test:e" && after.runs === before.runs + 1, `it names the action that ran, not one that declined (${after.ran})`);
    log.length = 0;
  } finally {
    door();
  }
  const person = (id, priority, x, z, extra = {}) =>
    registerAction({ id, priority, ...extra, label: () => id, at: () => ({ x, z }), run: () => void log.push(id) });
  let now = 200;
  const first = () => {
    for (let i = 0; i < 3; i++) promptFor("E", state, ++now);
    keys.press("E", state, ++now);
    keys.release("E", state);
    return log.at(-1);
  };
  const crowd = [
    person("car", 800, 9, 9),
    person("talk", 300, 0, -1),
    person("bum:give", 656, 0, -1),
    person("crime:busk", 200, 0, -0.5),
    person("quest", 600, 1.5, 0.5, { beats: [...PEOPLE, "crime:busk"] }),
  ];
  try {
    ok(first() === "quest", `a quest giver beside a parked car, a passer-by, someone asking for a cigarette and a busking spot gets E (${first()})`);
    crowd.push(person("door", 500, 0, -1.5));
    ok(first() === "door", `a door you face still beats the quest giver behind you (${first()})`);
    for (const off of crowd.splice(0)) off();
    crowd.push(person("talk", 300, 0, -0.6), person("crime:busk", 200, 0.3, 0.7));
    ok(first() === "crime:busk", `on a busking spot in a crowd E is busking (${first()})`);
    crowd.pop()();
    crowd.push(person("crime:busk", 200, 0.3, 2.5));
    ok(first() !== "crime:busk", `a step away from it the people get E again (${first()})`);
    for (const off of crowd.splice(0)) off();
    crowd.push(person("social:give", 300, 0, -1), person("car", 800, 0.5, 0), person("crime:busk", 200, 0, 1));
    ok(first() === "crime:busk", `a friend ahead, a car beside and a busking spot behind: E is busking, not the car (${first()})`);
    for (const off of crowd.splice(0)) off();
    crowd.push(person("social:give", 300, 0, -0.5), person("join:bus-board", 300, 0, -2.5, { beats: PEOPLE }));
    ok(first() === "join:bus-board", `boarding the bus gets E with a friend standing nearer (${first()})`);
    for (const off of crowd.splice(0)) off();
    crowd.push(person("cabin:door", 500, 0, -0.5));
    ok(first() === "cabin:door", `a clear cabin door gets E (${first()})`);
    crowd.push(person("roofload:door", 300, 0, -1.5));
    ok(first() === "roofload:door", `a cabin door behind fallen snow is dug free first (${first()})`);
    for (const off of crowd.splice(0)) off();
    let shy = true;
    crowd.push(person("talk", 300, 0, -0.6, { waitsFor: { ids: ["ride:mount"], when: () => shy } }));
    ok(first() === "talk", `somebody who waits for another action is offered while that is away (${first()})`);
    crowd.push(person("ride:mount", 300, 0, -2));
    ok(first() === "ride:mount", `and waits once it is there (${first()})`);
    shy = false;
    ok(first() === "talk", `until it no longer has to (${first()})`);
  } finally {
    for (const off of crowd) off();
    log.length = 0;
  }
  {
    const offers = [];
    const offer = (id, priority, extra = {}) => offers.push(registerAction({ id, priority, label: () => id, run: () => void log.push(id), ...extra }));
    const clear = () => {
      for (const off of offers.splice(0)) off();
      log.length = 0;
    };
    const tapped = () => {
      punch();
      promptFor("E", state, ++now);
      keys.press("E", state, ++now);
      keys.release("E", state);
      return log.at(-1);
    };
    const held = () => {
      punch();
      promptFor("E", state, ++now);
      keys.press("E", state, ++now);
      keys.tick(state, now + HOLD_S + 0.1);
      keys.release("E", state);
      now += 1;
      return log.at(-1);
    };
    e();
    try {
      offer("give", 900, { yields: true });
      ok(tapped() === "give", `with nothing else to do, E offers to give a friend something (${log.at(-1)})`);
      offer("bar", 400);
      ok(tapped() === "bar", `a friend beside you does not take E from the bar (${log.at(-1)})`);
      ok(held() === "give", `giving stays on Hold E (${log.at(-1)})`);
      clear();
      offer("give", 900, { yields: true });
      offer("snow", 125, { ground: true, label: () => "", holdLabel: () => "Roll a snowball", hold: () => void log.push("roll") });
      ok(tapped() === "give", `a hold-only snow action does not take the tap from giving (${log.at(-1)})`);
      ok(held() === "roll", `and its own hold still works beside a friend (${log.at(-1)})`);
      clear();
      offer("vehicle", 200, { label: () => "Get in the taxi", kind: () => "taxi", at: () => ({ x: 2, z: 2 }) });
      offer("door", 900, { at: () => ({ x: 0, z: -1 }) });
      ok(tapped() === "vehicle", `the taxi you ordered gets E before the door behind it (${log.at(-1)})`);
      clear();
      offer("vehicle", 200, { label: () => "Get in the taxi", kind: () => "taxi", at: () => ({ x: 5, z: 5 }) });
      offer("door", 900, { at: () => ({ x: 0, z: -1 }) });
      ok(tapped() === "door", `a taxi across the yard leaves E to the door you face (${log.at(-1)})`);
      for (const id of ["voice-mute", "pee", "pee:urgent"]) {
        clear();
        offer("give", 648, { yields: true });
        offer(id, 450);
        ok(tapped() === "give", `${id} does not take E from giving (${log.at(-1)})`);
        offer("snow", 300, { minor: true, ambient: true });
        ok(tapped() === "snow", `nor from lying in the snow beside a friend (${log.at(-1)})`);
        clear();
        offer("give", 648, { yields: true });
        offer(id, 450);
        offer("pack", 108);
        ok(tapped() === "pack", `nor from a small job giving stepped aside for (${log.at(-1)})`);
      }
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 0, z: -1.7 }) });
      offer("vehicle", 800, { label: () => "Steal the car", kind: () => "theft", at: () => ({ x: 3, z: 0 }) });
      ok(tapped() === "give", `someone's parked car does not take E from giving (${log.at(-1)})`);
      const lie = registerAction({ id: "snow", priority: 300, minor: true, ambient: true, label: () => "snow", run: () => void log.push("snow") });
      ok(tapped() === "give", `nor when there is snow to lie in too (${log.at(-1)})`);
      lie();
      offer("pack", 108);
      ok(tapped() === "give", `nor when there is a small job too (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 0, z: -1.4 }) });
      offer("talk", 650, { at: () => ({ x: 2, z: 0 }) });
      offer("snow", 300, { minor: true, ambient: true });
      ok(tapped() === "give", `nor does a passer-by further off than your friend (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 1, z: -0.6 }) });
      const brush = { holdLabel: () => "Brush off the snow", hold: () => void log.push("brush") };
      offer("vehicle", 800, { label: () => "Steal the car anyway", kind: () => "theft", at: () => ({ x: 0, z: -2.5, r: 2 }), ...brush });
      ok(tapped() === "vehicle", `at a car door with a friend at your side, E is the car (${log.at(-1)})`);
      ok(held() === "give", `and Hold E gives, also when the car is snowy (${log.at(-1)})`);
      punch();
      ok(/Hold E<\/b>: give/.test(promptFor("E", state, ++now)), "and the prompt says so");
      offer("talk", 650, { at: () => ({ x: 0.6, z: -0.6 }) });
      ok(held() === "give", `a passer-by nearer than the friend does not change that (${log.at(-1)})`);
      clear();
      offer("vehicle", 800, { label: () => "Steal the car anyway", kind: () => "theft", at: () => ({ x: 0, z: -2.5, r: 2 }), ...brush });
      ok(held() === "brush", `with no friend there, Hold E brushes the snow off (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 1, z: -0.6 }) });
      offer("vehicle", 800, { label: () => "Drive the car", at: () => ({ x: 0, z: -2.5, r: 2 }), ...brush });
      ok(held() === "brush", `your own car is brushed first (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 0, z: -1 }) });
      offer("vehicle", 800, { label: () => "Steal the car", kind: () => "theft", at: () => ({ x: 2.5, z: 0, r: 2 }) });
      ok(tapped() === "give", `facing the friend with the car at your side, E gives (${log.at(-1)})`);
      ok(held() === "vehicle", `and Hold E is the car (${log.at(-1)})`);
      clear();
      const spot = { car: { x: 0, z: -2.5, r: 2 }, friend: { x: 1, z: -0.6 } };
      offer("give", 648, { yields: true, at: () => spot.friend });
      offer("vehicle", 800, { label: () => "Steal the car anyway", kind: () => "theft", at: () => spot.car, ...brush });
      const turn = (to) => {
        punch();
        Object.assign(spot, to);
        const seen = new Set();
        for (let t = 0; t < 0.6; t += 0.05) seen.add(promptFor("E", state, (now += 0.05)));
        return [...seen];
      };
      const atCar = { car: { x: 0, z: -2.5, r: 2 }, friend: { x: 1, z: -0.6 } };
      const atFriend = { car: { x: 2.5, z: 0, r: 2 }, friend: { x: 0, z: -1 } };
      turn(atCar);
      for (const [to, where] of [
        [atFriend, "from a snowy car to your friend"],
        [atCar, "and back"],
      ]) {
        const seen = turn(to);
        ok(seen.length === 2 && !seen.some((q) => /Brush/.test(q)), `turning ${where} never offers the brush (${seen.join(" | ")})`);
      }
      turn(atCar);
      Object.assign(spot, atFriend);
      keys.press("E", state, (now += 0.05));
      keys.tick(state, now + HOLD_S + 0.1);
      keys.release("E", state);
      now += 1;
      ok(log.at(-1) === "give", `a hold started in that moment gives (${log.at(-1)})`);
      turn(atCar);
      const gun = { key: "Q", holdLabel: () => "put it away", hold: () => void log.push("holster") };
      offer("gun", 500, gun);
      Object.assign(spot, atFriend);
      promptFor("E", state, (now += 0.05));
      ok(/Hold Q<\/b>: put it away/.test(promptFor("Q", state, now)), "the thing in your hand keeps its Hold Q meanwhile");
      clear();
      offer("vehicle", 800, { label: () => "Steal the car anyway", kind: () => "theft", at: () => ({ x: 0, z: -2.5, r: 2 }), ...brush });
      ok(held() === "brush", `with the friend gone, Hold E brushes again (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 1, z: -1 }) });
      offer("vehicle", 800, { label: () => "Steal the car", kind: () => "theft", at: () => ({ x: 2, z: 0 }) });
      offer("lift", 500, { beats: PEOPLE, at: () => ({ x: 0, z: -1 }) });
      ok(tapped() === "lift", `a lift, a friend and a parked car: E is the lift (${log.at(-1)})`);
      ok(held() === "give", `and Hold E gives, not the car (${log.at(-1)})`);
      clear();
      offer("give", 648, { yields: true, at: () => ({ x: 1, z: -1 }) });
      offer("drops:pick", 880, { minor: true, at: () => ({ x: 0, z: -0.5 }) });
      offer("snowfort:pack", 108, { ground: true });
      ok(tapped() === "drops:pick", `a snowball in hand and a dropped item at your feet: E picks the item up (${log.at(-1)})`);
      ok(held() === "give", `and Hold E gives (${log.at(-1)})`);
    } finally {
      clear();
    }
  }

  {
    const realNow = performance.now;
    let ms = 1e6;
    performance.now = () => ms;
    let there = true;
    const offers = [];
    const offer = (id, priority, more) => offers.push(registerAction({ id, priority, label: () => id, run: () => void log.push(id), ...more }));
    const tap = () => {
      log.length = 0;
      keys.press("E", state);
      keys.release("E", state);
      return log.join();
    };
    const wait = (seconds) => (ms += seconds * 1000);
    try {
      state.interior = null;
      state.player.x = state.player.z = 0;
      wait(60);
      state.player.x = 10;
      offer("crime", 670, { afterPause: true });
      ok(tap() === "crime" && tap() === "crime", "a crime is on offer when nothing else has used the button, and does not hold back the next");
      offer("parcels", 740, { label: () => (there ? "parcels" : null), run: () => ((there = false), void log.push("parcels")) });
      ok(tap() === "parcels", "a friendly action runs");
      wait(0.3);
      ok(!promptFor("E", state).includes("crime"), "the prompt does not turn into the crime");
      ok(tap() !== "crime", "a second tap is not the crime");
      state.player.x += 2;
      wait(1.4);
      ok(tap() !== "crime", "nor is a tap before the pause is over, though the player has walked on");
      wait(1.4);
      ok(tap() !== "crime", "and every tap starts the pause again");
      wait(1.6);
      ok(tap() === "crime", "after the pause the crime is back");
      there = true;
      tap();
      wait(30);
      ok(tap() !== "crime", "a player who has not moved since is not offered the crime");
      state.player.z += 0.6;
      wait(1.6);
      ok(tap() === "crime", "one step later it is back");

      there = true;
      log.length = 0;
      keys.press("E", state);
      for (let i = 0; i < 20; i++) {
        state.player.x += 0.2;
        wait(0.1);
        keys.tick(state);
      }
      ok(log.join() === "parcels" && !promptFor("E", state).includes("crime"), "a thumb resting on the button after the action is not offered the crime");
      keys.release("E", state);
      wait(0.1);
      ok(tap() !== "crime", "nor is the tap after it lifts");
      wait(1.6);

      let working = true;
      offer("work", 740, { label: () => (working ? "work" : null), holdLabel: () => (working ? "work" : null), hold: () => void log.push("hold") });
      keys.press("E", state);
      wait(HOLD_S + 0.1);
      keys.tick(state);
      state.player.x += 3;
      wait(5);
      keys.tick(state);
      available("E", state);
      working = false;
      keys.release("E", state);
      ok(tap() !== "crime", "a tap right after a long hold is not the crime");
      wait(1.6);
      ok(tap() === "crime", "and the crime is back after the pause");

      const friendly = (more) =>
        offer("friendly", 760, { label: () => (there ? "friendly" : null), run: () => ((there = false), void log.push("friendly")), ...more });
      const doFriendly = () => {
        there = true;
        tap();
        wait(0.3);
      };
      const rest = () => {
        state.player.x += 2;
        wait(2);
      };
      friendly();
      offer("vehicle", 800, { label: () => (there ? null : "vehicle"), kind: () => parked });
      let parked = "theft";
      doFriendly();
      ok(tap() !== "vehicle", "stealing a vehicle waits after a friendly action, by its kind");
      rest();
      ok(tap() === "vehicle", "and is back after the pause");
      doFriendly();
      parked = null;
      ok(tap() === "vehicle", "your own vehicle does not wait");
      parked = "taxi";
      doFriendly();
      ok(tap() === "vehicle", "nor does a taxi");
      parked = "theft";
      rest();
      doFriendly();
      state.brawl = { heat: 30 };
      ok(tap() === "vehicle", "nor does a theft with the police after the player");
      state.brawl = undefined;
      rest();
      tap();
      ok(tap() === "vehicle", "and a theft does not hold back the next");
      const hidden = registerAction({ id: "vehicle", priority: 1, label: () => null, run: () => false });
      ok(tap() !== "crime", "but picking a pocket waits after it");
      hidden();
      offer("vehicle", 800, { label: () => (there ? null : "vehicle"), kind: () => parked });
      parked = "theft";
      rest();
      state.player.mode = "drive";
      doFriendly();
      state.player.mode = "walk";
      ok(tap() === "vehicle", "nor does a theft on getting out of another vehicle");
      rest();
      friendly({ kind: () => "skisOff" });
      doFriendly();
      ok(!available("E", state).some(({ a }) => a.id === "crime"), "picking a pocket waits after taking the skis off");
      ok(tap() === "vehicle", "but a theft does not");
      friendly();
      rest();
      doFriendly();
      friendly({ kind: () => "skisOff" });
      doFriendly();
      ok(tap() === "vehicle", "nor when the pause of an earlier action was still running");
      rest();
      friendly({ kind: () => "unearth" });
      doFriendly();
      ok(tap() === "vehicle", "nor does getting into the car you have just dug out");
      rest();
      friendly();
      const snowy = { label: () => (there ? null : "vehicle"), kind: () => "theft", holdLabel: () => "Brush", hold: () => void log.push("brush") };
      offer("vehicle", 800, snowy);
      doFriendly();
      wait(0.3);
      promptFor("E", state);
      wait(0.2);
      const line = promptFor("E", state);
      ok(line === "<b>Hold E</b>: Brush", `a snowy car can be brushed during the pause, not stolen (${line})`);
      ok(tap() === "", "and a tap does nothing");
      log.length = 0;
      keys.press("E", state);
      wait(HOLD_S + 0.1);
      keys.tick(state);
      keys.release("E", state);
      ok(log.join() === "brush", `the hold brushes it (${log})`);
      ok(tap() === "vehicle", "and getting in after the brushing does not wait");
      rest();
      const scoop = { minor: true, label: () => "", holdLabel: () => "Scoop", hold: () => void log.push("scoop"), run: () => false };
      const snowball = registerAction({ id: "snowball", priority: 110, ...scoop });
      const snowman = registerAction({ id: "snowman", priority: 120, ...scoop, minor: false });
      doFriendly();
      wait(0.3);
      promptFor("E", state);
      wait(0.2);
      ok(promptFor("E", state) === "<b>Hold E</b>: Brush", `also where there is snow to scoop (${promptFor("E", state)})`);
      const lie = registerAction({ id: "lie", priority: 105, minor: true, ambient: true, label: () => "lie", run: () => void log.push("lie") });
      wait(0.3);
      promptFor("E", state);
      wait(0.3);
      ok(promptFor("E", state) === "<b>E</b>: lie · <b>Hold E</b>: Brush", `and to lie down in (${promptFor("E", state)})`);
      lie();
      snowball();
      snowman();
      rest();
      const chat = registerAction({ id: "chat", priority: 100, label: () => (there ? null : "chat"), run: () => void log.push("chat") });
      doFriendly();
      ok(tap() === "chat", "a waiting car does not take E from anything else");
      chat();
      rest();
      doFriendly();
      theftIsMeant();
      ok(tap() === "vehicle", "nor does a theft wait after brushing with B");
      offer("vehicle", 800, { label: () => (there ? null : "vehicle"), kind: () => parked });
      friendly();
      parked = null;
      offers.pop();
      const nothing = registerAction({ id: "vehicle", priority: 1, label: () => null, run: () => false });
      rest();
      doFriendly();
      ok(tap() !== "crime", "robbing waits after a friendly action");
      punch();
      ok(tap() === "crime", "but not once the player has thrown a punch");
      state.brawl = { swing: {} };
      available("E", state);
      doFriendly();
      ok(tap() !== "crime", "a friendly action during the punch makes it wait again");
      state.brawl = undefined;
      nothing();
    } finally {
      for (const off of offers) off();
      performance.now = realNow;
    }
  }

  installBrowserStubs();
  globalThis.document.documentElement = { classList: { add: noop } };
  globalThis.location = { search: "?touch" };
  globalThis.screen = { width: 844, height: 390 };
  const touch = await import(`${code}#touch`);
  let car = null;
  touch.registerAction({ id: "parcels", priority: 740, label: () => (car ? null : "parcels"), run: () => void (car = "car") });
  touch.registerAction({ id: "vehicle", priority: 800, label: () => car, kind: () => "theft", run: noop });
  const thumb = new touch.ActionKeys([]);
  thumb.press("E", state);
  thumb.release("E", state);
  ok(touch.available("E", state)[0]?.label === "car", "on touch stealing a vehicle does not wait: it asks for a held button");
} finally {
  e();
  q();
}

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
