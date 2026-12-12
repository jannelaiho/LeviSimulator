/**
 * Finds the modules the first page load needs: those reachable from the entry through static imports alone.
 *
 * The chunk groups in vite.config.ts claim modules by folder. A group claims every module that matches, so a
 * module reached only through `import()` was pulled into an eager group chunk and downloaded before the title
 * screen. Groups test `isEager` so they claim only start-up code, and Rolldown gives each `import()` target its
 * own chunk that loads when first used.
 */
import type { Plugin } from "vite";

export function eagerModules(): { plugin: Plugin; isEager: (id: string) => boolean } {
  let eager: Set<string> | null = null;
  const plugin: Plugin = {
    name: "eager-modules",
    apply: "build",
    // buildEnd runs once the module graph is complete and before chunking asks the group tests
    buildEnd() {
      const seen = new Set<string>();
      const stack = [...this.getModuleIds()].filter((id) => this.getModuleInfo(id)?.isEntry);
      while (stack.length) {
        const id = stack.pop() as string;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const dep of this.getModuleInfo(id)?.importedIds ?? []) stack.push(dep);
      }
      eager = seen;
    },
  };
  // Without a graph (a dev server never chunks) everything counts as eager, which is the old behaviour.
  return { plugin, isEager: (id) => eager === null || eager.has(id) };
}
