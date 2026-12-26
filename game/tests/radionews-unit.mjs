import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/radio/surprises.ts"; export * from "./src/radio/scripts.ts"; export * from "./src/events/schedule.ts"; export * from "./src/events/kinds/registry.ts"; export { CUFF_EMOTE, emoteToBits } from "./src/player/emotes.ts"; export { LOAD_EMOTE } from "./src/player/loadPose.ts"; export { gatherWorld, watch } from "./src/radio/world.ts"; export { wantedOf } from "./src/sim/wanted.ts"; export { newState } from "./src/sim/state.ts"; export { RadioSystem } from "./src/radio/index.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "noModules" },
  banner: { js: "const noModules = () => ({});" },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const h = (id, kind, start, end, surprise = true) => ({ id, kind, start, end, surprise });
const plan = [h("a", "blackout", 1000, 1100), h("b", "torch", 1000, 1100, false)];
const news = (now, done = new Set()) => M.surpriseNews(plan, now, done);
ok(news(999).length === 0, "nothing before the surprise starts");
ok(news(1000).length === 1 && news(1000)[0].kind === "blackout" && !news(1000)[0].over, "a running surprise is news, scheduled events are not");
ok(news(1050, new Set(["a"]))[0].over, "a surprise somebody dealt with is over");
ok(news(1100)[0].over && news(1279)[0].over, "an ended surprise stays news for a while");
ok(news(1280).length === 0, "old news is dropped");
const errand = [h("w", "wedding", 1000, 1100)];
ok(M.surpriseNews(errand, 1100, new Set()).length === 0, "an errand that may still be going is not called over");
ok(M.surpriseNews(errand, 1100, new Set(["w"]))[0].over, "a finished errand is over");

const item = (seed) => ({ kind: "news", seed, dur: 44, presenter: "unto" });
const read = (surprises, seed = 1) => M.scriptFor(item(seed), { ...M.EMPTY_WORLD, surprises }).map((l) => l.text);
const [now, over] = M.SURPRISE_NEWS.blackout;
ok(read([{ kind: "blackout", over: false }])[1] === now, "the bulletin leads with a running surprise");
ok(read([{ kind: "blackout", over: true }]).includes(over), "the bulletin reports an ended one");
const both = [
  { kind: "moose", over: true },
  { kind: "blackout", over: false },
];
ok(
  [1, 2, 3, 4, 5, 6, 7, 8].every((seed) => read(both, seed).includes(now)),
  "a running surprise wins over an ended one",
);
ok(read([{ kind: "luggage", over: false }]).length === read([]).length, "a surprise with no line is skipped");

const silent = ["aurora", "luggage", "trulli", "kokko"];
const kinds = [...M.registeredKinds().map((d) => d.kind), "celeb", "herd"];
ok(
  kinds.every((k) => silent.includes(k) || M.SURPRISE_NEWS[k]),
  "every surprise kind has news lines or is left out on purpose",
);

const trip = M.newState(0, 0);
const wiring = {};
const at = (time) => {
  trip.time = time;
  M.watch(wiring, trip);
  const w = M.gatherWorld(wiring, trip, null, 12, 0, "winter");
  return { crash: w.crashes[0], crime: w.crimes[0] };
};
trip.record = { crashes: 0 };
trip.player.mode = "drive";
trip.drive = { current: 1, vehicles: [{ id: 1, name: "van", flip: false }] };
at(1000);
trip.record.crashes = 1;
M.wantedOf(trip).reason = "theft";
ok(at(1000).crash?.ago === 0 && at(1000).crime?.ago === 0, "a crash and a crime are news at once");
ok(at(999.5).crash && at(1020).crash?.ago === 20, "a small correction of the shared clock keeps the news");
const back = at(700);
ok(!back.crash && !back.crime, "a clock set back past the news drops it");
const later = at(1000);
ok(!later.crash && !later.crime, "it does not come back as fresh when the clock gets there again");
trip.record.crashes = 2;
ok(at(1400).crash?.ago === 0, "a new crash is news again");
at(1800);
ok(!at(1410).crash, "an old crash is not fresh on a clock set back to just after it");
{
  const cuffed = (emote) => {
    const remotes = { map: new Map([[2, { cur: { flags: M.emoteToBits(emote) } }]]) };
    return M.gatherWorld({ ...wiring, net: { remotes } }, trip, null, 12, 0, "winter").crimes.some((c) => c.what.includes("poliisi"));
  };
  ok(cuffed(M.CUFF_EMOTE) && !cuffed(M.LOAD_EMOTE.skiBag), "a friend in handcuffs is in the news, one who carries a ski bag is not");
}

{
  const said = [];
  const radio = Object.create(M.RadioSystem.prototype);
  Object.assign(radio, { pref: { vol: 1, hinted: false, subs: true }, car: { bleed: {} }, cutT: 0, toastFn: (t) => said.push(t) });
  const hear = (taxi) => {
    radio.mix = { car: 1 };
    radio.tuneCar(0, 1, 1, taxi);
  };
  hear(true);
  ok(!said.length, "a taxi ride is too short for the radio's hint");
  hear(false);
  hear(false);
  ok(said.length === 1 && / is on\./.test(said[0]), "it comes once, in the first car after that");
}

process.exit(bad ? 1 : 0);
