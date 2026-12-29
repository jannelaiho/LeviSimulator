import vm from "node:vm";
import { stepTogether } from "./e2e/helpers/filmTogether.mjs";

const SERVER_AHEAD = 5_000_000;
const FILM = { seconds: 1, fps: 5 };
const serverTime = () => performance.now() + SERVER_AHEAD;
const later = (ms) => new Promise((done) => setTimeout(done, ms));

let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${what}`);
};

function openPage() {
  const page = { sent: [], heard: [], villagers: [], pictureMs: 0, frame: null };
  const remotes = {
    offset: performance.now() - serverTime(),
    clockKnown: () => true,
    serverDate: serverTime,
    serverNow: () => window.performance.now() - remotes.offset,
    clock(serverMs) {
      remotes.offset = window.performance.now() - serverMs;
    },
    ingest(serverMs, what) {
      this.clock(serverMs);
      page.heard.push({ what, at: serverMs, now: this.serverNow() });
    },
  };
  const npcShare = {
    onWire([, , serverMs, entry]) {
      page.villagers.push({ what: entry, at: serverMs, now: remotes.serverNow() });
    },
  };
  const window = {
    performance: { now: () => performance.now() },
    requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 4),
    cancelAnimationFrame: clearTimeout,
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (id) => clearTimeout(id),
    MessageChannel,
    __leviNet: { remotes },
    __levi: { npcShare },
  };
  window.window = window;
  vm.createContext(window);
  const loop = () => {
    page.frame?.(window.performance.now());
    if (!page.closed) window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  page.window = window;
  page.remotes = remotes;
  page.npcShare = npcShare;
  page.evaluate = async (f, arg) => vm.runInContext(`(${f})`, window)(arg);
  page.screenshot = async () => {
    await later(page.pictureMs);
    return Buffer.alloc(1);
  };
  return page;
}

const MOVE_MS = 400;
const [friend, mover] = [openPage(), openPage()];
let moveFrom = null;
let was = null;
mover.frame = (now) => {
  const moving = moveFrom !== null && now - moveFrom < MOVE_MS;
  if (moving === was) return;
  was = moving;
  friend.remotes.ingest(serverTime(), moving);
  friend.npcShare.onWire(["L", 1, serverTime(), moving]);
};
const { clock, ingest } = friend.remotes;
const { onWire } = friend.npcShare;
const moveIn = (heard) => {
  const start = heard.find((h) => h.what);
  const end = heard.find((h) => !h.what && start && h.at > start.at);
  return { start, seen: end ? end.at - start.at : 0 };
};
for (const [pace, pictureMs] of [
  ["slower", 300],
  ["faster", 20],
]) {
  await later(20);
  friend.pictureMs = pictureMs;
  friend.heard.length = friend.villagers.length = 0;
  const film = await stepTogether([friend, mover], {
    ...FILM,
    during: () => {
      moveFrom = mover.window.performance.now();
    },
  });
  const { start, seen } = moveIn(friend.heard);
  const villager = moveIn(friend.villagers);
  const late = -film.clocks.ahead;
  check(film.frames.length === 5 && late > 0 === (pace === "slower"), `a film ${pace} than real time has its five pictures (${Math.round(late)} ms late)`);
  check(Math.abs(seen - MOVE_MS) < 40, `a friend's move of ${MOVE_MS} ms is ${Math.round(seen)} ms long in it`);
  check(!!start && Math.abs(start.now - start.at) < 5, "and is stamped with the moment the filmed page is at");
  check(
    Math.abs(villager.seen - MOVE_MS) < 40 && Math.abs(villager.start.now - villager.start.at) < 5,
    `a villager of the friend's page moves as long (${Math.round(villager.seen)} ms)`,
  );
}
check(
  friend.remotes.clock === clock && friend.remotes.ingest === ingest && friend.npcShare.onWire === onWire,
  "afterwards the page follows the server's clock again",
);

const on = (page) => page.window.__film.on;
const refused = await stepTogether([friend, mover], {
  ...FILM,
  during: async () => {
    throw new Error("no such button");
  },
}).catch((e) => e.message);
check(refused === "no such button", "a move that fails is told, not lost");
check(!on(friend) && !on(mover), "and leaves no page standing still");

const gone = openPage();
gone.evaluate = async () => {
  throw new Error("page closed");
};
const lost = await stepTogether([friend, gone], FILM).catch((e) => e.message);
check(lost === "page closed" && !on(friend), "a page that is gone ends the film and frees the other");

friend.closed = mover.closed = gone.closed = true;
process.exit(failed ? 1 : 0);
