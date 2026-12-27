import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

// start.ts imports it dynamically, only to run after the art style is in place: every player still loads it at once
const MAIN = /[\\/]src[\\/]main\.ts$/;
const LATE = /\.late\.feature\.ts$/;

export function eagerModules(): { plugin: Plugin; isEager: (id: string) => boolean } {
  let eager: Set<string> | null = null;
  const plugin: Plugin = {
    name: "eager-modules",
    apply: "build",
    // buildEnd runs once the module graph is complete and before chunking asks the group tests
    buildEnd() {
      const seen = new Set<string>();
      const stack = [...this.getModuleIds()].filter((id) => this.getModuleInfo(id)?.isEntry);
      const main = [...this.getModuleIds()].filter((id) => MAIN.test(id));
      if (stack.length && !main.length) this.error("eager-modules: src/main.ts is not in the build");
      stack.push(...main);
      while (stack.length) {
        const id = stack.pop() as string;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const dep of this.getModuleInfo(id)?.importedIds ?? []) stack.push(dep);
      }
      const late = [...seen].filter((id) => LATE.test(id));
      if (late.length) this.error(`eager-modules: code loaded at once imports a late feature: ${late.join(", ")}`);
      const built = new Set([...this.getModuleIds()].map((id) => path.resolve(id)));
      const lost = fs.globSync("src/**/*.late.feature.ts", { cwd: import.meta.dirname }).filter((f) => !built.has(path.resolve(import.meta.dirname, f)));
      if (main.length && lost.length) this.error(`eager-modules: late features that the build did not find: ${lost.join(", ")}`);
      eager = seen;
    },
  };
  // Without a graph (a dev server never chunks) everything counts as eager, which is the old behaviour.
  return { plugin, isEager: (id) => eager === null || eager.has(id) };
}
