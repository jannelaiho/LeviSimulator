import { readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export const PREVIEW_FLAGS: readonly string[] = [];

const FLAG_LINE = /^export const ([A-Z][A-Z0-9_]*)_ENABLED: boolean = (true|false);/gm;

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
  const out = code.replace(
    FLAG_LINE,
    (_line, name: string, def: string) => `export const ${name}_ENABLED: boolean = __flagOverride(${JSON.stringify(name.toLowerCase())}, ${value(name, def)});`,
  );
  return out + overrideHelper(known, preview);
}

// In a plain build only PREVIEW_FLAGS can be overridden, and only to turn them on.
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
      // With no flag imported anywhere, `transform` never runs, and an unknown name would pass unnoticed.
      if (envList) transformFlags(readFileSync(flagsFile, "utf8"), serve, envList);
    },
    transform(code, id) {
      if (id.split("?")[0] !== flagsFile) return null;
      const out = transformFlags(code, serve, envList, log);
      return out === null ? null : { code: out, map: null };
    },
  };
}
