import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/promises/limits.ts";
export * from "./src/promises/sim.ts";
export * from "./src/promises/lines.ts";
export { PromiseBoard, notesOn, SLOTS, FEET } from "./src/promises/board.ts";
export { default as feature } from "./src/promises/promises.late.feature.ts";
export { PIN_EMOTE } from "./src/promises/pose.ts";
export { PIN_STAND } from "./src/promises/board.ts";
export { emoteFromBits } from "./src/player/emotes.ts";
export { newPose } from "./src/npc/rig.ts";
export { CrimeGlue } from "./src/player/crime.ts";
export { ThrowGlue } from "./src/player/throwables.ts";
export { ActionKeys, promptFor } from "./src/player/actions.ts";
export { newState, step } from "./src/sim/index.ts";
export { seasonFrame } from "./src/season/index.ts";
export { wx } from "./src/weather/state.ts";
export { pointAnchor } from "./src/place/anchors.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { distToWalkway, walkways, WALKWAY_HALF_W } from "./src/world/walkways.ts";
export { crowdPlaces } from "./src/season/newYear.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const WINTER = 2026;
const DT = 1 / 30;
const world = {
  features: {
    venues: [
      { id: "b", kind: "bar" },
      { id: "c", kind: "cafe" },
      { id: "n", kind: "club" },
    ],
  },
};
const fresh = () => ({
  time: 700,
  blackout: null,
  interior: null,
  player: { mode: "walk", venueId: null, x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: true },
  stats: { intox: 10, money: 100 },
  brawl: { downT: 0 },
  record: { crashes: 3 },
});
const promise = (s, kind) => M.applyPromiseCommand(s, { winter: WINTER, kind: M.KINDS.indexOf(kind) });
const tick = (s, seconds = DT, commands = []) => {
  for (let t = 0; t < seconds - 1e-6; t += DT) M.tickPromise(s, commands, world, DT);
};
const hit = (over = {}) => [{ type: "brawl", cmd: { a: "landed", hit: true, ...over } }];

/** What the game's own throw at another player hands to the simulation. */
const throwAtFriend = (kind = "glass") => {
  const commands = [];
  const friend = { visible: true, held: { x: 0, y: 0, z: 0 }, cur: { mode: "walk", interior: "", x: 0, y: 0, z: 0 } };
  const glue = {
    net: { remotes: { map: new Map([[2, friend]]) }, throwHit() {} },
    o: { commands, npcs: { bodies: [], pow() {} } },
    stats: { hits: 0, playerHits: 0 },
    impact() {},
    shatter() {},
  };
  const bottle = {
    obj: { position: new M.WorldVector3(0, 1.2, 0) },
    v: new M.WorldVector3(0, 0, 9),
    half: { x: 0.05, y: 0.1, z: 0.05 },
    def: { mass: 0.6, breaks: true },
    env: { indoor: false },
    kind,
    hit: new Set(),
    hitP: new Set(),
  };
  M.ThrowGlue.prototype.hitPeople.call(glue, { interior: null }, bottle);
  return commands;
};
const flungAtFriend = (w) => {
  const commands = [];
  const friend = { visible: true, head: { y: 1.7 }, cur: { mode: "walk", interior: "", x: 0, y: 0, z: 0 } };
  const glue = Object.assign(Object.create(M.CrimeGlue.prototype), {
    net: { remotes: { map: new Map([[2, friend]]) }, throwHit() {} },
    o: { commands, npcs: { bodies: [], pow() {} } },
    blood: { burst() {} },
  });
  glue.projectileHit({ w, x: 0, y: 1, z: 0, fx: 0, fz: 1 });
  return commands;
};
const realGame = () => {
  const s = M.newState(0, 0);
  s.stats.money = 500;
  const w = {
    interior: () => null,
    features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
    heightAt: () => 0,
    normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
    pisteAt: () => null,
    isOnRoad: () => false,
    collide: () => false,
    liftPath: () => null,
  };
  const idle = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
  return { s, go: (commands = []) => M.step(s, idle, commands, w, DT) };
};
const DOES = {
  drink: (s) => (s.stats.intox += 4),
  fall: (s) => (s.player.mode = "crashed"),
  fight: () => hit(),
  spend: (s) => (s.stats.money -= 3),
  drive: (s) => {
    s.player.mode = "drive";
    s.drive = { current: 2 };
  },
  bar: (s) => Object.assign(s.player, { mode: "inside", venueId: "b" }),
};
for (const kind of M.KINDS)
  for (const does of M.KINDS) {
    const s = fresh();
    promise(s, kind);
    tick(s, 2);
    const commands = DOES[does](s);
    tick(s, DT, Array.isArray(commands) ? commands : []);
    const broke = s.promise.state === M.BROKEN;
    if (broke !== (kind === does)) ok(false, `"${kind}" and doing "${does}": ${broke ? "broken" : "not broken"}`);
  }
ok(true, "each promise is measured against each deed");
{
  const s = fresh();
  promise(s, "drink");
  tick(s, 240);
  s.stats.intox += 1;
  tick(s, 5);
  ok(
    Math.abs(s.promise.held - 240) < 1 && M.lastedText(s.promise.held + 0.5) === "4 min",
    "a broken promise says how long it lasted, and that no longer grows",
  );
  promise(s, "bar");
  ok(s.promise.kind === 5 && s.promise.state === M.HOLDING && s.promise.held === 0 && s.promise.tries === 2, "the next one is the second try");
  promise(s, "drink");
  ok(s.promise.kind === 5, "one at a time");
  Object.assign(s.player, { mode: "inside", venueId: "c" });
  tick(s, 1);
  ok(s.promise.state === M.HOLDING, "a café is no bar");
  s.player.venueId = "n";
  tick(s, 1);
  ok(s.promise.state === M.BROKEN, "a night club is one");
}
{
  const s = fresh();
  promise(s, "spend");
  tick(s, 1);
  s.blackout = { t: 0 };
  tick(s);
  s.stats.money -= 30;
  tick(s, 1);
  s.blackout = null;
  tick(s, 1);
  ok(s.promise.state === M.HOLDING, "money lost while passed out breaks nothing");
  s.stats.money += 50;
  tick(s, 1);
  ok(s.promise.state === M.HOLDING, "nor does money earned");
  const back = JSON.parse(JSON.stringify(s));
  back.stats.money -= 50;
  tick(back, 1);
  ok(back.promise.state === M.HOLDING, "a save loaded with less money is not a purchase");
}
{
  const s = fresh();
  promise(s, "drink");
  tick(s, 1);
  s.stats.intox = 90;
  s.blackout = { t: 0 };
  tick(s);
  ok(s.promise.state === M.BROKEN, "the drink that knocks the player out counts");
}
{
  const s = fresh();
  promise(s, "fall");
  s.player.mode = "drive";
  tick(s, 1);
  s.record.crashes++;
  tick(s, 1);
  ok(s.promise.state === M.HOLDING, "a dented car is no fall");
  s.player.mode = "walk";
  s.brawl.downT = 2;
  tick(s);
  ok(s.promise.state === M.BROKEN, "falling flat in the street is one");
  promise(s, "fall");
  tick(s, 1);
  ok(s.promise.state === M.HOLDING, "a new promise made while still down does not break at once");
}
{
  const s = fresh();
  promise(s, "spend");
  tick(s, 1);
  s.stats.money -= 20;
  tick(s, DT, [{ type: "crime", cmd: { a: "pay", amount: 20, text: "", robbed: true } }]);
  const cents = fresh();
  cents.stats.money = 64.76;
  promise(cents, "spend");
  tick(cents);
  cents.stats.money -= 6;
  tick(cents, DT, [{ type: "crime", cmd: { a: "pay", amount: 6, text: "", robbed: true } }]);
  ok(s.promise.state === M.HOLDING && cents.promise.state === M.HOLDING, "being robbed is not spending");
  cents.stats.money -= 0.1;
  tick(cents);
  ok(cents.promise.state === M.BROKEN, "ten cents is");
  const thrown = fresh();
  promise(thrown, "fight");
  tick(thrown);
  tick(thrown, DT, throwAtFriend());
  ok(thrown.promise.state === M.BROKEN, "a bottle thrown at a friend is a fight");
  for (const [commands, peace] of [
    [flungAtFriend("bottle"), false],
    [flungAtFriend("mug"), false],
    [flungAtFriend("snowball"), true],
    [throwAtFriend("snowball"), true],
  ]) {
    const s = fresh();
    promise(s, "fight");
    tick(s);
    tick(s, DT, commands);
    ok((s.promise.state === M.HOLDING) === peace, peace ? "a snowball is no fight" : "anything harder is");
  }
  const shot = fresh();
  promise(shot, "fight");
  tick(shot, DT, [{ type: "crime", cmd: { a: "fired", w: "pistol", hurt: false } }]);
  tick(shot, DT, [{ type: "crime", cmd: { a: "fired", w: "pistol", hurt: false } }]);
  ok(shot.promise.state === M.HOLDING, "a shot that hits nobody is still peace");
  tick(shot, DT, [{ type: "crime", cmd: { a: "fired", w: "pistol", hurt: true } }]);
  ok(shot.promise.state === M.BROKEN, "shooting somebody is not");
}
for (const [intox, name] of [
  [10, "a shot bought in the game breaks the promise not to drink"],
  [84.5, "so does one that knocks the player out"],
]) {
  const { s, go } = realGame();
  s.stats.intox = intox;
  go([{ type: "promise", cmd: { kind: M.KINDS.indexOf("drink"), winter: WINTER } }]);
  go();
  ok(s.promise?.state === M.HOLDING, "a promise is made through the game's own step");
  go([{ type: "buy", item: "jager" }]);
  ok(s.promise.state === M.BROKEN, name);
}
{
  const s = fresh();
  promise(s, "fight");
  tick(s, 1, [{ type: "brawl", cmd: { a: "landed", hit: false } }]);
  ok(s.promise.state === M.HOLDING, "a missed punch is still peace");
  tick(s, 1, hit({ deer: true }));
  ok(s.promise.state === M.BROKEN, "a punched reindeer is not");
}
{
  const s = fresh();
  promise(s, "drive");
  M.tickPromise(s, [], world, DT);
  M.tickPromise(s, [], world, M.KEPT_S - 1);
  ok(s.promise.state === M.HOLDING, "a promise is not kept before the day is over");
  tick(s, 2);
  ok(s.promise.state === M.KEPT, "after a whole day in the village it is kept");
  DOES.drive(s);
  tick(s, 1);
  ok(s.promise.state === M.KEPT, "and driving afterwards does not undo it");
}
{
  const s = fresh();
  s.promise = { v: 1, winter: WINTER, kind: M.KINDS.length, held: 5, state: 0, tries: 1 };
  ok(!M.mayPromise(s, WINTER), "a kind that a newer game added is left alone too");
  s.promise = { v: 2, winter: WINTER, kind: 0 };
  promise(s, "bar");
  ok(s.promise.v === 2 && !M.promiseOf(s, WINTER) && !M.mayPromise(s, WINTER), "an entry from a newer game is left alone");
  for (const wrong of [
    null,
    5,
    { v: 1, winter: WINTER, kind: -1, held: 0, state: 0, tries: 1 },
    { v: 1, winter: WINTER, kind: 0, held: "a", state: 0, tries: 1 },
  ]) {
    s.promise = wrong;
    tick(s, 1);
    if (M.promiseOf(s, WINTER) || !M.mayPromise(s, WINTER)) ok(false, `a damaged entry counts as none: ${JSON.stringify(wrong)}`);
  }
  promise(s, "bar");
  ok(M.promiseOf(s, WINTER) && !M.promiseOf(s, WINTER + 1) && M.mayPromise(s, WINTER + 1), "last winter's promise is over");
}
{
  ok(
    M.KINDS.every((k) => M.WORDS[k].short.length <= 16 && M.brokeText(M.KINDS.indexOf(k), 5000).length <= 90),
    "the words are short",
  );
  ok(M.lastedText(0) === "0 s" && M.lastedText(59.9) === "59 s" && M.lastedText(3700) === "1 h 1 min", "times are said plainly");
}

const { keepClear, q, places, season, props, f } = buildWorld(M);
const at = M.pointAnchor("newyear.promises");
const face = M.pointAnchor("newyear.promisesFace");
const yaw = Math.atan2(face.x - at.x, face.z - at.z);
const solids = M.PromiseBoard.solids(at.x, at.z, yaw);
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const feet = [at.x + M.FEET.z * Math.sin(yaw), at.z + M.FEET.z * Math.cos(yaw)];
const free = (x, z, r) =>
  !q.collide(new M.WorldVector3(x, 0, z), r + 0.3) &&
  !keepClear.hit(x, z, r) &&
  M.distToWalkway(M.walkways(f), x, z) > M.WALKWAY_HALF_W + r &&
  [...season.stalls, ...season.trees, season.stand].every((p) => far(p, [x, z]) > 2 + r) &&
  props.knockables().every((k) => far([k.x, k.z], [x, z]) > r + 0.3);
let roomy = true;
for (let i = 0; i < solids.length; i += 5) roomy &&= free(...solids.slice(i, i + 3));
ok(roomy && free(...feet, 0.4), "the board and its reader have room by the square");
M.setThinSolids("test", solids);
ok(M.collideDyn({ x: at.x, z: at.z }, 0.3) && !M.collideDyn({ x: feet[0], z: feet[1] }, 0.35), "the board stops a walker, the place before it does not");
M.setThinSolids("test", []);
ok(
  M.crowdPlaces(places.square, () => false).every((p) => far([p.x, p.z], [at.x, at.z]) > 2),
  "the New Year crowd does not stand in it",
);
ok(
  season.elfLoop.every((p) => far(p, [at.x, at.z]) > 1.8),
  "nor do the elves walk through it",
);

/** Players in one room whose messages reach each other. */
const room = new Map();
const day = (y, m, d) => M.seasonFrame(Date.UTC(y, m - 1, d, 10), 1);
day(2026, 12, 29);
M.wx.now = 12 * 60;
class Player {
  constructor(id, nick) {
    Object.assign(this, { id, nick, frames: [], notes: [], action: null, wheel: null, online: true, refuse: 0, s: fresh() });
    const send = (op, qid, data) => {
      if (!this.online || this.refuse-- > 0) return false;
      for (const o of room.values()) if (o !== this) o.hear?.(id, nick, op, data);
      return true;
    };
    this.net = {
      selfId: id,
      id: { nick },
      client: { isOnline: true },
      holdSend: false,
      remotes: { map: new Map() },
      sendQuest: send,
      sendCatchUp: send,
      listenQuest: (_, h) => ((this.hear = h), () => {}),
    };
    const rig = (this.rig = { focus: null, focusYaw: null, focusDist: 0 });
    this.f = M.feature.mount({
      get: () => this.net,
      state: () => this.s,
      avatar: (this.avatar = { emote: null, hold: { load: null } }),
      onTick: (_, fn) => (this.step = fn),
      push: (c) => c.type === "promise" && M.applyPromiseCommand(this.s, c.cmd),
      world: { stats: { square: places.square }, heightAt: () => 0, clearGround() {}, addLight() {} },
      scene: { add() {}, remove() {} },
      hud: (this.hud = { chatOpen: false }),
      ui: { choice: (this.choice = { isOpen: false, open: (spec) => (this.wheel = spec) }) },
      rig,
      onDispose() {},
      onPromptNote: (fn) => (this.prompt = fn),
      onFrame: (_, fn) => this.frames.push(fn),
      debug() {},
    });
    this.stand();
  }
  stand(dx = 0) {
    const spot = this.f.spot();
    Object.assign(this.s.player, { x: spot.x + dx, z: spot.z });
  }
  join() {
    for (const o of room.values()) {
      o.net.remotes.map.set(this.id, { nick: this.nick, muted: false });
      this.net.remotes.map.set(o.id, { nick: o.nick, muted: false });
    }
    room.set(this.id, this);
    this.net.onWelcome("r", false);
  }
  pick(kind) {
    this.f.use(this.s);
    this.wheel.onPick(this.wheel.choices.find((c) => c.id === kind));
  }
}
const run = (seconds) => {
  for (let t = 0; t < seconds; t += DT)
    for (const p of room.values()) {
      M.tickPromise(p.s, [], world, DT);
      p.step({ state: p.s });
      for (const fn of p.frames) fn({ playing: true, paused: false, dt: DT, state: p.s });
      const said = p.covered ? null : p.prompt();
      if (said && p.notes.at(-1) !== said) p.notes.push(said);
    }
};
const aino = new Player(1, "Aino");
aino.join();
run(1);
{
  const keys = new M.ActionKeys([]);
  M.promptFor("E", aino.s, 8);
  const offered = M.promptFor("E", aino.s, 9);
  ok(offered.includes("Make a New Year"), `E is offered at the board (${offered})`);
  keys.press("E", aino.s, 10);
  keys.release("E", aino.s);
  ok(aino.wheel?.choices.length === M.KINDS.length, "and opens the wheel of promises");
  const { x, z } = aino.f.at;
  ok(M.collideDyn({ x, z }, 0.3), "the board stops a walker");
}
const eero = new Player(2, "<b>Eero");
eero.join();
run(1);
ok(aino.f.label(aino.s) === "Make a New Year's promise", "the board offers a promise");
aino.pick("fall");
ok(aino.rig.focus && aino.s.promise.kind === 1, "it is pinned, and the view goes to the board");
run(1.2);
const atBoard = Math.hypot(aino.s.player.x - aino.f.at.x, aino.s.player.z - aino.f.at.z);
ok(
  Math.abs(atBoard - Math.hypot(M.PIN_STAND.x, M.PIN_STAND.z)) < 0.02 && Math.abs(Math.sin(aino.s.player.yaw - aino.f.yaw)) < 0.02,
  "she steps up and faces it",
);
const armOf = (carry) => {
  const p = Object.assign(M.newPose(), carry);
  aino.avatar.emote(p, "walk", 0);
  return [p.shR > 1.5, p.shL > 1.5].join();
};
ok(M.emoteFromBits(aino.net.emoteBits()) === M.PIN_EMOTE && armOf({}) === "true,false", "friends are told she reaches up");
ok(armOf({ skis: 2 }) === "false,true" && armOf({ cup: true }) === "false,true", "with skis on the shoulder or a cup in hand the other arm reaches");
run(1.6);
ok(aino.net.emoteBits() === 0 && aino.avatar.emote(M.newPose(), "walk", 0) === null && aino.rig.focus, "the arm comes down while she still looks");
ok(eero.f.book.friends.get(1)?.kind === 1 && !eero.notes.length, "a friend sees it at once, and nothing is announced");
run(6);
ok(!aino.rig.focus && aino.f.label(aino.s) === "Read the New Year's promises", "the view comes back, and the board can be read");
aino.f.use(aino.s);
run(20);
ok(aino.rig.focus !== null, "a reader takes their time");
aino.f.use(aino.s);
ok(aino.rig.focus === null, "E looks away");
aino.f.use(aino.s);
run(0.1);
ok(aino.rig.focus !== null, "and back");
aino.stand(3);
run(0.1);
ok(aino.rig.focus === null, "until they walk off");
aino.s.player.mode = "crashed";
aino.covered = true;
run(12);
ok(!aino.notes.length, "while a film covers the prompt line the news waits");
aino.covered = false;
aino.hud.chatOpen = true;
run(12);
aino.hud.chatOpen = false;
ok(aino.prompt() !== null, "it does not run out while the player types");
aino.notes.length = 0;
run(1);
ok(aino.notes.length === 1 && aino.notes[0].startsWith("So much for staying on your feet."), "the player hears of the broken promise");
ok(eero.notes.length === 1 && eero.notes[0].startsWith("Aino broke a New Year's promise after 29 s: no falling over"), `so does the friend (${eero.notes[0]})`);
aino.s.player.mode = "walk";
run(20);
ok(aino.notes.length === 1 && eero.notes.length === 1 && aino.prompt() === null, "once");

const late = new Player(3, "Late");
late.join();
run(5.5);
ok(late.f.book.friends.get(1)?.state === M.BROKEN && !late.notes.length, "somebody who arrives later finds it crossed out, without the news");
eero.stand();
eero.pick("spend");
run(3);
eero.s.stats.money--;
run(1);
ok(late.notes.at(-1)?.startsWith("&lt;b&gt;Eero broke"), "a name is shown as text");
run(10);

eero.pick("spend");
run(1);
M.wx.now = 1440 - 2;
eero.s.stats.money--;
const before = late.notes.length;
run(1);
ok(late.prompt() === null && late.notes.length === before, "no news over the midnight countdown");
M.wx.now = 12 * 60;
run(1);
ok(late.notes.length === before + 1, "it is told afterwards");

run(20);
{
  const told = eero.notes.length;
  const copy = JSON.parse(JSON.stringify(eero.s));
  eero.s = copy;
  run(1);
  ok(eero.notes.length === told && !eero.prompt(), "a character loaded with a broken promise is told nothing");
  late.f.book.friends.clear();
  eero.net.onWelcome("r", true);
  late.net.onWelcome("r", true);
  run(5.5);
  ok(late.f.book.friends.get(2)?.state === M.BROKEN, "after a reconnect the notes come back");
  eero.stand();
  eero.pick("bar");
  eero.refuse = 2;
  run(1.5);
  ok(late.f.book.friends.get(2)?.state === M.HOLDING, "a message the net refused goes again");
  const news = late.notes.length;
  const clock = performance.now;
  performance.now = () => clock.call(performance) + 100_000;
  eero.s.promise.held = M.KEPT_S - 0.5;
  eero.s.blackout = { t: 0 };
  run(1);
  eero.s.blackout = null;
  run(9);
  ok(eero.notes.at(-1) === M.KEPT_TEXT, "a kept promise is told as kept");
  performance.now = clock;
  ok(late.notes.length > news && late.notes.at(-1).includes("Eero kept a New Year's promise"), "to friends too");
  const shown = M.notesOn(null, "Me", late.f.book.friends.values(), M.VILLAGE, M.lastedText).find((n) => n.by.startsWith("<b>Eero"));
  ok(shown?.text === "No bars" && shown.state === M.KEPT, "and their note says so");
  const version = late.f.book.version;
  late.net.remotes.map.get(2).nick = "Eetu";
  run(1.5);
  ok(late.f.book.version > version, "a friend's new name is written on the board");
  eero.s = fresh();
  run(3);
  ok(!late.f.book.friends.has(2), "a new game takes the old note down");
}
room.delete(2);
for (const p of room.values()) p.net.remotes.map.set(2, { nick: "Somebody else", muted: false });
run(2);
ok(!late.f.book.friends.has(2), "a leaver's note is taken down, also when their number is given on");
late.net.remotes.map.get(1).muted = true;
aino.stand();
aino.pick("spend");
run(2);
aino.s.stats.money--;
const quiet = late.notes.length;
run(9);
ok(late.notes.length === quiet && late.f.book.friends.get(1)?.state === M.BROKEN, "a muted player's news is not read out");
ok(!M.notesOn(null, "Me", late.f.book.friends.values(), [], M.lastedText).length, "nor is their note on the board");

day(2027, 1, 7);
run(1);
ok(aino.f.label(aino.s) !== null, "the board is not taken away while somebody stands there");
aino.stand(200);
run(1);
aino.stand();
ok(!M.collideDyn({ x: aino.f.at.x, z: aino.f.at.z }, 0.3), "nothing is left to walk into");
ok(aino.f.label(aino.s) === null, "after 6 January it is gone once nobody is near");

const mine = { kind: 0, state: 0, held: 0, tries: 2 };
const crowd = Array.from({ length: 12 }, (_, i) => ({ kind: 1, state: 0, held: 0, tries: 1, who: { nick: `P${i}`, muted: false } }));
const names = M.notesOn(mine, "Me", crowd, M.VILLAGE, M.lastedText);
ok(names.length === M.SLOTS && names[0].by === "Me, try 2" && names[0].mine, "a full room: the player's own note is always there");
ok(M.notesOn(null, "Me", [], M.VILLAGE, M.lastedText).length === M.VILLAGE.length, "an empty room: the villagers' notes are");

process.exit(bad ? 1 : 0);
