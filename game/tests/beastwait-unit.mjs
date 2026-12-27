import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.location = { href: "https://x.fi/", search: "" };
const swap = {
  "boot/newPage.ts": `export const mayOpenAgain = (_profiles, asked) => asked || globalThis.page.fresh; export const openPageAgain = async (how, id, filmSeen) => { globalThis.said.push("page " + how + " " + id + (filmSeen ? " film seen" : "")); return globalThis.page.answers; };`,
  "npc/beast/data.ts": `export const allBeastsHere = () => globalThis.beasts.here; export const loadOtherBeasts = () => globalThis.beasts.load();`,
  "ui/screens.ts": `export class LoadingScreen { constructor(m) { globalThis.said.push(m); } hide() { globalThis.said.push("hide"); } error(m, on) { globalThis.said.push("error " + m); globalThis.ways = on; } }`,
  "content/intro/index.ts": `export const playIntro = async () => { globalThis.said.push("intro"); await globalThis.film?.(); };`,
  "interiors/meetroom.ts": `export const MEET_ID = "meet";`,
};
const out = await buildArt({
  define: { "import.meta.env": "{}" },
  contents: `export { replayIntro, startTrip } from "./src/boot/trip.ts"; export { newState, serialize } from "./src/sim/index.ts";`,
  plugins: [
    {
      name: "stand-ins",
      setup(b) {
        for (const [file, contents] of Object.entries(swap)) b.onLoad({ filter: new RegExp(`/${file.replaceAll(".", "\\.")}$`) }, () => ({ contents }));
      },
    },
  ],
});
const { replayIntro, startTrip, newState, serialize } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};
const settled = () => new Promise((r) => setTimeout(r, 0));

const game = (saved) => {
  const trip = serialize(newState(120, 340));
  const any = () => new Proxy(() => {}, { get: () => any(), apply: () => undefined });
  const title = { shown: true, hide: () => (title.shown = false), show: () => (title.shown = true) };
  return {
    run: { playing: false, introPlaying: false, hotelStart: false, keepPlace: false },
    ...Object.fromEntries("controls net cover avatar npcs".split(" ").map((k) => [k, any()])),
    late: { here: true, ready: async () => {} },
    title,
    hud: { root: { style: {} }, toast: () => {} },
    world: { heightAt: () => 0 },
    f: { venues: [] },
    spawn: { x: 0, z: 0 },
    commands: [],
    rig: { snap: () => {} },
    renderer: {},
    gfx: { warm: async () => {} },
    profiles: {
      ensure: () => true,
      store: { active: { id: "own" } },
      activeSave: () => (saved ? trip : null),
      begin: () => globalThis.said.push("begin"),
      toTitle: () => globalThis.said.push("title"),
    },
    host: { get: () => any(), maybe: () => null },
  };
};

const begin = (saved, here = false) => {
  let done, fail;
  globalThis.said = [];
  globalThis.beasts = { here, load: () => new Promise((yes, no) => ((done = yes), (fail = no))) };
  const g = game(saved);
  const over = startTrip(g, !saved);
  return { g, over, arrive: () => done(), lose: () => fail(new Error("no line")) };
};
const said = () => globalThis.said.join();

{
  const t = begin(true);
  await settled();
  ok(said() === "Waking the animals…" && !t.g.run.playing, "a trip waits while animals are on their way");
  ok(!t.g.title.shown, "the title screen takes no keys meanwhile, so nobody else can be picked for this trip");
  await startTrip(t.g, false);
  ok(said() === "Waking the animals…", "a second start meanwhile does nothing");
  t.arrive();
  await t.over;
  ok(said() === "Waking the animals…,hide,begin" && t.g.run.playing && !t.g.run.introPlaying, "the trip begins once they are here");
}
{
  const t = begin(false);
  await settled();
  ok(said() === "intro,Waking the animals…", "a new trip shows its film first");
  t.lose();
  await settled();
  ok(said() === "intro,Waking the animals…,error no line" && !t.g.run.playing && !t.g.title.shown, "a failed download says so, and no trip begins behind it");
  await startTrip(t.g, false);
  ok(said() === "intro,Waking the animals…,error no line", "nor does a second start under the error");
  globalThis.ways.again();
  await settled();
  ok(said().endsWith("error no line,hide,Waking the animals…"), "trying again asks for the animals once more, without the film");
  t.arrive();
  await t.over;
  ok(said().endsWith("hide,begin") && t.g.run.playing, "and the trip begins when they come");
}
{
  const t = begin(true);
  await settled();
  t.lose();
  await settled();
  t.g.run.keepPlace = true;
  globalThis.ways.title();
  await t.over;
  ok(!t.g.run.keepPlace, "a trip that was to be carried on in place is forgotten on the way to the title");
  ok(
    said().endsWith("error no line,hide,title") && !t.g.run.playing && !t.g.run.introPlaying && t.g.title.shown,
    "or the player goes back to the title, where a start works again",
  );
}
{
  const t = begin(true);
  await settled();
  t.g.profiles.activeSave = () => serialize(newState(1, 2));
  t.arrive();
  await t.over;
  ok(!said().includes("begin") && !t.g.run.playing && t.g.title.shown, "a character imported meanwhile does not get this trip: back to the title screen");
}

const beginLate = (saved, page, change, atHotel = false) => {
  globalThis.said = [];
  globalThis.page = page;
  globalThis.beasts = { here: true, load: async () => {} };
  const asks = [];
  const g = game(saved);
  g.late = {
    here: false,
    ready: () => new Promise((yes, no) => asks.push({ arrive: () => ((g.late.here = true), yes()), lose: () => no(new Error("no file")) })),
  };
  change?.(g);
  return { g, asks, over: startTrip(g, !saved, atHotel) };
};
const TOLD = "error The rest of the game did not arrive. Check your connection and try again, or reload the page.";
{
  const t = beginLate(true, { fresh: true, answers: true });
  await settled();
  ok(said() === "Waking the village…" && !t.g.run.playing, "a trip waits while features are on their way");
  t.asks[0].arrive();
  await t.over;
  ok(said() === "Waking the village…,hide,begin" && t.g.run.playing, "and begins once they run");
}
{
  const t = beginLate(true, { fresh: true, answers: true });
  await settled();
  t.asks[0].lose();
  await settled();
  ok(
    said() === "Waking the village…,page play own" && !t.g.run.playing && t.g.run.introPlaying,
    "features that a release took away: the page opens again and plays on",
  );
}
{
  const t = beginLate(false, { fresh: false, answers: true });
  await settled();
  t.asks[0].lose();
  await settled();
  ok(said() === `intro,Waking the village…,${TOLD}` && !t.g.run.playing, "a page that was opened again already says what is wrong instead");
  globalThis.ways.again();
  await settled();
  t.asks[1].lose();
  await settled();
  ok(said().endsWith("Waking the village…,page fresh own film seen"), "trying again asks once more, then opens the page again, for the same new trip");
}
{
  const t = beginLate(true, { fresh: true, answers: false });
  await settled();
  t.asks[0].lose();
  await settled();
  ok(said() === `Waking the village…,page play own,${TOLD}`, "without a connection the page stays");
  globalThis.ways.again();
  await settled();
  t.asks[1].arrive();
  await t.over;
  ok(said().endsWith("hide,begin") && t.g.run.playing, "and the trip begins when the line is back");
}
{
  const t = beginLate(true, { fresh: true, answers: true }, (g) => (g.profiles.flyIn = true));
  await settled();
  t.asks[0].lose();
  await settled();
  ok(said().endsWith("page fly own"), "a flight to the village stays one in the new page");
}
{
  const t = beginLate(true, { fresh: true, answers: true }, null, true);
  await settled();
  t.asks[0].lose();
  await settled();
  ok(said().endsWith("page hotel own"), "and so does a start at the hotel");
}
{
  const t = beginLate(true, { fresh: true, answers: true }, (g) => (g.run.keepPlace = true));
  await settled();
  t.asks[0].lose();
  await settled();
  ok(said() === `Waking the village…,${TOLD}`, "a trip carried on in place is not moved to a new page by itself");
  globalThis.ways.again();
  await settled();
  t.asks[1].lose();
  await settled();
  ok(said().endsWith("page play own"), "only when the player asks again");
}
{
  const t = beginLate(true, { fresh: true, answers: false }, (g) => (g.late.broken = true));
  await settled();
  t.asks[0].lose();
  await settled();
  ok(
    said().endsWith("error A part of the game did not start. Try again, or reload the page."),
    "features that arrived and broke are not blamed on the connection",
  );
}
{
  globalThis.said = [];
  globalThis.page = { fresh: true, answers: true };
  globalThis.beasts = { here: false, load: () => Promise.reject(new Error("no line")) };
  const g = game(true);
  g.late = { here: false, ready: () => Promise.reject(new Error("no file")) };
  void startTrip(g, false);
  await settled();
  ok(said() === "Waking the animals…,error no line", "while animals are missing too the page stays, and says what their download said");
}
{
  const { setTimeout: real } = globalThis;
  let late;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms > 1000 ? ((late = () => fn(...rest)), 0) : real(fn, ms, ...rest));
  const t = beginLate(true, { fresh: false, answers: true });
  await settled();
  late();
  await settled();
  ok(said().endsWith(TOLD) && t.asks.length === 1, "a line that says nothing for a long time ends in words, not in waiting for ever");
  globalThis.setTimeout = real;
}

{
  const t = beginLate(false, { fresh: true, answers: true }, (g) => (g.run.filmSeen = "own"));
  await settled();
  t.asks[0].arrive();
  await t.over;
  ok(t.g.hud.root.style.display !== "none" && t.g.run.playing, "and the trip has its HUD");
  ok(
    said() === "Waking the village…,hide,begin" && !t.g.run.filmSeen,
    "the new page does not show the film a second time, and a later new trip shows it again",
  );
}

{
  const t = beginLate(false, { fresh: true, answers: true }, (g) => (g.run.filmSeen = "another"));
  await settled();
  t.asks[0].arrive();
  await t.over;
  ok(said().startsWith("intro,") && t.g.hud.root.style.display !== "none", "somebody else's new trip in that page gets its film");
}

const duringFilm = async (change) => {
  let end;
  globalThis.film = () => new Promise((r) => (end = r));
  const t = begin(false, true);
  await settled();
  change?.(t.g.profiles);
  end();
  await t.over;
  globalThis.film = undefined;
  return t.g;
};
const backAtTitle = (g) => said() === "intro,title" && !g.run.playing && !g.run.introPlaying && g.title.shown;
{
  const g = await duringFilm();
  ok(said() === "intro,begin" && g.run.playing, "a new trip begins after its film when the animals are here");
}
{
  const g = await duringFilm((p) => {
    p.store.active = { id: "imported" };
    p.activeSave = () => serialize(newState(1, 2));
  });
  ok(backAtTitle(g), "a character imported during the film keeps its save: back to the title screen, with the start forgotten");
}
{
  const g = await duringFilm((p) => (p.store.active = { id: "imported" }));
  ok(backAtTitle(g), "nor does one imported without a save get the new trip");
}
{
  const g = await duringFilm((p) => (p.activeSave = () => serialize(newState(1, 2))));
  ok(backAtTitle(g), "a newer trip brought to the same character during the film is kept");
}
{
  const logged = [];
  const { error } = console;
  console.error = (...a) => logged.push(a);
  globalThis.film = async () => {
    throw new Error("no scene");
  };
  const t = begin(false, true);
  await t.over;
  ok(said() === "intro,begin" && t.g.run.playing && !t.g.run.introPlaying, "a film that breaks is left out, and the trip begins");
  ok(
    logged[0]?.some((x) => x instanceof Error && x.message === "no scene"),
    "its error is logged",
  );
  const g = game(true);
  await replayIntro(g);
  ok(g.title.shown && !g.run.introPlaying && g.hud.root.style.display === "", "a film that breaks when watched again goes back to the title");
  console.error = error;
  globalThis.film = undefined;
}
process.exit(failed ? 1 : 0);
