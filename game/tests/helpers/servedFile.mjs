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

/** Asks for one file once per encoding a browser may name, and says of each answer whether it unpacks to the built file. */
export async function servedFile(url, built) {
  const answers = [];
  for (const asked of ASKED) {
    let line = `asked for ${asked}: `;
    let good = false;
    try {
      const { status, encoding, bytes } = await packed(url, asked);
      line += `${status}, content-encoding ${encoding}, ${bytes.length} bytes, `;
      const unpack = UNPACK[encoding];
      good = status === 200 && !!unpack && unpack(bytes).equals(built);
      line += good ? "the built file" : "NOT the built file";
    } catch (e) {
      line += `NOT the built file: ${e.message}`;
    }
    answers.push({ good, line });
  }
  return answers;
}
