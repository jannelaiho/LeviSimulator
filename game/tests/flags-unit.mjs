// Node unit checks for the feature flag override (flagsOverride.ts): the VITE_FLAGS / ?flags= parser, that a plain
// production build leaves src/flags.ts untouched, and that a malformed flag fails every build.
//   node tests/flags-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// flagsOverride.ts is TypeScript, so it is bundled in memory with esbuild (a vite dependency).
import { build, transform } from "esbuild";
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
const { parseFlagList, readFlags, transformFlags } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
// Two held-back flags of the checks' own: the real ones are switched on one by one as their features ship.
const source =
  fs.readFileSync(root + "src/flags.ts", "utf8") +
  "\n/** test */\nexport const SPARE_ENABLED: boolean = false;\n/** test */\nexport const LATER_ENABLED: boolean = false;\n";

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
ok(flags.size >= 20 && flags.get("spare") === false && flags.get("voice") === true, `src/flags.ts reads as ${flags.size} flags in the literal form`);

ok(transformFlags(source, false, "") === null, "a plain build (no VITE_FLAGS) leaves src/flags.ts untouched");
ok(
  throws(() => transformFlags(source, false, "nope")),
  "an unknown name in VITE_FLAGS fails the build",
);

const built = transformFlags(source, false, "spare,-voice");
ok(
  /^export const SPARE_ENABLED: boolean = true;$/m.test(built) && /^export const VOICE_ENABLED: boolean = false;$/m.test(built),
  "VITE_FLAGS swaps the literals",
);
ok(
  /^export const LATER_ENABLED: boolean = false;$/m.test(built) && /^export const LOOT_ENABLED: boolean = true;$/m.test(built),
  "flags not named keep their defaults",
);
ok(!/location|__flagOverride/.test(built), "an override build does not read the address");
ok(built.includes("[flags] built with VITE_FLAGS=spare,-voice"), "an override build says so in the console");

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

// The dev output is still TypeScript (": boolean"), so strip the types before running it.
const dev = (await transform(transformFlags(source, true, "later"), { loader: "ts", format: "esm" })).code;
const run = async (search) => {
  globalThis.location = { search };
  const code = dev.replace(/import\.meta\.env/g, "({ DEV: true })") + `\n// ${Math.random()}`;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
};
let m = await run("");
ok(m.LATER_ENABLED === true && m.SPARE_ENABLED === false && m.VOICE_ENABLED === true, "dev server: VITE_FLAGS sets the starting values");
const warn = console.warn;
console.warn = () => {};
m = await run("?debug&flags=spare,-voice,-later,nope");
console.warn = warn;
ok(m.LATER_ENABLED === false && m.SPARE_ENABLED === true && m.VOICE_ENABLED === false, "dev server: ?flags= overrides on top");
delete globalThis.location;

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
