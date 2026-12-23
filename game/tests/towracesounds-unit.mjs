import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `export { audio } from "./src/audio"; export { Tow } from "./src/tow"; export { towToWire } from "./src/tow/wire.ts"; export { RaceBook, COUNT_S } from "./src/race/model.ts"; export { RaceEar } from "./src/race/raceEar.ts"; export { Scene } from "three"; export { newState } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "__noModules" },
  banner: { js: "const __noModules = () => ({});" },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const heard = [];
M.audio.playOutdoors = (name, x, y, z) => heard.push({ name, x, y, z });
const take = () => heard.splice(0).map((h) => h.name);

{
  const map = new Map();
  const net = { client: { isOnline: true }, selfId: 1, remotes: { map, list: [] } };
  const s = M.newState(0, 0, 1);
  Object.assign(s.player, { mode: "ski", x: 0, y: 100, z: 4 });
  const tow = new M.Tow(
    new M.Scene(),
    net,
    () => s,
    () => false,
  );
  const car = { kind: "snowmobile", x: 0, y: 100, z: 0, yaw: 0, speed: 0 };
  map.set(7, { visible: true, nick: "Pekka", car, cur: { mode: "drive", vcol: 0, x: 0, y: 100, z: 0 } });
  const tick = (paused = false) => {
    tow.tick(s, 1 / 60);
    tow.sounds(paused);
  };

  tick();
  ok(!take().length, "no rope, no sound");
  tow.debugHold(7);
  tick();
  ok(take().join() === "clack", "taking hold of the rope clacks once");
  tick();
  ok(!take().length, "and holding on is silent");
  for (const [x, yaw] of [
    [8, Math.PI / 2],
    [-8, -Math.PI / 2],
  ]) {
    Object.assign(s.player, { x, z: 2 });
    tick();
    const pulled = net.towYaw();
    ok(pulled !== null && Math.abs(pulled - yaw) < 0.3, `a taut rope turns a sled ${x} m to the side towards the machine (${pulled?.toFixed(2)})`);
  }
  Object.assign(s.player, { x: 0, z: 4 });
  tow.debugHold(-1);
  tick();
  ok(net.towYaw() === null, "and no rope turns nothing");
  ok(!take().length, "letting go is silent");
  tow.debugHold(7);
  tick();
  take();
  car.z = -10;
  tick();
  ok(tow.towing === -1 && take().join() === "treeCrack", "a rope stretched too far snaps, and is heard to");

  car.z = 0;
  const friend = { visible: true, nick: "Anna", car: null, cur: { mode: "ski", vcol: M.towToWire(7), x: 2, y: 100, z: 5 } };
  map.set(9, friend);
  tick();
  ok(!take().length, "a friend who was on the rope before I came makes no sound");
  friend.cur.vcol = 0;
  tick();
  friend.cur.vcol = M.towToWire(7);
  tick();
  ok(heard[0]?.x === 2 && heard[0]?.z === 5 && take().join() === "clack", "a friend who takes hold is heard where they stand");
  friend.cur.z = 14;
  tick();
  friend.cur.vcol = 0;
  tick();
  ok(!take().length, "a friend who lets go at speed, drawn far behind, makes no snap");
  friend.cur.vcol = M.towToWire(7);
  tick(true);
  tick();
  ok(!take().length, "what happens while the map is open is not heard, then or later");
}

{
  const book = new M.RaceBook(
    () => true,
    () => ({ id: 0, nick: "Anna" }),
  );
  const ear = new M.RaceEar();
  let t = 10;
  const listen = (seconds) => {
    const all = [];
    for (const end = t + seconds; t < end; ) {
      t += 0.25;
      book.tick(t);
      const h = ear.hear(book.race, t);
      if (h) all.push(h);
    }
    return all.join();
  };
  book.against(["Rauni"], "piste1", 0, 0, t);
  ok(listen(5) === "", "a gathering race is quiet");
  book.start(t);
  ok(listen(M.COUNT_S - 0.5) === "", "so is the countdown");
  ok(listen(3) === "start", "the start is heard once");
  book.villagerDone(-1, 40, t);
  ok(listen(1) === "finish", "somebody else's finish is heard");
  book.finish(42, t);
  ok(listen(2) === "finish", "and so is mine");
  ok(listen(30) === "" && book.race === null, "the standings and the end are quiet");
  book.against(["Rauni"], "piste1", 0, 0, t);
  book.start(t);
  ok(listen(M.COUNT_S + 1) === "start", "the next race is heard again");
  book.leave(t);
  book.leave(t);
  book.race = null;
  listen(1);
  book.against(["Rauni"], "piste1", 0, 0, t);
  book.start(t);
  listen(1);
  t += 30;
  ok(listen(1) === "", "a start slept through in the background is not whistled late");

  const gates = [-1, 0, 0, 1, 1, 2, -1, 0, 3].map((g) => ear.passed(g));
  ok(gates.map(Number).join("") === "000101001", "each gate beeps once when it is passed, and the first one to head for does not");
}

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
