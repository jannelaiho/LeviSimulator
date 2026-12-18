import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export function packTarget(resolved: string, root: string, placeId: string): string | null {
  const posix = (p: string) => p.split(path.sep).join("/");
  const levi = `${posix(root)}/places/levi/`;
  const id = posix(resolved);
  if (placeId === "levi" || !id.startsWith(levi)) return null;
  const target = `${posix(root)}/places/${placeId}/${id.slice(levi.length)}`;
  if (!fs.existsSync(target)) throw new Error(`place pack "${placeId}" has no ${path.relative(root, target)}`);
  return target;
}

export function placePack(root: string, placeId: string): Plugin {
  return {
    name: "place-pack",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (placeId === "levi" || !importer) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!resolved) return null;
      try {
        return packTarget(resolved.id, root, placeId);
      } catch (e) {
        this.error(`${(e as Error).message} (imported by ${path.relative(root, importer)})`);
      }
    },
  };
}
