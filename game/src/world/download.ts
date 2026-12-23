const TRIES = 4;
const WAIT_MS = 1500;
const SILENT_MS = 20_000;
const MB = 1e6;

export type Amount = (text: string) => void;

export interface DownloadOptions {
  tries?: number;
  waitMs?: number;
  silentMs?: number;
}

export class Refused extends Error {}

/** A compressed file does not say how large it unpacks, so those are left out. */
export class Tally {
  private readonly files = new Map<string, { got: number; size: number }>();

  constructor(
    private readonly expected: number,
    private readonly report: Amount = () => {},
  ) {}

  heard(name: string, got: number, size: number): void {
    if (!size) return;
    this.files.set(name, { got, size });
    this.report(this.text());
  }

  text(): string {
    let got = 0;
    let size = 0;
    for (const f of this.files.values()) (got += f.got), (size += f.size);
    const mb = (n: number): string => (n / MB).toFixed(1);
    return this.files.size < this.expected ? `${mb(got)} MB` : `${mb(got)} of ${mb(size)} MB`;
  }
}

let heardAt = 0;

/** Aborts once no download at all has brought anything for a while: a file may only be waiting for its turn behind the others. */
function watchSilence(stop: AbortController, silentMs: number): () => void {
  heardAt = performance.now();
  let timer: ReturnType<typeof setTimeout>;
  const look = (): void => {
    const left = heardAt + silentMs - performance.now();
    if (left > 0) timer = setTimeout(look, left);
    else stop.abort(new Error("no answer"));
  };
  timer = setTimeout(look, silentMs);
  return () => clearTimeout(timer);
}

async function once(url: string, silentMs: number, tally?: Tally): Promise<ArrayBuffer> {
  const stop = new AbortController();
  const enough = watchSilence(stop, silentMs);
  try {
    const r = await fetch(url, { signal: stop.signal });
    if (!r.ok) throw r.status >= 500 || r.status === 429 ? new Error("server trouble") : new Refused(`Failed to load ${url} (${r.status})`);
    const size = r.headers.get("content-encoding") ? 0 : Number(r.headers.get("content-length")) || 0;
    if (!r.body) return await r.arrayBuffer();
    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    tally?.heard(url, 0, size);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heardAt = performance.now();
      chunks.push(value);
      got += value.length;
      tally?.heard(url, got, size);
    }
    if (size && got !== size) throw new Error("cut short");
    const all = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) all.set(c, at), (at += c.length);
    return all.buffer;
  } finally {
    enough();
  }
}

export async function download(
  url: string,
  tally?: Tally,
  { tries = TRIES, waitMs = WAIT_MS, silentMs = SILENT_MS }: DownloadOptions = {},
): Promise<ArrayBuffer> {
  for (let n = 1; ; n++) {
    try {
      return await once(url, silentMs, tally);
    } catch (e) {
      if (e instanceof Refused || e instanceof RangeError) throw e;
      if (n >= tries)
        throw new Error(`Failed to load ${url} (${e instanceof Error ? e.message : e}). Check your connection and reload the page.`, { cause: e });
      await new Promise((resolve) => setTimeout(resolve, waitMs * n));
    }
  }
}
