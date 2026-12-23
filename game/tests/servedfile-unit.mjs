// The start check of a preview says of each encoding whether the file arrives as it was built.
import assert from "node:assert/strict";
import http from "node:http";
import { brotliCompressSync, gzipSync, zstdCompressSync } from "node:zlib";
import { servedFile } from "./helpers/servedFile.mjs";

const built = Buffer.from("start();".repeat(500));
const pack = { br: brotliCompressSync, gzip: gzipSync, zstd: zstdCompressSync };
let answer;
const asked = [];
const server = http.createServer((request, response) => {
  asked.push(request.headers["accept-encoding"]);
  answer(request.headers["accept-encoding"], response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}/assets/a.js`;
const send = (response, encoding, bytes) => response.writeHead(200, encoding ? { "content-encoding": encoding } : {}).end(bytes);
const good = async () => (await servedFile(url, built)).map((a) => a.good);

try {
  answer = (encoding, response) => send(response, encoding, encoding ? pack[encoding](built) : built);
  const answers = await servedFile(url, built);
  assert.deepEqual(asked, ["br", "gzip", "zstd", undefined]);
  assert.ok(answers.every((a) => a.good));
  assert.equal(answers[1].line, `asked for gzip: 200, content-encoding gzip, ${gzipSync(built).length} bytes, the built file`);
  assert.equal(answers[3].line, `asked for none: 200, content-encoding none, ${built.length} bytes, the built file`);

  answer = (encoding, response) => send(response, encoding, encoding === "br" ? pack.br(pack.br(built)) : encoding ? pack[encoding](built) : built);
  assert.deepEqual(await good(), [false, true, true, true], "packed twice");

  answer = (encoding, response) => send(response, encoding, built);
  assert.deepEqual(await good(), [false, false, false, true], "named as packed but sent plain");

  answer = (_, response) => send(response, "deflate", built);
  assert.deepEqual(await good(), [false, false, false, false], "an encoding nobody asked for");

  answer = (_, response) => response.writeHead(404).end(built);
  assert.deepEqual(await good(), [false, false, false, false], "a missing file");

  answer = (_, response) => response.destroy();
  assert.deepEqual(await good(), [false, false, false, false], "a line that breaks");
} finally {
  server.close();
}
console.log("PASS each encoding of a served file is compared with the built one");
