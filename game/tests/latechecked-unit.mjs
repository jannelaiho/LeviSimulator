// Names what a feature that loads after the title does that a rename to *.late.feature.ts can change without any other test noticing:
// it uses a part of the game whose order is not kept, or it can be seen behind the title. Someone looks at each once and writes
// "checked, fine" with the reason into late-checked.json beside the feature file.
// `node tests/latechecked-unit.mjs kokko trulli` prints the same for features that still load at once, before moving them.
import { existsSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { anything } from "./helpers/featureCtx.mjs";
import { buildStage, bundleFeatures, installPage } from "./helpers/featureStage.mjs";
import { LISTS, WRAPPED } from "./helpers/startOrder.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
const CHECKED_FILE = "late-checked.json";
const GROUND = "setGroomedHook()";
const PEOPLE = "npcs.extras.push()";
const LONGEST_PATH = 4;

const KEPT = new Set([
  ...Object.entries(WRAPPED).flatMap(([name, keys]) => keys.map((k) => `${name}.${k} =`)),
  ...Object.entries(LISTS).flatMap(([name, keys]) => keys.map((k) => `${name}.${k}.push()`)),
]);
const ANY_ORDER = { "net.listenQuest()": "every listener of a quest hears each message" };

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
const features = [...M.FEATURES, ...M.LATE_FEATURES].filter((f) => f.mount);

/** Their methods refuse a stand-in for `this`. */
const hasOwnInsides = (v) => v instanceof Map || v instanceof Set || v instanceof WeakMap || ArrayBuffer.isView(v);

/** Mounts one feature and runs its frame hooks at the title. */
function look(feature) {
  const { own, state, pos } = newStage();
  const uses = new Set();
  const hooks = [];
  let mounting = true;
  let askedIfPlaying = false;
  const watched = (value, name, depth = 1) => {
    if (value === null || (typeof value !== "object" && typeof value !== "function") || depth > LONGEST_PATH || hasOwnInsides(value)) return value;
    return new Proxy(value, {
      get(t, k) {
        const v = Reflect.get(t, k);
        if (typeof k === "symbol" || !mounting) return v;
        const fixed = Object.getOwnPropertyDescriptor(t, k);
        if (fixed && !fixed.configurable && !fixed.writable) return v;
        if (k !== "push" && k !== "unshift" && !/^(add|register|listen)[A-Z]/.test(k)) return watched(v, `${name}.${k}`, depth + 1);
        return (...args) => {
          uses.add(`${name}.${k}()`);
          return Reflect.apply(v, t, args);
        };
      },
      set(t, k, v) {
        if (mounting && typeof v === "function") uses.add(`${name}.${String(k)} =`);
        t[k] = v;
        return true;
      },
    });
  };
  const seen = {};
  const get = (name) => (seen[name] ??= watched(own.get(name), name));
  const asked = () => {
    askedIfPlaying = true;
    return false;
  };
  const ctx = {
    ...own,
    get,
    maybe: get,
    playing: asked,
    active: asked,
    onFrame: (phase, fn) => hooks.push([phase, fn]),
  };
  for (const name of ["npcs", "world", "simWorld"]) ctx[name] = watched(own[name], name);
  for (const name of ["avatar", "rig", "drive", "controls", "hud", "ui", "gfx"]) ctx[name] = get(name);
  M.setGroomedHook(null);
  feature.mount(anything(ctx));
  mounting = false;
  if (M.groomedHook()) uses.add(GROUND);
  const always = new Set();
  for (const [phase, fn] of hooks) {
    askedIfPlaying = false;
    for (const paused of [true, false]) {
      const frame = {
        dt: 0.1,
        clock: 1,
        state,
        pos,
        paused,
        bg: false,
        get playing() {
          return asked();
        },
        get active() {
          return asked();
        },
      };
      try {
        fn(frame);
      } catch {
        // featurestart-unit reports what a hook throws
      }
    }
    if (!askedIfPlaying) always.add(`onFrame("${phase}")`);
  }
  return { uses, always };
}

const looks = new Map(features.map((f) => [f.id, look(f)]));
const users = new Map();
for (const [id, { uses }] of looks) for (const u of uses) users.set(u, [...(users.get(u) ?? []), id]);

const SHOWN = "can be seen behind the title";
function toCheck(id) {
  const { uses, always } = looks.get(id);
  const found = {};
  for (const u of uses) {
    if (u === PEOPLE || u === GROUND) found[u] = `${SHOWN}: it is asked for in every frame, also there`;
    else if (u.endsWith(".unshift()")) found[u] = "puts itself first in a list, also before what was there already";
    else if (!KEPT.has(u) && !ANY_ORDER[u] && users.get(u).length > 1)
      found[u] = `its order is not kept, and these use it too: ${users
        .get(u)
        .filter((x) => x !== id)
        .join(", ")}`;
  }
  for (const u of always) found[u] = `runs at the title too: it never asks \`playing\`, so a webcam opened there can show it`;
  return found;
}

const show = (found) =>
  Object.entries(found)
    .map(([u, why]) => `\n       ${u}  ${why}`)
    .join("");
const asked = process.argv.slice(2);
if (asked.length) {
  for (const id of asked) console.log(looks.has(id) ? `${id}:${show(toCheck(id)) || " nothing to check"}` : `${id}: no such feature is switched on`);
  process.exit(0);
}

const lateFiles = globSync("{src,../places/*/content}/**/*.late.feature.ts", { cwd: ROOT }).filter((f) => !f.includes("emptyContent"));
const read = new Map();
const checkedIn = (dir) => {
  if (!read.has(dir)) {
    const file = path.join(ROOT, dir, CHECKED_FILE);
    read.set(dir, existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  }
  return read.get(dir);
};
const idsIn = new Map();
for (const file of lateFiles) {
  const dir = path.dirname(file);
  for (const [, id] of readFileSync(path.join(ROOT, file), "utf8").matchAll(/defineFeature\(\s*"(\w+)"/g)) {
    idsIn.set(dir, [...(idsIn.get(dir) ?? []), id]);
    if (!looks.has(id)) continue;
    const found = toCheck(id);
    const checked = checkedIn(dir)[id] ?? {};
    const open = Object.fromEntries(Object.entries(found).filter(([u]) => !checked[u]?.trim()));
    ok(
      !Object.keys(open).length,
      `${id}: all that loading after the title can change was looked at${Object.keys(open).length ? `. Look at each, then add it with the reason it is fine to ${path.join(dir, CHECKED_FILE)}:${show(open)}` : ""}`,
    );
    const gone = Object.keys(checked).filter((u) => !found[u]);
    ok(!gone.length, `${id}: every checked line is still needed${gone.length ? `, remove from ${path.join(dir, CHECKED_FILE)}: ${gone.join(", ")}` : ""}`);
  }
}
for (const file of globSync(`{src,../places/*/content}/**/${CHECKED_FILE}`, { cwd: ROOT })) {
  const dir = path.dirname(file);
  const unknown = Object.keys(checkedIn(dir)).filter((id) => !(idsIn.get(dir) ?? []).includes(id));
  ok(!unknown.length, `${file} names features that load after the title from its own folder${unknown.length ? `, not ${unknown.join(", ")}` : ""}`);
}

const seenBy = (id, u) => u in toCheck(id);
ok(
  seenBy("bear", "drive.honkListeners.push()") && seenBy("photogoals", "phone.camera.momentsInFrame ="),
  "a list and a wrapped function that keep no order are seen",
);
ok(seenBy("xc", GROUND) && seenBy("kokko", PEOPLE), "what shapes the ground or draws people behind the title is seen");
ok(
  [...looks.values()].some((l) => l.always.size) && !looks.get("lostTourist").always.size,
  "a frame hook that never asks `playing` is told from one that does",
);
for (const u of [...KEPT, ...Object.keys(ANY_ORDER)])
  if (!u.startsWith("scores.") && !u.startsWith("quests.")) ok(users.has(u), `${u} is still used under that name`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
