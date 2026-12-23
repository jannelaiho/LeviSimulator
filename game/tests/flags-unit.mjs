import { transform } from "esbuild";
import { build } from "./helpers/build.mjs";
import fs from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  entryPoints: [root + "flagsOverride.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  external: ["vite"],
  write: false,
  logLevel: "silent",
});
const { flagsOverride, parseFlagList, readFlags, transformFlags, PREVIEW_FLAGS } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);
const source =
  fs.readFileSync(root + "src/flags.ts", "utf8") +
  "\n/** test */\nexport const SPARE_ENABLED: boolean = false;\n/** test */\nexport const LATER_ENABLED: boolean = false;\n/** test */\nexport const KEPT_ENABLED: boolean = true;\n/** test */\nexport const STAYS_ENABLED: boolean = true;\n";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const throws = (f) => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const known = ["things", "voice", "weather_events"];
ok(same(parseFlagList("things", known), { set: { things: true }, unknown: [] }), "name turns a flag on");
ok(same(parseFlagList("+things", known), { set: { things: true }, unknown: [] }), "+name turns a flag on");
ok(same(parseFlagList("-voice", known), { set: { voice: false }, unknown: [] }), "-name turns a flag off");
ok(
  same(parseFlagList(" Things , -VOICE,weather-events ", known), { set: { things: true, voice: false, weather_events: true }, unknown: [] }),
  "spaces, case and hyphens are tolerated",
);
ok(same(parseFlagList("", known), { set: {}, unknown: [] }), "an empty list changes nothing");
ok(same(parseFlagList("things,nope,-gone", known).unknown, ["nope", "gone"]), "unknown names are reported");

const flags = readFlags(source);
ok(flags.size >= 3 && flags.get("spare") === false && flags.get("kept") === true, `src/flags.ts reads as ${flags.size} flags in the literal form`);

const untouched = transformFlags(source, false, "", undefined, ["later"]);
ok(
  untouched !== null && untouched.split("\n").filter((l) => l.startsWith("export const") && l.includes("__flagOverride")).length === 1,
  "a plain build (no VITE_FLAGS) rewrites only the preview flag and leaves the other flags as written",
);
ok(transformFlags("export const KEPT_ENABLED: boolean = true;\n", false, "") === null, "a plain build with no preview flag leaves the file untouched");
const plain = (await transform(transformFlags(source, false, "", undefined, ["later"]), { loader: "ts", format: "esm" })).code;
const runPlain = async (search) => {
  globalThis.location = { search };
  const code = plain.replace(/import\.meta\.env/g, "({ DEV: false })") + `\n// ${Math.random()}`;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
};
let pm = await runPlain("");
ok(pm.LATER_ENABLED === false && pm.KEPT_ENABLED === true && pm.SPARE_ENABLED === false, "a plain build keeps the defaults");
pm = await runPlain("?flags=later,spare,-kept");
ok(pm.LATER_ENABLED === true, "a plain build lets ?flags= switch a preview flag on");
ok(pm.SPARE_ENABLED === false && pm.KEPT_ENABLED === true, "a plain build ignores ?flags= for every other flag");
globalThis.location = { search: "?flags=-later" };
pm = await runPlain("?flags=-later");
ok(pm.LATER_ENABLED === false, "a plain build cannot switch a preview flag off either");
delete globalThis.location;

ok(
  throws(() => transformFlags(source, false, "nope")),
  "an unknown name in VITE_FLAGS fails the build",
);

process.env.VITE_FLAGS = "nope";
ok(
  throws(() => flagsOverride().configResolved({ root, command: "build", logger: console })),
  "an unknown name in VITE_FLAGS fails the build before any file imports a flag",
);
delete process.env.VITE_FLAGS;

const built = transformFlags(source, false, "spare,-kept");
ok(
  /^export const SPARE_ENABLED: boolean = true;$/m.test(built) && /^export const KEPT_ENABLED: boolean = false;$/m.test(built),
  "VITE_FLAGS swaps the literals",
);
ok(
  /^export const LATER_ENABLED: boolean = false;$/m.test(built) && /^export const STAYS_ENABLED: boolean = true;$/m.test(built),
  "flags not named keep their defaults",
);
ok(!/location|__flagOverride/.test(built), "an override build does not read the address");
ok(built.includes("[flags] built with VITE_FLAGS=spare,-kept"), "an override build says so in the console");

const malformed = [
  source + "\nexport const FOO_ENABLED = true;\n",
  source + "\nexport const FOO_ENABLED: boolean = !0;\n",
  source + "\nexport const FOO: boolean = true;\n",
  source + '\nexport { FOO_ENABLED } from "./foo";\n',
];
ok(
  malformed.every((code) => throws(() => transformFlags(code, false, ""))),
  "a malformed export fails a plain build too",
);
ok(
  malformed.every((code) => throws(() => transformFlags(code, true, ""))),
  "a malformed export fails the dev server",
);

const dev = (await transform(transformFlags(source, true, "later"), { loader: "ts", format: "esm" })).code;
const run = async (search) => {
  globalThis.location = { search };
  const code = dev.replace(/import\.meta\.env/g, "({ DEV: true })") + `\n// ${Math.random()}`;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
};
let m = await run("");
ok(m.LATER_ENABLED === true && m.SPARE_ENABLED === false && m.KEPT_ENABLED === true, "dev server: VITE_FLAGS sets the starting values");
const warn = console.warn;
console.warn = () => {};
m = await run("?debug&flags=spare,-kept,-later,nope");
console.warn = warn;
ok(m.LATER_ENABLED === false && m.SPARE_ENABLED === true && m.KEPT_ENABLED === false, "dev server: ?flags= overrides on top");
delete globalThis.location;

// Sorted flags with a blank line between them let two pull requests that each add a flag rebase without a conflict.
const real = fs.readFileSync(root + "src/flags.ts", "utf8");
const names = [...real.matchAll(/^export const ([A-Z][A-Z0-9_]*)_ENABLED/gm)].map((m) => m[1]);
ok(
  names.every((n, i) => i === 0 || names[i - 1] < n),
  `src/flags.ts lists its flags in alphabetical order (${names.join(" ")})`,
);
ok([...real.matchAll(/^export const [A-Z][A-Z0-9_]*_ENABLED.*\n(?!$|\n)/gm)].length === 0, "src/flags.ts has a blank line after every flag");

{
  const names = [...readFlags(fs.readFileSync(root + "src/flags.ts", "utf8")).keys()];
  const bad2 = PREVIEW_FLAGS.filter((n) => !names.includes(n));
  if (bad2.length) {
    console.log(`FAIL PREVIEW_FLAGS names no flag in src/flags.ts: ${bad2.join(", ")}`);
    process.exitCode = 1;
  } else console.log("PASS every PREVIEW_FLAGS entry is a real flag");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
