// Mounts every feature file on stand-ins, once all at the start and then with some of them after the start, as the features that load
// after the title are. Everything that is chosen by start order has to come out in the same order.
import { readFileSync } from "node:fs";
import { anything } from "./helpers/featureCtx.mjs";
import { buildStage, bundleFeatures, installPage } from "./helpers/featureStage.mjs";

installPage();
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
process.on("unhandledRejection", () => {});
for (const level of ["warn", "error", "info"]) console[level] = () => {};

const { M } = await bundleFeatures("painted");
const newStage = buildStage(M);
const setup = ["../src/boot/setup.ts", "../src/main.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
const published = [...setup.matchAll(/host\.provide\(\s*"(\w+)"/g)].map((m) => m[1]);
const everyFeature = [...M.FEATURES, ...M.LATE_FEATURES].sort((a, b) => M.fileOrder(a.file, b.file));
const lateNow = new Set(M.LATE_FEATURES.map((f) => f.id));

const WRAPPED = { avatar: ["emote", "toss"], net: ["emoteBits", "mountBits", "onWelcome", "onRename"] };
const LISTS = { wheels: ["emoteExtras", "equipExtras"], quests: ["sections"], scores: ["extras"] };

/** The game's own objects that hold what features wrap and add to, on stand-ins. */
function realParts(own) {
  M.setPlace(0);
  const world = own.world;
  return {
    avatar: new M.Avatar(world.features),
    net: new M.Net(anything({ scene: own.scene, world })),
    wheels: new M.Wheels(anything()),
    quests: new M.QuestSystem(anything({ world, scene: own.scene })),
    scores: new M.Scores(anything({ charIds: () => [] })),
  };
}

/** Mounts `features` through a real host, those in `late` after the start, and reports the order of all that start order decides. */
function orderWith(late, { keepFile = true } = {}) {
  M.registered.length = 0;
  M.counterExtras.length = 0;
  const { own } = newStage();
  const parts = realParts(own);
  const idAt = new Map();
  const owner = new Map();
  const failed = [];
  const viewFor = (id) => {
    const views = {};
    const view = (name, kept) => {
      const shared = own.get(name);
      views[name] = new Proxy(shared, {
        get: (t, k) => (kept.includes(k) ? parts[name][k] : t[k]),
        set(t, k, v) {
          if (kept.includes(k)) {
            if (typeof v === "function" && !owner.has(v)) owner.set(v, id);
            parts[name][k] = v;
          } else t[k] = v;
          return true;
        },
      });
    };
    for (const [name, keys] of Object.entries({ ...WRAPPED, ...LISTS })) view(name, keys);
    return views;
  };
  const added = () => [M.counterExtras, ...Object.entries(LISTS).flatMap(([name, keys]) => keys.map((k) => parts[name][k]))];
  const ownAdded = (id) => {
    for (const list of added()) for (const item of list) if (!owner.has(item)) owner.set(item, id);
  };
  ownAdded("boot");
  const onStandIns = (f) => ({
    ...f,
    file: keepFile ? f.file : undefined,
    mount: f.mount
      ? (ctx) => {
          idAt.set(M.placeNow(), f.id);
          const views = viewFor(f.id);
          const get = (name) => views[name] ?? own.get(name);
          const { avatar, ...mine } = { ...own, ...ctx, avatar: views.avatar, get, maybe: get };
          try {
            f.mount(anything({ ...mine, avatar }));
          } catch (e) {
            failed.push(`${f.id} (${e.message})`);
          }
          ownAdded(f.id);
        }
      : null,
  });
  const host = new M.FeatureHost(everyFeature.filter((f) => !late.has(f.id)).map(onStandIns), {});
  host.start();
  for (const name of published) host.provide(name, {});
  host.finish(null);
  host.add(everyFeature.filter((f) => late.has(f.id)).map(onStandIns));

  const by = (asked) => asked.map((a) => idAt.get(a.place) ?? `?${a.place}`);
  const actionsBy = M.registered.map((a) => [a.priority, idAt.get(M.placeOfAction(a))]);
  const report = { actions: M.registered.map((a) => a.id), overrides: by(host.prompts), notes: by(host.notes), "piste names": by(host.pistes) };
  for (const [phase, hooks] of host.frameHooks) report[`frame ${phase}`] = hooks.map((h) => h.id);
  for (const [phase, hooks] of host.tickHooks) report[`step ${phase}`] = hooks.map((h) => h.id);
  for (const [name, keys] of Object.entries(WRAPPED))
    for (const key of keys) report[`${name}.${key}`] = parts[name][`${key}Layers`].layers.map((x) => owner.get(x.fn));
  for (const [name, keys] of Object.entries(LISTS)) for (const key of keys) report[`${name}.${key}`] = parts[name][key].map((x) => owner.get(x));
  report["counter rows"] = M.counterExtras.map((x) => owner.get(x));
  const hookAfter = [...host.frameHooks.values(), ...host.tickHooks.values()].flat().map((h) => [h.id, h.after]);
  return { report, actionsBy, hookAfter, failed: failed.sort(), mounted: host.log.filter((n) => !n.startsWith("=")) };
}

const differences = (a, b) =>
  Object.keys({ ...a, ...b }).flatMap((k) => {
    const [x, y] = [a[k] ?? [], b[k] ?? []];
    const at = x.findIndex((v, i) => v !== y[i]);
    return at < 0 && x.length === y.length
      ? []
      : [`${k}: at ${at} ${x.slice(Math.max(0, at), at + 4).join(" ")} | ${y.slice(Math.max(0, at), at + 4).join(" ")}`];
  });

const atOnce = orderWith(new Set());
const waitsFor = new Map(everyFeature.map((f) => [f.id, [...f.after]]));
for (const [id, after] of atOnce.hookAfter) waitsFor.get(id).push(...after);

/** A feature that others wait for cannot come after them, so those that wait for a late one, or put a hook behind its hooks, are late too. */
const withThoseWaiting = (late) => {
  const out = new Set(late);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [id, after] of waitsFor)
      if (!out.has(id) && after.some((a) => out.has(a))) {
        out.add(id);
        grew = true;
      }
  }
  return out;
};

const counts = Object.entries(atOnce.report)
  .map(([k, v]) => `${k} ${v.length}`)
  .join(", ");
ok(
  atOnce.mounted.length > 150 && !atOnce.failed.length,
  `${atOnce.mounted.length} features mounted together on stand-ins, ${atOnce.failed.length} did not get through: ${atOnce.failed.join(", ")}`,
);
for (const [k, least] of Object.entries({
  actions: 150,
  notes: 10,
  overrides: 8,
  "frame late": 10,
  "avatar.emote": 10,
  "net.emoteBits": 8,
  "net.onWelcome": 8,
  "wheels.equipExtras": 3,
  "quests.sections": 2,
  "scores.extras": 2,
  "counter rows": 5,
}))
  ok((atOnce.report[k]?.length ?? 0) >= least, `the stand-ins see what start order decides: ${k} ${atOnce.report[k]?.length ?? 0} (at least ${least})`);
const mountedAt = new Map(atOnce.mounted.map((id, i) => [id, i]));
const pairs = atOnce.actionsBy
  .slice(1)
  .map((b, i) => [atOnce.actionsBy[i], b])
  .filter(([a, b]) => a[0] === b[0] && a[1] !== b[1]);
const wrongWay = pairs.filter(([a, b]) => mountedAt.get(a[1]) > mountedAt.get(b[1]));
ok(
  pairs.length > 50 && !wrongWay.length,
  `of two features' actions of equal priority the one mounted first goes first: ${pairs.length} pairs, wrong: ${wrongWay.map(([a, b]) => `${a[1]} ${b[1]}`).join(", ")}`,
);
ok(new Set(atOnce.report.actions).size === atOnce.report.actions.length, "every action is listed once");
console.log(`     ${counts}`);

const waitedFor = new Set([...waitsFor.values()].flat());
const nothingWaitsFor = everyFeature.map((f) => f.id).filter((id) => !waitedFor.has(id));
{
  const { avatar, net, ...holders } = realParts(newStage().own);
  const SAMPLES = { emote: ["pose", "walk", 7], toss: ["pose", "walk"], emoteBits: [], mountBits: [], onWelcome: ["levi", true], onRename: ["Old", "New"] };
  for (const [part, keys] of [
    [avatar, WRAPPED.avatar],
    [net, WRAPPED.net],
  ])
    for (const key of keys) {
      const heard = [];
      const wrap = (place, name) => {
        M.setPlace(place);
        const before = part[key];
        part[key] = (...args) => {
          heard.push(`${name}(${args.join()})`);
          return before?.(...args) || (name === "three" ? 3 : 0);
        };
      };
      wrap(3, "three");
      wrap(2, "two");
      M.setPlace(9);
      const said = SAMPLES[key].join();
      const answer = part[key](...SAMPLES[key]);
      ok(
        heard.join(" ") === `three(${said}) two(${said})` && answer === (key.startsWith("on") ? answer : 3),
        `${key}: a wrapper of an earlier place lands under the later one, and what is passed gets through: ${heard.join(" ")}`,
      );
    }
  const lists = Object.entries(LISTS).flatMap(([name, keys]) => keys.map((key) => [`${name}.${key}`, holders[name][key]]));
  for (const [name, list] of [...lists, ["counter rows", M.counterExtras]]) {
    const before = list.length;
    const [first, second] = [() => {}, () => {}];
    M.setPlace(3);
    list.push(second);
    M.setPlace(2);
    list.push(first);
    ok(list.indexOf(second) === list.indexOf(first) + 1 && list.length === before + 2, `${name}: an item of an earlier place goes before the later one`);
    list.length = before;
  }
  M.setPlace(0);
}

const every = (n, from) => new Set(everyFeature.filter((_, i) => i % n === from).map((f) => f.id));
const splits = {
  "the features that load after the title today": lateNow,
  "every feature": new Set(everyFeature.map((f) => f.id)),
  "every second feature": withThoseWaiting(every(2, 0)),
  "the other half": withThoseWaiting(every(2, 1)),
  "every seventh feature": withThoseWaiting(every(7, 3)),
  "the features nothing waits for": new Set(nothingWaitsFor),
  "a third of those": new Set(nothingWaitsFor.filter((_, i) => i % 3 === 0)),
  "another third": new Set(nothingWaitsFor.filter((_, i) => i % 3 === 1)),
};
for (const [name, late] of Object.entries(splits)) {
  const split = orderWith(late);
  const diff = [
    ...differences(atOnce.report, split.report),
    ...(split.failed.join() === atOnce.failed.join() ? [] : [`did not get through: ${split.failed.join(" ")}`]),
  ];
  ok(!diff.length, `${name} (${late.size}) mounted after the start: all in the order of mounting together${diff.map((d) => `\n       ${d}`).join("")}`);
  ok(split.mounted.slice(-late.size).every((id) => late.has(id)) || late.size === everyFeature.length, `${name}: they did mount after the others`);
}

const appended = orderWith(lateNow, { keepFile: false });
ok(differences(atOnce.report, appended.report).length > 0, "this test sees the difference when late features are only added at the end");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
