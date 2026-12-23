import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
globalThis.location = { href: "https://x.fi/", search: "" };
const swap = {
  "npc/beast/data.ts": `export const allBeastsHere = () => globalThis.beasts.here; export const loadOtherBeasts = () => globalThis.beasts.load();`,
  "ui/screens.ts": `export class LoadingScreen { constructor(m) { globalThis.said.push(m); } hide() { globalThis.said.push("hide"); } error(m) { globalThis.said.push("error " + m); } }`,
  "content/intro/index.ts": `export const playIntro = async () => globalThis.said.push("intro");`,
  "interiors/meetroom.ts": `export const MEET_ID = "meet";`,
};
const out = await buildArt({
  contents: `export { startTrip } from "./src/boot/trip.ts"; export { newState, serialize } from "./src/sim/index.ts";`,
  plugins: [
    {
      name: "stand-ins",
      setup(b) {
        for (const [file, contents] of Object.entries(swap)) b.onLoad({ filter: new RegExp(`/${file.replaceAll(".", "\\.")}$`) }, () => ({ contents }));
      },
    },
  ],
});
const { startTrip, newState, serialize } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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
    ...Object.fromEntries("hud controls net cover avatar npcs".split(" ").map((k) => [k, any()])),
    title,
    world: { heightAt: () => 0 },
    f: { venues: [] },
    spawn: { x: 0, z: 0 },
    commands: [],
    rig: { snap: () => {} },
    renderer: {},
    gfx: { warm: async () => {} },
    profiles: { ensure: () => true, activeSave: () => (saved ? trip : null), begin: () => globalThis.said.push("begin") },
    host: { get: () => any(), maybe: () => null },
  };
};

const begin = (saved) => {
  let done, fail;
  globalThis.said = [];
  globalThis.beasts = { here: false, load: () => new Promise((yes, no) => ((done = yes), (fail = no))) };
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
  await t.over;
  ok(said() === "intro,Waking the animals…,error no line" && !t.g.run.playing && !t.g.title.shown, "a failed download says so, and no trip begins behind it");
}
{
  const t = begin(true);
  await settled();
  t.g.profiles.activeSave = () => serialize(newState(1, 2));
  t.arrive();
  await t.over;
  ok(!said().includes("begin") && !t.g.run.playing && t.g.title.shown, "a character imported meanwhile does not get this trip: back to the title screen");
}
process.exit(failed ? 1 : 0);
