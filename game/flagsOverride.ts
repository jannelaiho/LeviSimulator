/**
 * Vite plugin that lets a developer turn feature flags on or off without editing src/flags.ts.
 * A plain production build (`npm run build` with no VITE_FLAGS) passes src/flags.ts through untouched, so
 * players cannot switch anything on and a flag that is off still removes its code from the bundle. Every build
 * still checks that each flag is in the literal form, so a malformed one fails the build. Tests: tests/flags-unit.mjs.
 *
 *   VITE_FLAGS=npc_share,-mega_jumps npx vite build --outDir <dir>  build time: the literals in src/flags.ts are replaced,
 *                                                            so the override build is tree-shaken like any other
 *   VITE_FLAGS=npc_share npm run dev                              the same, as the dev server's starting values
 *   http://localhost:5173/?flags=npc_share,-mega_jumps            dev server only, read at page load
 *   https://<site>/?flags=<name>                                the deployed build, only for a flag in PREVIEW_FLAGS
 *
 * A name is the constant without `_ENABLED`, in lower case; `-name` turns a flag off, `name` or `+name` on.
 * Overrides reach the client only: the Worker bundles src/flags.ts itself and always runs the defaults.
 */
import path from "node:path";
import type { Plugin } from "vite";

/**
 * Flags a player may switch on with ?flags= in the deployed build, so an unfinished feature can be tried on the
 * live site. Their code stays in the bundle, so list a flag here only while it is being tried, and remove it again
 * once the flag ships on. Every other flag stays a literal, so its code is still dropped when it is off.
 */
export const PREVIEW_FLAGS: readonly string[] = ["screen_share"];

const FLAG_LINE = /^export const ([A-Z][A-Z0-9_]*)_ENABLED: boolean = (true|false);/gm;

/**
 * Parses "a,-b,+c" into { a: true, b: false, c: true }. Runs in Node for VITE_FLAGS and, as its source text,
 * in the browser for ?flags=, so it must stay self-contained.
 */
export function parseFlagList(list: string, known: string[]): { set: Record<string, boolean>; unknown: string[] } {
  const set: Record<string, boolean> = {};
  const unknown: string[] = [];
  for (const raw of list.split(",")) {
    let item = raw.trim().toLowerCase();
    if (!item) continue;
    const on = !item.startsWith("-");
    if (item.startsWith("-") || item.startsWith("+")) item = item.slice(1);
    item = item.replace(/-/g, "_");
    if (known.includes(item)) set[item] = on;
    else unknown.push(item);
  }
  return { set, unknown };
}

export function readFlags(code: string): Map<string, boolean> {
  const flags = new Map<string, boolean>();
  for (const m of code.matchAll(FLAG_LINE)) flags.set(m[1].toLowerCase(), m[2] === "true");
  // A flag written in another form would silently escape the override, so refuse to build instead.
  const exports = code.match(/^export /gm)?.length ?? 0;
  if (exports !== flags.size) {
    throw new Error(`src/flags.ts: every export must read "export const NAME_ENABLED: boolean = true|false;" (${exports} exports, ${flags.size} in that form)`);
  }
  return flags;
}

/**
 * What the plugin makes of src/flags.ts: null = leave the file as written. The form check runs on every call,
 * plain production builds included, so a malformed flag fails the build and not only an override build.
 */
export function transformFlags(
  code: string,
  serve: boolean,
  envList: string,
  log: (msg: string) => void = () => {},
  preview: readonly string[] = PREVIEW_FLAGS,
): string | null {
  const flags = readFlags(code);
  const known = [...flags.keys()];
  const fromEnv = parseFlagList(envList, known);
  if (fromEnv.unknown.length) {
    throw new Error(`VITE_FLAGS: unknown flag ${fromEnv.unknown.join(", ")}; known: ${known.join(", ")}`);
  }
  if (envList)
    log(
      `VITE_FLAGS overrides: ${Object.entries(fromEnv.set)
        .map(([n, on]) => (on ? n : `-${n}`))
        .join(", ")}`,
    );
  if (!serve && !envList) {
    if (!known.some((k) => preview.includes(k))) return null;
    // A plain build: only the preview flags read ?flags= at run time; everything else stays as written.
    const out = code.replace(FLAG_LINE, (line, name: string, def: string) =>
      preview.includes(name.toLowerCase()) ? `export const ${name}_ENABLED: boolean = __flagOverride(${JSON.stringify(name.toLowerCase())}, ${def});` : line,
    );
    return out + overrideHelper(known, preview);
  }
  const value = (name: string, def: string) => String(fromEnv.set[name.toLowerCase()] ?? def === "true");
  if (!serve) {
    const out = code.replace(FLAG_LINE, (_line, name: string, def: string) => `export const ${name}_ENABLED: boolean = ${value(name, def)};`);
    // An override build must never be mistaken for a release build, so it says so in the console.
    return out + `\nconsole.info(${JSON.stringify(`[flags] built with VITE_FLAGS=${envList}`)});\n`;
  }
  // Dev server: each flag reads ?flags= at page load. The helper is appended as hoisted declarations so the
  // file's line numbers stay as written.
  const out = code.replace(
    FLAG_LINE,
    (_line, name: string, def: string) => `export const ${name}_ENABLED: boolean = __flagOverride(${JSON.stringify(name.toLowerCase())}, ${value(name, def)});`,
  );
  return out + overrideHelper(known, preview);
}

/** The runtime half of ?flags=; on the dev server any flag, in a plain build only PREVIEW_FLAGS (and only to turn them on). */
function overrideHelper(known: string[], preview: readonly string[]): string {
  return `
var __flagUrl;
function __flagOverride(name, def) {
  if (typeof location === "undefined") return def;
  const preview = ${JSON.stringify(preview)}.includes(name);
  if (!import.meta.env.DEV && !preview) return def;
  if (!__flagUrl) {
    __flagUrl = __parseFlagList(new URLSearchParams(location.search).get("flags") ?? "", ${JSON.stringify(known)});
    if (__flagUrl.unknown.length) console.warn("[flags] unknown in ?flags=:", __flagUrl.unknown.join(", "));
  }
  if (!(name in __flagUrl.set)) return def;
  return import.meta.env.DEV || __flagUrl.set[name] ? __flagUrl.set[name] : def;
}
function __parseFlagList(list, known) {
  return (${parseFlagList.toString()})(list, known);
}
`;
}

export function flagsOverride(): Plugin {
  let flagsFile = "";
  let serve = false;
  let log: (msg: string) => void = () => {};
  const envList = process.env.VITE_FLAGS ?? "";
  return {
    name: "levi-flags-override",
    enforce: "pre",
    configResolved(config) {
      flagsFile = path.resolve(config.root, "src/flags.ts");
      serve = config.command === "serve";
      log = (msg) => config.logger.info(msg);
    },
    transform(code, id) {
      if (id.split("?")[0] !== flagsFile) return null;
      const out = transformFlags(code, serve, envList, log);
      return out === null ? null : { code: out, map: null };
    },
  };
}
