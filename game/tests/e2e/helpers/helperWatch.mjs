import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

// the run holds these itself, so a second copy loaded for a step would not share their state
const SHARED = ["./", "../lib.mjs", "../../../src/"].map((p) => path.resolve(import.meta.dirname, p));
const shared = (file) => SHARED.some((root) => file === root || file.startsWith(`${root}${path.sep}`));
const { cache } = createRequire(import.meta.url);
const changedIn = (files) => [...files].filter(([file, text]) => read(file) !== text).map(([file]) => file);

/**
 * Watches every module of ours that this process imports from now on. Node keeps the first version of a module URL for good.
 * A step's own helpers (imported by a module that has a query, as a step file does) are not shared with the run, so after
 * `reload` they are loaded anew if any of them has changed. `line` names the other modules that have changed on disk.
 */
export function helperWatch() {
  const kept = new Map();
  const own = new Map();
  let version = 0;
  registerHooks({
    resolve(specifier, context, next) {
      const found = next(specifier, context);
      const url = found.url;
      if (!url.startsWith("file:") || url.includes("?") || url.includes("/node_modules/")) return found;
      const file = fileURLToPath(url);
      const fresh = context.parentURL?.includes("?") && !context.conditions.includes("require") && !shared(file) && !kept.has(file);
      const loaded = fresh ? own : kept;
      if (!loaded.has(file)) loaded.set(file, read(file));
      return fresh ? { ...found, url: `${url}?own=${version}` } : found;
    },
  });
  return {
    reload() {
      // all of them: one that did not change may import one that did
      if (changedIn(own).length) {
        version += 1;
        // CommonJS is cached by file name, which the version is not part of
        for (const file of own.keys()) delete cache[file];
        own.clear();
      }
    },
    line() {
      const changed = changedIn(kept).map((file) => path.relative(process.cwd(), file));
      return changed.length
        ? `WARNING changed on disk since this run loaded it: ${changed.join(", ")}. The run keeps the old version; start a new run to use the new one.`
        : null;
    },
  };
}
