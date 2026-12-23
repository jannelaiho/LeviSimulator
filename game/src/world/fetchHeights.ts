import { download, type DownloadOptions, Refused, type Tally } from "./download";
import { unpackHeights, WrongSize } from "./heightPack";

export async function fetchHeights(packed: string | null, plain: string, n: number, tally?: Tally, options?: DownloadOptions): Promise<ArrayBuffer> {
  if (packed) {
    try {
      return unpackHeights(new Uint8Array(await download(packed, tally, options)), n);
    } catch (e) {
      // A release while this page loads takes its hashed files away; the plain file is always there.
      if (!(e instanceof Refused || e instanceof WrongSize)) throw e;
      console.warn("[world] packed heights", e);
    }
  }
  return download(plain, tally, options);
}
