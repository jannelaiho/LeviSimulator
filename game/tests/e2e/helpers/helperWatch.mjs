import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/**
 * Notes every module of ours that this process imports from now on. Node keeps the first version of a module for good, so
 * `line` names those that have changed on disk since. A module imported with a query is loaded anew each time and left out.
 */
export function helperWatch() {
  const loaded = new Map();
  registerHooks({
    resolve(specifier, context, next) {
      const found = next(specifier, context);
      if (found.url.startsWith("file:") && !found.url.includes("?") && !found.url.includes("/node_modules/")) {
        const file = fileURLToPath(found.url);
        if (!loaded.has(file)) loaded.set(file, read(file));
      }
      return found;
    },
  });
  return {
    line() {
      const changed = [...loaded].filter(([file, text]) => read(file) !== text).map(([file]) => path.relative(process.cwd(), file));
      return changed.length
        ? `WARNING changed on disk since this run loaded it: ${changed.join(", ")}. The run keeps the old version; start a new run to use the new one.`
        : null;
    },
  };
}
