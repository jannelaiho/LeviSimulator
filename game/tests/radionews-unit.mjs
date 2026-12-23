import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/radio/surprises.ts"; export * from "./src/radio/scripts.ts"; export * from "./src/events/schedule.ts"; export * from "./src/events/kinds/registry.ts"; export { watch, gatherWorld } from "./src/radio/world.ts"; export { newState } from "./src/sim/state.ts"; export { wantedOf } from "./src/sim/wanted.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "__noModules" },
  banner: { js: "const __noModules = () => ({});" },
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

const silent = ["aurora", "luggage", "trulli"];
const kinds = [...M.registeredKinds().map((d) => d.kind), "celeb", "herd"];
ok(
  kinds.every((k) => silent.includes(k) || M.SURPRISE_NEWS[k]),
  "every surprise kind has news lines or is left out on purpose",
);

{
  const s = M.newState(0, 0, 1);
  const heard = () => {
    M.watch({}, s);
    const { crashes, crimes } = M.gatherWorld({}, s, null, 12, 0, "plain");
    return [crashes.length, crimes.length].join();
  };
  const wreck = { id: 1, name: "van", flip: false };
  s.drive = { current: 1, vehicles: [wreck] };
  s.time = 900;
  heard();
  wreck.flip = true;
  M.wantedOf(s).reason = "a stolen van";
  ok(heard() === "1,1", "a crash and a crime are news");
  s.time = 600;
  heard();
  s.time = 905;
  ok(heard() === "0,0", "news from before the clock was set back is not told as fresh later");
  wreck.flip = false;
  heard();
  wreck.flip = true;
  ok(heard() === "1,0", "a new crash after that is news again");
}

process.exit(bad ? 1 : 0);
