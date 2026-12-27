import { build } from "./helpers/build.mjs";
import fs from "node:fs";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/features/resolve.ts"; export * from "./src/features/host.ts"; export { defineFeature } from "./src/features/context.ts"; export * from "./src/features/place.ts"; export * from "./src/features/pick.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { topoOrder, nextReady, diagnose, FeatureHost, defineFeature, Layered, placedList, placeNow, setPlace, pickFeatures } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const throws = (fn, re, m) => {
  try {
    fn();
    ok(false, `${m} (no error)`);
  } catch (e) {
    ok(re.test(String(e.message)), `${m}: ${e.message}`);
  }
};

const n = (id, ...after) => ({ id, after });
ok(
  topoOrder([n("a"), n("b"), n("c")])
    .map((x) => x.id)
    .join() === "a,b,c",
  "no constraints: input order kept",
);
ok(
  topoOrder([n("c", "a"), n("b"), n("a")])
    .map((x) => x.id)
    .join() === "b,a,c",
  "after moves a node behind its dependency, others stay",
);
ok(
  topoOrder([n("a", "zzz"), n("b")])
    .map((x) => x.id)
    .join() === "a,b",
  "names outside the list are ignored",
);
throws(() => topoOrder([n("a", "b"), n("b", "c"), n("c", "a")]), /cycle a → b → c → a/, "cycle is named");
ok(nextReady([n("a", "x"), n("b")], new Set(), (id) => id === "x")?.id === "a", "nextReady: first in input order whose deps are settled");
ok(nextReady([n("a", "x")], new Set(), () => false) === null, "nextReady: nothing ready");
ok(/"a" needs "nope"/.test(diagnose([n("a", "nope")], new Set(["a"]))), "diagnose: missing name");
ok(/cycle/.test(diagnose([n("a", "b"), n("b", "a")], new Set(["a", "b"]))), "diagnose: cycle");

const core = () => ({ debugOn: false });
const trace = [];
const feat = (id, after, extra = {}) => defineFeature(id, { after, mount: (ctx) => (trace.push(id), extra.mount ? extra.mount(ctx) : undefined) });
{
  trace.length = 0;
  const host = new FeatureHost(
    [feat("late", ["wheels"]), feat("early", []), feat("chain", ["late"]), defineFeature("off", false), feat("afterOff", ["off"])],
    core(),
  );
  host.start();
  ok(trace.join() === "early,afterOff", `start mounts what waits for nothing (or for a switched-off feature): ${trace}`);
  host.provide("net", 1);
  ok(trace.length === 2, "an unrelated name mounts nothing");
  host.provide("wheels", 2);
  ok(trace.join() === "early,afterOff,late,chain", `publishing mounts the waiting feature, then what waits for it: ${trace}`);
  ok(host.log.join() === "early,afterOff,=net,=wheels,late,chain", `log interleaves mounts and published names: ${host.log}`);
  host.finish(null);
  ok(true, "finish passes when everything mounted");
  throws(() => host.provide("wheels", 3), /published twice/, "publishing a name twice");
  throws(() => host.provide("late", 3), /feature id/, "main.ts cannot publish a feature's id");
}
{
  trace.length = 0;
  const host = new FeatureHost([feat("first", [])], core());
  host.start();
  host.provide("net", 1);
  host.finish(null);
  host.add([feat("cake", ["dogs"]), feat("dogs", ["net", "first"])]);
  ok(trace.join() === "first,dogs,cake", `add() mounts what came after the start, in the order it asks for: ${trace}`);
  throws(() => host.add([feat("lost", ["nobody"])]), /"lost" needs "nobody"/, "add() names a feature that cannot mount");
  throws(() => host.add([feat("first", [])]), /defined twice/, "add() refuses an id that is there already");
}
{
  globalThis.window = {};
  let late;
  const host = new FeatureHost(
    [
      feat("first", [], {
        mount: (ctx) => {
          late = ctx;
          ctx.debug("early", 1);
          ctx.debugGlobal("__leviEarly", 2);
        },
      }),
      feat("lazy", ["chunk"], { mount: (ctx) => ctx.debug("mountedLate", 5) }),
      defineFeature("waits", { after: ["chunk"], enabled: false }),
    ],
    { debugOn: true },
  );
  host.start();
  const levi = {};
  throws(() => host.finish(levi), /could not mount/, "finish names a feature still waiting");
  host.provide("chunk", 0);
  host.finish(levi);
  ok(levi.early === 1 && levi.mountedLate === 5 && window.__leviEarly === 2, "handles registered before finish are published by it");
  late.debug("late", 3);
  late.debugGlobal("__leviLate", 4);
  ok(levi.late === 3 && window.__leviLate === 4, "handles registered after finish are published at once");
  delete globalThis.window;
}
{
  const host = new FeatureHost(
    [defineFeature("tracks", { mount: () => ({ paw: 1 }) }), defineFeature("forest", { after: ["tracks"], mount: (ctx) => ({ got: ctx.get("tracks").paw }) })],
    core(),
  );
  host.start();
  ok(host.get("forest").got === 1, "a mount() result is published under the feature id and readable by later features");
  ok(host.maybe("phone") === undefined, "maybe() of an unpublished name is undefined");
  throws(() => host.get("phone"), /not published yet/, "get() of an unpublished name");
}
{
  const host = new FeatureHost([feat("a", ["b"]), feat("b", ["a"])], core());
  host.start();
  throws(() => host.finish(null), /cycle (a → b → a|b → a → b)/, "finish: a cycle is a startup error");
}
{
  const host = new FeatureHost([feat("a", ["missing"])], core());
  host.start();
  throws(() => host.finish(null), /"a" needs "missing"/, "finish: a missing dependency is a startup error");
  throws(() => host.require("a"), /not mounted yet \(waiting for: missing\)/, "require(): main.ts code that needs an unmounted feature");
  throws(() => host.require("ghost"), /unknown feature/, "require(): unknown feature");
}
throws(() => new FeatureHost([feat("a", []), feat("a", [])], core()), /defined twice/, "duplicate feature id");
{
  const ran = [];
  const hook = (id, after, opts) => defineFeature(id, { after, mount: (ctx) => ctx.onFrame("sky", () => ran.push(id), opts) });
  const host = new FeatureHost(
    [
      hook("x", []),
      hook("y", [], { after: ["z"] }),
      hook("z", []),
      defineFeature("boom", {
        mount: (ctx) =>
          ctx.onFrame("sky", () => {
            throw new Error("boom");
          }),
      }),
      defineFeature("p", {
        mount: (ctx) => {
          ctx.onPromptOverride((s) => (s.ice ? "ice" : null));
          ctx.onTick("beforeStep", (t) => ran.push("tick" + t.dt));
        },
      }),
    ],
    core(),
  );
  host.start();
  const err = console.error;
  let logged = 0;
  console.error = () => logged++;
  host.frame("sky", {});
  host.frame("sky", {});
  console.error = err;
  ok(ran.join() === "x,z,y,x,z,y", `frame hooks: mount order, y after z: ${ran}`);
  ok(logged === 1, "a throwing hook is logged once and turned off");
  host.frame("pose", {});
  ok(ran.length === 6, "a phase with no hooks runs nothing");
  host.tick("beforeStep", { dt: 0.05 });
  ok(ran[6] === "tick0.05", "tick hooks run");
  ok(host.promptOverride({ ice: true }) === "ice" && host.promptOverride({}) === null, "prompt override: first answer wins, null passes");
  throws(() => new FeatureHost([hook("q", [], { after: ["nobody"] })], core()).start(), /unknown feature "nobody"/, "hook after an unknown feature");
}
{
  const ran = [];
  const host = new FeatureHost(
    [
      defineFeature("late", { mount: (ctx) => ctx.onFrame("sky", () => ran.push("late"), { after: ["two"] }) }),
      defineFeature("two", {
        mount: (ctx) => {
          ctx.onFrame("sky", () => ran.push("a"));
          ctx.onFrame("sky", () => ran.push("b"), { after: ["other"] });
          ctx.onFrame("sky", () => ran.push("c"));
        },
      }),
      defineFeature("other", { mount: (ctx) => ctx.onFrame("sky", () => ran.push("o")) }),
    ],
    core(),
  );
  host.start();
  host.frame("sky", {});
  ok(ran.join() === "a,o,b,c,late", `two hooks of one feature in one phase: ${ran}`);
}
{
  const tag = (t, id, ...after) => ({ t, id, after });
  const got = topoOrder([tag(1, "a"), tag(2, "a", "b"), tag(3, "b"), tag(4, "a"), tag(5, "c", "a")])
    .map((x) => x.t)
    .join();
  ok(got === "1,3,2,4,5", `topoOrder: nodes sharing an id keep their order; after an id waits for all of its nodes: ${got}`);
}
{
  const done = [];
  const host = new FeatureHost(
    [1, 2, 3].map((i) => defineFeature("d" + i, { mount: (ctx) => ctx.onDispose(() => done.push(i)) })),
    core(),
  );
  host.start();
  host.dispose();
  ok(done.join() === "3,2,1", "dispose runs newest first");
}

{
  const picked = pickFeatures({
    "../b/b.feature.ts": defineFeature("b", { mount() {} }),
    "../../../places/levi/content/a.feature.ts": defineFeature("pack", { mount() {} }),
    "../b/a.late.feature.ts": defineFeature("a", { mount() {} }),
    "../b/a.g.feature.ts": defineFeature("ag", { mount() {} }),
  });
  ok(picked.map((f) => f.id).join() === "a,ag,b,pack", `a file that loads late is picked where its name without "late" would be: ${picked.map((f) => f.id)}`);
  ok(picked[0].file === "../b/a.feature.ts", `and carries that name: ${picked[0].file}`);
}
{
  const ran = [];
  const asked = [];
  const overriding = [];
  const naming = [];
  const at = {};
  const part = (id, file, after = [], extra = () => {}) => ({
    ...defineFeature(id, {
      after,
      mount(ctx) {
        at[id] = placeNow();
        ctx.onFrame("sky", () => ran.push(id));
        ctx.onPromptNote(() => (asked.push(id), null));
        ctx.onPromptOverride(() => (overriding.push(id), null));
        ctx.onPisteName(() => (naming.push(id), null));
        return extra(ctx);
      },
    }),
    file,
  });
  const host = new FeatureHost([part("b", "b"), part("d", "d", ["net"]), part("f", "f"), part("x", "x", ["f"])], core());
  host.start();
  const between = placeNow();
  host.provide("net", 1);
  host.finish(null);
  const end = placeNow();
  host.add([
    part("a", "a"),
    part("c", "c", ["net"]),
    part("e", "e", [], (ctx) => ctx.provide("wheels", 1)),
    part("g", "g", ["wheels", "x"]),
    part("h", "h", ["nobodyYet"]),
    part("i", "i", [], (ctx) => ctx.provide("nobodyYet", 1)),
    part("last", undefined),
    { ...defineFeature("offLate", false), file: "j" },
    part("k", "k", ["offLate"]),
  ]);
  host.frame("sky", {});
  host.promptNote({});
  host.promptOverride({});
  host.pisteName({});
  const byPlace = Object.keys(at).sort((p, q) => at[p] - at[q]);
  ok(host.log.join() === "b,f,x,=net,d,a,=wheels,e,=nobodyYet,i,h,k,g,c,last", `add() mounts in the order of the places: ${host.log}`);
  ok(byPlace.join() === "a,b,e,f,i,h,k,x,g,c,d,last", `each added feature has the place it would have had at the start: ${byPlace}`);
  ok(ran.join() === byPlace.join(), `frame hooks run in that order: ${ran}`);
  ok(overriding.join() === byPlace.join() && naming.join() === byPlace.join(), `prompt overrides and piste names too: ${overriding} / ${naming}`);
  ok(asked.join() === byPlace.join(), `prompt notes are asked in that order: ${asked}`);
  ok(at.b < between && between < at.d, "code between two mounts has a place between them");
  ok(at.c > between && at.c < at.d, "a feature that waited for a published name lands after the code that published it");
  ok(placeNow() > end && placeNow() > at.last, "afterwards the running code stands behind everything");
  let lazily = false;
  host.add([part("z", "e0", [], (ctx) => setTimeout(() => ctx.onFrame("sky", () => (lazily = ran.at(-1) === "last")), 0))]);
  ok(at.e < at.z && at.z < at.f, "a second add() finds its place too, behind what the first put in the same gap");
  await new Promise((done) => setTimeout(done, 1));
  ran.length = 0;
  host.frame("sky", {});
  ok(lazily, "a hook registered long after the mount runs last, as it would have");
}
{
  const made = [];
  const hook = (id, file, opts, n = 1) => ({
    ...defineFeature(id, {
      mount(ctx) {
        for (let i = 0; i < n; i++) ctx.onFrame("sky", () => made.push(id + (n > 1 ? i : "")), i === 0 ? opts : undefined);
      },
    }),
    file,
  });
  const together = new FeatureHost([hook("a", "a", { after: ["c"] }, 2), hook("b", "b"), hook("c", "c")], core());
  together.start();
  together.frame("sky", {});
  const want = made.join();
  made.length = 0;
  const apart = new FeatureHost([hook("b", "b"), hook("c", "c")], core());
  apart.start();
  apart.finish(null);
  apart.add([hook("a", "a", { after: ["c"] }, 2)]);
  apart.frame("sky", {});
  ok(want === "b,c,a0,a1" && made.join() === want, `a hook that waits for another feature's hooks: the same order together and apart: ${want} / ${made}`);
}
{
  setPlace(0);
  const pose = new Layered((under) => (said) => under()?.(said));
  ok(pose.get()("x") === undefined, "a wrapped function with no layer answers nothing");
  const wrap = (place, name) => {
    setPlace(place);
    const before = pose.get();
    pose.set((said) => `${before?.(said) ?? said}>${name}`);
  };
  wrap(1, "one");
  wrap(3, "three");
  setPlace(9);
  const top = pose.get();
  ok(top("x") === "x>one>three", `layers call down in start order: ${top("x")}`);
  ok(pose.get() === top, "reading again gives the same function: nothing is made per frame");
  wrap(2, "two");
  wrap(2, "two again");
  setPlace(9);
  ok(
    top("x") === "x>one>two>two again>three",
    `a layer of an earlier place lands under what was set before it, and the function read earlier sees it: ${top("x")}`,
  );
  setPlace(2.5);
  const between = pose.get();
  pose.set((said) => `${between(said)}>between`);
  setPlace(9);
  ok(pose.get()("x") === "x>one>two>two again>between>three", `a layer in the middle: ${pose.get()("x")}`);
  setPlace(2.5);
  pose.set(between);
  setPlace(9);
  ok(pose.get()("x") === "x>one>two>two again>three", `giving back from the middle leaves the layers above: ${pose.get()("x")}`);
  setPlace(3);
  const beforeMine = pose.get();
  pose.set(() => "mine");
  setPlace(9);
  ok(pose.get()("x") === "mine", "a layer that does not call down hides those under it");
  setPlace(3);
  pose.set(beforeMine);
  setPlace(9);
  ok(pose.get()("x") === "x>one>two>two again>three", `giving back what was read takes away only the layer set after reading: ${pose.get()("x")}`);
  pose.set(null);
  ok(pose.get()("x") === undefined, "null takes every layer away");
  const three = new Layered((under) => (said) => under()?.(said) ?? said);
  const reads = [1, 2, 3].map((place) => {
    setPlace(place);
    const before = three.get();
    three.set((said) => `${before(said)}>${place}`);
    return before;
  });
  setPlace(2);
  three.set(reads[1]);
  setPlace(9);
  ok(three.get()("x") === "x>1>3", `giving back takes away no layer of a later place that was set since: ${three.get()("x")}`);
  const bits = new Layered((under) => () => under()?.() ?? 0);
  ok(bits.get()() === 0, "the owner says what a wrapped function answers with no layer");

  const list = placedList();
  const item = (name) => ({ name });
  setPlace(1);
  list.push(item("one"));
  setPlace(3);
  list.push(item("three"), item("three b"));
  setPlace(2);
  ok(list.push(item("two")) === 4, "push answers the new length");
  setPlace(3);
  list.push(item("three c"));
  ok(list.map((x) => x.name).join() === "one,two,three,three b,three c", `a placed list keeps start order: ${list.map((x) => x.name)}`);
  ok(Array.isArray(list) && Object.keys(list).join() === "0,1,2,3,4", "and is an ordinary array to its readers");
  setPlace(0);
}

const unlistedGets = (src) => {
  const defineAt = src.indexOf("defineFeature(");
  if (defineAt < 0) return [];
  const own = src.slice(defineAt);
  const mountAt = own.search(/\bmount\s*[(:]/);
  if (mountAt < 0) return [];
  const spec = /after:\s*\[([^\]]*)\]/.exec(own.slice(0, mountAt));
  const listed = new Set(spec ? [...spec[1].matchAll(/"(\w+)"/g)].map((m) => m[1]) : []);
  const thenAt = own.indexOf(".then(", mountAt);
  const body = own.slice(mountAt, thenAt < 0 ? own.length : thenAt);
  return [...body.matchAll(/ctx\.get\(\s*"(\w+)"\s*\)/g)].map((m) => m[1]).filter((name) => !listed.has(name));
};
const sample = (after) =>
  `const show = (air) => air.mount(air.scene);\nexport default defineFeature("sample", { after: [${after}], mount(ctx) { ctx.get("net"); ctx.get("phone"); } });`;
ok(unlistedGets(sample('"net", "phone"')).join() === "", "a helper's mount() call above the feature does not hide its `after` list");
ok(unlistedGets(sample('"net"')).join() === "phone", "a name really missing from `after` is reported");

const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== "emptyContent") walk(p);
    } else if (e.name.endsWith(".feature.ts")) files.push(p);
  }
};
walk(path.join(ROOT, "src"));
for (const id of fs.readdirSync(path.join(ROOT, "../places")))
  if (fs.existsSync(path.join(ROOT, "../places", id, "content"))) walk(path.join(ROOT, "../places", id, "content"));
const bootDir = path.join(ROOT, "src/boot");
const main = [path.join(ROOT, "src/main.ts"), ...fs.readdirSync(bootDir).map((n) => path.join(bootDir, n))].map((f) => fs.readFileSync(f, "utf8")).join("\n");
const published = new Set([...main.matchAll(/host\.provide\(\s*"(\w+)"/g)].map((m) => m[1]));
const ids = new Map();
const afters = [];
const nodes = [];
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/defineFeature\(\s*"(\w+)"/g)) {
    ok(!ids.has(m[1]), `feature id "${m[1]}" is unique (${path.relative(ROOT, f)})`);
    ids.set(m[1], f);
    const spec = src.slice(m.index).split("mount")[0];
    const after = /after:\s*\[([^\]]*)\]/.exec(spec)?.[1] ?? "";
    nodes.push(n(m[1], ...[...after.matchAll(/"(\w+)"/g)].map((a) => a[1])));
  }
  for (const m of src.matchAll(/after:\s*\[([^\]]*)\]/g)) for (const a of m[1].matchAll(/"(\w+)"/g)) afters.push([path.relative(ROOT, f), a[1]]);
}
let order = "";
try {
  topoOrder(nodes);
} catch (e) {
  order = `: ${e.message}`;
}
const read = nodes.reduce((sum, { after }) => sum + after.length, 0);
ok(read > 100, `the \`after\` lists of ${nodes.length} features were read (${read} names)`);
ok(!order, `no loop between the features' \`after\` lists${order}`);
for (const id of ids.keys()) ok(!published.has(id), `main.ts does not also publish feature id "${id}"`);
const unlisted = files.flatMap((f) => unlistedGets(fs.readFileSync(f, "utf8")).map((name) => `${path.relative(ROOT, f)} → ${name}`));
ok(unlisted.length === 0, `every ctx.get() at mount time names something in the feature's \`after\`${unlisted.length ? ": " + unlisted.join(", ") : ""}`);
const isLate = (file) => file.endsWith(".late.feature.ts");
const lateIds = [...ids].filter(([, f]) => isLate(f)).map(([id]) => id);
ok(lateIds.length > 0, `features that load after the title were found: ${lateIds.join(", ")}`);
const tooEarly = afters.filter(([f, a]) => !isLate(f) && lateIds.includes(a));
ok(!tooEarly.length, `no feature that loads at once waits for one that loads after the title${tooEarly.map(([f, a]) => ` ${f} → ${a}`).join(",")}`);
const carriers = files.filter((f) => isLate(f) && /\.carry\(|onWorldLive\(/.test(fs.readFileSync(f, "utf8")));
ok(
  !carriers.length,
  `no late feature holds what the title screen needs (saves carried between devices, a moving title)${carriers.map((f) => ` ${f}`).join(",")}`,
);
const unknown = afters.filter(([, a]) => !ids.has(a) && !published.has(a));
ok(
  unknown.length === 0,
  `every \`after\` in ${files.length} feature files names a feature or a published system${unknown.length ? ": " + unknown.map(([f, a]) => `${f} → ${a}`).join(", ") : ""}`,
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
