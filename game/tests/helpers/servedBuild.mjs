import http from "node:http";
import https from "node:https";
import { brotliDecompressSync, gunzipSync, zstdDecompressSync } from "node:zlib";

const UNPACK = { br: brotliDecompressSync, gzip: gunzipSync, zstd: zstdDecompressSync, none: (bytes) => bytes };
const ASKED = ["br", "gzip", "zstd", "none"];
const WAIT_MS = 20_000;

/** The answer as it came over the line: fetch would unpack it and ask for encodings of its own. */
const packed = (url, asked) =>
  new Promise((done, fail) => {
    const headers = asked === "none" ? {} : { "accept-encoding": asked };
    (url.startsWith("https:") ? https : http)
      .get(url, { headers, signal: AbortSignal.timeout(WAIT_MS) }, (answer) => {
        const parts = [];
        answer.on("data", (part) => parts.push(part));
        answer.on("error", fail);
        answer.on("end", () => done({ status: answer.statusCode, encoding: answer.headers["content-encoding"] ?? "none", bytes: Buffer.concat(parts) }));
      })
      .on("error", fail);
  });

const reason = (e) => e.cause?.message || e.cause?.code || e.message || e.code;

const OTHER_PAGE =
  'another page; the local build must be of the deployed commit, built as VITE_RELEASE_VERSION="..." npm run build, where ... is "preview <first 7 of the sha>" for the main preview or "branch <git rev-parse --short=7 HEAD>" for a branch preview';

/** A fresh deploy is not everywhere at once. The whole page is compared: its first script keeps its name when only others change. */
export async function pageArrives(url, html, { waitMs = 90_000, gapMs = 3000 } = {}) {
  let last;
  for (const end = Date.now() + waitMs; Date.now() < end; await new Promise((done) => setTimeout(done, gapMs))) {
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if ((await answer.text()) === html) return;
      last = `${answer.status}, ${answer.ok ? OTHER_PAGE : "another page"}`;
    } catch (e) {
      last = reason(e);
    }
  }
  throw new Error(`${url} does not serve this build: ${last}`);
}

export async function servedFile(url, built) {
  const answers = [];
  for (const asked of ASKED) {
    let line = `asked for ${asked}: `;
    let good = false;
    try {
      const { status, encoding, bytes } = await packed(url, asked);
      line += `${status}, content-encoding ${encoding}, ${bytes.length} bytes, `;
      const unpack = UNPACK[encoding];
      good = status === 200 && (encoding === asked || encoding === "none") && unpack(bytes).equals(built);
      line += good ? "the built file" : "NOT the built file";
    } catch (e) {
      line += `NOT the built file: ${reason(e)}`;
    }
    answers.push({ good, line });
  }
  return answers;
}
