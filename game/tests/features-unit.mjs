// Node unit checks for the feature mechanism (src/features): mount order from `after`, publishing, flags,
// hook order within a phase, and the startup errors for a cycle or a missing name. Also checks the real
// feature files: unique ids, and every `after` names a feature or a system main.ts publishes.
//   node tests/features-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/features/resolve.ts"; export * from "./src/features/host.ts"; export { defineFeature } from "./src/features/context.ts";`,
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
const { topoOrder, nextReady, diagnose, FeatureHost, defineFeature } = M;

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

// ---- resolve.ts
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

// ---- host.ts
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
  // hooks: in mount order, moved by `after`; a throwing hook is dropped, the others keep running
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
  // one feature, several hooks in one phase: registration order kept, and `after` waits for all of them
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

// ---- the real feature files: ids unique, `after` names known (feature ids or names main.ts publishes)
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".feature.ts")) files.push(p);
  }
};
walk(path.join(ROOT, "src"));
const main = fs.readFileSync(path.join(ROOT, "src/main.ts"), "utf8");
const published = new Set([...main.matchAll(/host\.provide\("(\w+)"/g)].map((m) => m[1]));
const ids = new Map();
const afters = [];
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/defineFeature\(\s*"(\w+)"/g)) {
    ok(!ids.has(m[1]), `feature id "${m[1]}" is unique (${path.relative(ROOT, f)})`);
    ids.set(m[1], f);
  }
  for (const m of src.matchAll(/after: \[([^\]]*)\]/g)) for (const a of m[1].matchAll(/"(\w+)"/g)) afters.push([path.relative(ROOT, f), a[1]]);
}
for (const id of ids.keys()) ok(!published.has(id), `main.ts does not also publish feature id "${id}"`);
// ctx.get() at mount time only works for names in the feature's own `after` (the one before `mount(`, not a
// hook's). Code after the first `.then(` runs later, once a lazily loaded chunk arrives, so it is not counted.
const unlisted = [];
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const mountAt = src.indexOf("mount(");
  if (mountAt < 0) continue;
  const spec = /after: \[([^\]]*)\]/.exec(src.slice(0, mountAt));
  const listed = new Set(spec ? [...spec[1].matchAll(/"(\w+)"/g)].map((m) => m[1]) : []);
  const thenAt = src.indexOf(".then(", mountAt);
  const body = src.slice(mountAt, thenAt < 0 ? src.length : thenAt);
  for (const m of body.matchAll(/ctx\.get\("(\w+)"\)/g)) if (!listed.has(m[1])) unlisted.push(`${path.relative(ROOT, f)} → ${m[1]}`);
}
ok(unlisted.length === 0, `every ctx.get() at mount time names something in the feature's \`after\`${unlisted.length ? ": " + unlisted.join(", ") : ""}`);
const unknown = afters.filter(([, a]) => !ids.has(a) && !published.has(a));
ok(
  unknown.length === 0,
  `every \`after\` in ${files.length} feature files names a feature or a published system${unknown.length ? ": " + unknown.map(([f, a]) => `${f} → ${a}`).join(", ") : ""}`,
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
