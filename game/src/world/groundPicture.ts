import type { WorldMeta } from "../types";
import { download, type DownloadOptions, Refused, type Tally } from "./download";

/** The files to try, best first; none when the art style paints the ground without its picture. */
export function groundPictures(meta: Pick<WorldMeta, "terrainTexture" | "terrainTextureSmall">, small: boolean, drawn: boolean): string[] {
  if (!drawn) return [];
  return small && meta.terrainTextureSmall ? [meta.terrainTextureSmall, meta.terrainTexture] : [meta.terrainTexture];
}

export async function fetchGround(urls: readonly string[], tally?: Tally, options?: DownloadOptions): Promise<ArrayBuffer | null> {
  const [url, ...rest] = urls;
  if (!url) return null;
  try {
    return await download(url, tally, options);
  } catch (e) {
    // Going back a version while this page loads takes the newer file away.
    if (!rest.length || !(e instanceof Refused)) throw e;
    console.warn("[world] small ground picture", e);
    return fetchGround(rest, tally, options);
  }
}
