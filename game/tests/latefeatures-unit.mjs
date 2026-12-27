import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs({ storage: memStorage() });
const out = await build({
  stdin: {
    contents: `export { LateFeatures } from "./src/features/loadLate.ts"; export { mayOpenAgain, openPageAgain, takeStart } from "./src/boot/newPage.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stand-ins",
      setup(b) {
        b.onResolve({ filter: /^\.\/late$/ }, () => ({ path: "late", external: true }));
        b.onLoad({ filter: /\/ui\/screens\.ts$/ }, () => ({ contents: `export const leaveBehindLoading = (_text, go) => go();`, loader: "ts" }));
      },
    },
  ],
});
const { LateFeatures, mayOpenAgain, openPageAgain, takeStart } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const outcome = (p) =>
  p.then(
    () => "ok",
    (e) => e.message,
  );

{
  let asked = 0;
  let line = false;
  const added = [];
  const late = new LateFeatures({ add: (f) => added.push(f) }, async () => {
    asked++;
    if (!line) throw new Error("offline");
    return { LATE_FEATURES: ["cake"] };
  });
  ok((await outcome(late.ready())) === "offline" && !late.here && !added.length, "a failed download mounts nothing");
  line = true;
  const both = [late.ready(), late.ready()];
  await Promise.all(both);
  ok(late.here && added.length === 1 && asked === 2, "the next call asks again; two who wait at once share one download");
  await late.ready();
  ok(added.length === 1 && asked === 2, "features are mounted once");
}
{
  let asked = 0;
  let mounts = 0;
  const host = {
    add: () => {
      mounts++;
      throw new Error("broken");
    },
  };
  const late = new LateFeatures(host, async () => (asked++, { LATE_FEATURES: [] }));
  const logged = [];
  const { error } = console;
  console.error = (...a) => logged.push(a);
  await outcome(late.ready());
  console.error = error;
  ok(
    (await outcome(late.ready())) === "broken" && mounts === 1 && asked === 1 && !late.here,
    "features that break at the start are never mounted a second time",
  );
  ok(late.broken && logged.length === 1 && logged[0][1]?.message === "broken", "and that is logged once, with the error");
}
{
  const { setTimeout: real } = globalThis;
  const waits = [];
  globalThis.setTimeout = (fn, ms) => waits.push({ fn, ms });
  let asked = 0;
  const late = new LateFeatures({ add: () => {} }, async () => {
    asked++;
    throw new Error("gone");
  });
  const warned = [];
  const { warn } = console;
  console.warn = (...a) => warned.push(a);
  late.warm();
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => real(r, 0));
    waits.shift()?.fn();
  }
  console.warn = warn;
  ok(asked === 3, `a title screen left open asks a few times, not for ever: ${asked}`);
  ok(warned.length === 1 && warned[0][1]?.message === "gone", "and says so once at the end");
  globalThis.setTimeout = real;
}
{
  const real = performance.getEntriesByType;
  const opened = (type) => (performance.getEntriesByType = () => (type ? [{ type }] : []));
  const store = { active: { id: "own" }, isStored: () => true };
  opened("navigate");
  const alone = { store: { ...store, isStored: () => false } };
  ok(mayOpenAgain({ store }, false), "a page opened by hand may open itself again");
  ok(!mayOpenAgain(alone, false), "but not away from a character that storage did not take");
  opened("reload");
  ok(!mayOpenAgain({ store }, false), "and only once by itself");
  ok(mayOpenAgain({ store }, true), "again when the player asks");
  ok(!mayOpenAgain(alone, true), "though never away from a character that storage did not take");
  opened(null);
  ok(!mayOpenAgain({ store }, false), "nor by itself where the browser cannot tell");
  performance.getEntriesByType = real;
}
{
  let reloads = 0;
  globalThis.location = { href: "https://x.fi/", reload: () => reloads++ };
  globalThis.fetch = async () => ({ ok: true });
  ok((await openPageAgain("fly", "own", true)) && reloads === 1, "the page opens again when it answers");
  const start = takeStart();
  ok(start?.how === "fly" && start.id === "own" && start.filmSeen === true, "and carries the same start for the same character");
  globalThis.fetch = async () => Promise.reject(new Error("offline"));
  console.warn = () => {};
  ok(!(await openPageAgain("play", "own")) && reloads === 1, "without a connection it stays");
  {
    const { setTimeout: real } = globalThis;
    globalThis.setTimeout = (fn) => real(fn, 0);
    globalThis.fetch = (_url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("gave up"))));
    const stays = await Promise.race([openPageAgain("play", "own", false), new Promise((r) => real(r, 200, "never"))]);
    globalThis.setTimeout = real;
    ok(stays === false && reloads === 1, "nor does it wait for ever for a page that does not answer");
  }
  globalThis.fetch = async () => ({ ok: false });
  ok(!(await openPageAgain("play", "own")) && reloads === 1, "and while the server is in trouble");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
