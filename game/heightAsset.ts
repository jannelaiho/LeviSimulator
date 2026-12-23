import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { packHeights } from "./src/world/heightPack.ts";

const EMPTY = "PACKED_HEIGHTS: string | null = null;";

/** Packs the place's height map into a hashed file under /assets, which is sent compressed and cached for a year. */
export function heightAsset(world: string): Plugin {
  let file = "";
  let dir = "";
  return {
    name: "height-asset",
    enforce: "pre",
    apply: "build",
    configResolved(config) {
      file = path.resolve(config.root, "src/world/packedHeights.ts");
      dir = path.join(config.publicDir, world);
    },
    transform(code, id) {
      if (path.resolve(id.split("?")[0]) !== file) return null;
      if (!code.includes(EMPTY)) this.error(`${file}: expected "${EMPTY}"`);
      const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
      const source = packHeights(fs.readFileSync(path.join(dir, meta.heightFile)), meta.heightGrid);
      const ref = this.emitFile({ type: "asset", name: "height.bin", source });
      return { code: code.replace(EMPTY, `PACKED_HEIGHTS: string | null = import.meta.ROLLUP_FILE_URL_${ref};`), map: null };
    },
  };
}
