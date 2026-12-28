import { loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const load = (more = []) =>
  loadFeature(
    [
      `export { default as feature } from "./src/yearcard/yearcard.late.feature.ts";`,
      `export { freshChar } from "./src/achievements/engine.ts";`,
      `export { wx } from "./src/weather/state.ts";`,
      `export { seasonFrame } from "./src/season/index.ts";`,
      `export { closePopCard, popCard, popCardOpen } from "./src/ui/popCard.ts";`,
      ...more,
    ].join("\n"),
    { define: { "import.meta.env.DEV": "false" } },
  );
globalThis.cancelAnimationFrame = () => {};

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DECEMBER = "2026-12-28T18:00:00Z";
const JANUARY = "2027-01-03T18:00:00Z";
const AFTER = "2027-01-20T18:00:00Z";
const STEP = 0.1;
const NOON = 12 * 60;

let M = (await load([`export { default as recap } from "./src/recap/recap.feature.ts";`])).M;
const record = (m = 5000) => ({ ...M.freshChar(), m: { km_down: m, crashes: 2 }, s: { lifts: ["a"] } });

let x = 0;
function player(recs, { live = true, today = null } = {}) {
  M.closePopCard();
  const touched = [];
  const profiles = { playing: { id: "me", name: "Aino" } };
  const state = { time: NOON, player: { mode: "walk" }, stats: {}, record: {} };
  const ui = { over: false };
  const server = { status: "online", at: null };
  const net = {
    client: {
      get status() {
        return server.status;
      },
      get isOnline() {
        return server.status === "online";
      },
    },
    remotes: { serverNow: () => server.at },
    chat: { isOpen: false },
  };
  const store = { of: (id) => recs[id], touch: (id) => touched.push(id) };
  const m = mountFeature(M.feature, state, {
    own: { debugOn: false, ui: { overlayOpen: () => ui.over } },
    handles: { net, profiles, achievements: { live, store }, today },
  });
  /** Plays on for some seconds and gives how many times a card opened. */
  const play = (seconds, date, speed = 0) => {
    M.wx.now = state.time;
    if (!server.off && date) server.at = Date.parse(date);
    let opened = 0;
    let was = M.popCardOpen();
    for (let t = 0; t < seconds; t += STEP) {
      M.seasonFrame(date ? Date.parse(date) : Date.now(), 1);
      m.run(STEP, STEP, { pos: { x: (x += speed * STEP), z: 0 } });
      const is = M.popCardOpen();
      if (is && !was) opened++;
      was = is;
    }
    return opened;
  };
  return { play, m, chat: net.chat, server, state, profiles, touched, ui, recs };
}

{
  const p = player({ me: record() });
  ok(p.play(43, DECEMBER) === 0 && p.play(5, DECEMBER) === 1, "the card opens by itself once the player has settled in");
  ok(p.recs.me.year.shown === 2026 && p.touched.includes("me"), "and the record remembers it");
  M.closePopCard();
  const q = player(p.recs);
  ok(p.play(60, DECEMBER) === 0 && q.play(60, DECEMBER) === 0 && q.play(60, JANUARY) === 0, "it does not come again, after a reload or in January either");
  ok(q.recs.me.year.y === 2027 && q.recs.me.year.ends[2026].km_down === 5000 && q.recs.me.year.shown === 2026, "the year is closed when January comes");
  q.recs.me.m.km_down = 9000;
  ok(q.m.debug.yearcard.current().year.down === 5000, "what is skied in January stays off the card");
}
{
  const p = player({ me: record(2900) });
  ok(p.play(60, DECEMBER) === 0 && p.m.handle.ready(), "under 3 km it only waits in the menu");
  const q = player({ me: record(0) });
  ok(q.m.handle.ready() && q.m.debug.yearcard.current().year.lifts === 1, "a lift ride alone is enough for the menu");
}
{
  const p = player({ me: record() });
  ok(p.play(60, AFTER) === 0 && !p.m.handle.ready(), "outside the season there is no card");
  ok(p.recs.me.year.y === 2027, "but the year is closed all the same");
}
{
  const p = player({ me: record() });
  p.play(2, "2026-12-31T21:59:50Z");
  p.recs.me.m.km_down = 6000;
  p.play(2, "2026-12-31T22:00:05Z");
  ok(p.recs.me.year.ends[2026].km_down === 6000, "the year is closed while playing over midnight");
  p.recs.me = record(7000);
  p.play(2, JANUARY);
  ok(p.recs.me.year?.ends[2026].km_down === 7000, "and in a record that arrives from another device");
}
{
  const HOURS = 3_600_000;
  const p = player({ me: record() });
  const play = (date, serverDate) => {
    p.server.off = true;
    p.server.at = serverDate === undefined ? 3000 : Date.parse(serverDate);
    p.play(3, date);
  };
  play(JANUARY, DECEMBER);
  play(JANUARY);
  p.server.status = "connecting";
  play(JANUARY, JANUARY);
  ok(!p.recs.me.year, "a device clock that the server does not confirm closes no year, nor one still waiting for the server");
  p.server.status = "online";
  play(JANUARY, JANUARY);
  ok(p.recs.me.year.y === 2027, "it is closed once they agree");
  p.recs.me.m.km_down = 9000;
  p.server.status = "offline";
  play(DECEMBER, DECEMBER);
  ok(p.recs.me.year.ends[2026].km_down === 5000, "offline, a clock that was set back does not throw the closed year away");
  p.server.status = "online";
  const slow = "2026-12-31T21:00:00Z";
  play(slow, new Date(Date.parse(slow) + 12 * HOURS).toISOString());
  ok(p.recs.me.year.ends[2026].km_down === 5000, "nor does one that is some hours slow, online");
  play(slow, slow);
  ok(p.recs.me.year.y === 2026, "a year closed too early opens again when the server says so");
  const q = player({ me: record() });
  q.server.status = "offline";
  q.play(3, JANUARY);
  ok(q.recs.me.year.ends[2026].km_down === 5000, "without a connection the year is closed by the device's clock");
}
{
  const p = player({ me: record() }, { live: false });
  p.play(60, JANUARY);
  ok(!p.recs.me.year, "a debug session writes nothing");
}
{
  const p = player({ me: record() });
  p.chat.isOpen = true;
  ok(p.play(60, DECEMBER) === 0, "it does not open over the field a player types in");
  p.chat.isOpen = false;
  ok(p.play(3, DECEMBER) === 0 && p.play(5, DECEMBER) === 1, "and comes when the field stays closed");
}
{
  const p = player({ me: record() });
  ok(p.play(60, DECEMBER, 14) === 0 && p.play(3, DECEMBER) === 1, "not at speed, but when the player stands");
  p.play(2, DECEMBER, 14);
  ok(!M.popCardOpen() && p.play(3, DECEMBER) === 1, "it gives way to a player who moves off, and comes back once");
  p.play(2, DECEMBER, 14);
  ok(p.play(5, DECEMBER) === 0, "and only once");
  p.recs.you = record();
  p.profiles.playing = { id: "you", name: "Pekka" };
  p.play(50, DECEMBER);
  p.play(2, DECEMBER, 14);
  ok(p.play(3, DECEMBER) === 1, "another character's card may come back as well");
  const q = player({ me: record() });
  q.play(50, DECEMBER);
  q.play(2, DECEMBER, 14);
  q.m.handle.show();
  M.closePopCard();
  ok(q.play(5, DECEMBER) === 0, "one that the player has opened by hand does not come back by itself");
}
{
  const p = player({ me: record() });
  p.ui.over = true;
  ok(p.play(60, DECEMBER) === 0, "not over a menu");
  p.ui.over = false;
  p.state.player.mode = "crashed";
  ok(p.play(3, DECEMBER) === 0, "nor on a player who lies fallen");
  p.state.player.mode = "walk";
  const other = M.popCard(document.createElement("div"), 10);
  other.show(false);
  ok(p.play(3, DECEMBER) === 0, "nor over another card");
  other.hide();
  const plate = document.querySelector;
  document.querySelector = () => ({});
  ok(p.play(3, DECEMBER) === 0, "nor in a race");
  document.querySelector = plate;
  p.state.time = 1439;
  ok(p.play(3, DECEMBER) === 0, "nor over the New Year show");
  p.state.time = NOON;
  ok(p.play(3, DECEMBER) === 1, "then it comes");
  const q = player({ me: record() }, { today: { due: () => true } });
  ok(q.play(60, DECEMBER) === 0, "and it lets the Today card go first");
}
{
  const p = player({ me: record(), you: record(8000) });
  p.play(50, DECEMBER);
  p.profiles.playing = { id: "you", name: "Pekka" };
  p.play(STEP, DECEMBER);
  ok(!M.popCardOpen() && p.play(40, DECEMBER) === 0, "another character does not see the first one's card");
  ok(p.play(8, DECEMBER) === 1 && p.recs.you.year.shown === 2026, "and gets their own");
}
{
  const cards = [];
  const make = document.createElement;
  document.createElement = (tag) => {
    const e = make(tag);
    cards.push(e);
    return e;
  };
  let shown = 0;
  let ready = true;
  const state = { time: NOON, player: { mode: "walk" }, stats: { money: 0 }, record: { distanceSkied: 0, drinks: 0, crashes: 0 } };
  const m = mountFeature(M.recap, state, { own: { debugOn: false }, handles: { yearcard: { ready: () => ready, show: () => shown++ } } });
  document.createElement = make;
  const card = cards.find((c) => String(c.className).includes("recap"));
  m.handle.soFar();
  ok(card.innerHTML.includes('data-a="year"'), "Day so far has a way to the card");
  card.onclick({ target: { closest: (sel) => (sel.includes("year") ? {} : null) } });
  ok(shown === 1, "and it opens it");
  ready = false;
  m.handle.soFar();
  ok(!card.innerHTML.includes('data-a="year"'), "but not when there is none");
}
{
  // the season reads the address once, so this needs a game of its own
  M = (await load()).M;
  globalThis.location = { search: "?date=2027-12-28", href: "http://localhost/" };
  const p = player({ me: { ...record(), year: { y: 2027, ends: {} } } });
  let opened = 0;
  for (let i = 0; i < 40; i++) {
    opened += p.play(3);
    M.closePopCard();
  }
  ok(opened === 1, `under a date moved by hand it opens once too (${opened})`);
  ok(p.recs.me.year.shown === undefined && p.touched.length === 0, "and the real book is left alone");
}

process.exit(bad ? 1 : 0);
