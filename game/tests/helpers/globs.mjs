import fs from "node:fs";
import path from "node:path";

const CALL = /import\.meta\.glob(?:<[^()]*>)?\(\s*(\[[^\]]*\]|"[^"]*")\s*(?:,\s*(\{[^}]*\})\s*,?\s*)?\)/g;

/** Vite's `import.meta.glob` for a test's bundle: the files are looked up when the bundle is built. */
export const globs = {
  name: "globs",
  setup(b) {
    b.onLoad({ filter: /\/(?:src|places)\/.*\.ts$/ }, ({ path: file }) => {
      const source = fs.readFileSync(file, "utf8");
      if (!source.includes("import.meta.glob")) return;
      const dir = path.dirname(file);
      const imports = [];
      const contents = source.replace(CALL, (_all, patterns, options = "") => {
        const all = patterns.match(/"[^"]*"/g).map((p) => JSON.parse(p));
        const files = (some) => some.flatMap((p) => fs.globSync(p, { cwd: dir }));
        const left = new Set(files(all.filter((p) => p.startsWith("!")).map((p) => p.slice(1))));
        const found = files(all.filter((p) => !p.startsWith("!"))).filter((f) => !left.has(f));
        const name = /import:\s*"(\w+)"/.exec(options)?.[1];
        const entries = found.sort().map((f) => {
          const key = JSON.stringify(f.startsWith(".") ? f : `./${f}`);
          if (!/eager:\s*true/.test(options)) return `${key}: () => import(${key})${name ? `.then((m) => m.${name})` : ""}`;
          const as = `glob${imports.length}`;
          imports.push(`import * as ${as} from ${key};`);
          return `${key}: ${as}${name ? `.${name}` : ""}`;
        });
        return `{ ${entries.join(", ")} } as any`;
      });
      return { contents: `${contents}\n${imports.join("\n")}`, loader: "ts" };
    });
  },
};
