import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

export function packTarget(resolved: string, root: string, placeId: string): string | null {
  const posix = (p: string) => p.split(path.sep).join("/");
  const levi = `${posix(root)}/places/levi/`;
  const id = posix(resolved);
  if (placeId === "levi" || !id.startsWith(levi)) return null;
  const rel = id.slice(levi.length);
  const target = `${posix(root)}/places/${placeId}/${rel}`;
  if (fs.existsSync(target)) return target;
  if (rel.startsWith("content/")) {
    const empty = `${posix(root)}/game/src/place/emptyContent/${rel.slice("content/".length)}`;
    if (fs.existsSync(empty)) return empty;
  }
  throw new Error(`place pack "${placeId}" has no ${path.relative(root, target)}`);
}

const CONTENT_GLOB = "places/levi/content/";

export function packContentGlob(code: string, placeId: string): string {
  return placeId === "levi" ? code : code.replaceAll(CONTENT_GLOB, `places/${placeId}/content/`);
}

export function placePack(root: string, placeId: string): Plugin {
  return {
    name: "place-pack",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]src[\\/](features[\\/](registry|late)|minigames[\\/]games)\.ts$/.test(id)) return null;
      const next = packContentGlob(code, placeId);
      return next === code ? null : next;
    },
    async resolveId(source, importer, options) {
      if (!importer) return null;
      if (
        !source.startsWith(".") &&
        !path.isAbsolute(source) &&
        importer
          .split(path.sep)
          .join("/")
          .startsWith(`${root.split(path.sep).join("/")}/places/`)
      ) {
        return this.resolve(source, path.join(root, "game", "src", "main.ts"), { ...options, skipSelf: true });
      }
      if (placeId === "levi") return null;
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
