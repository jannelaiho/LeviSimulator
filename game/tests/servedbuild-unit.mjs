// The start check of a preview waits for this very build, and says of each encoding whether a file arrives as it was built.
import assert from "node:assert/strict";
import http from "node:http";
import { brotliCompressSync, gzipSync, zstdCompressSync } from "node:zlib";
import { pageArrives, servedFile } from "./helpers/servedBuild.mjs";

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

  answer = (_, response) => send(response, "br", pack.br(built));
  assert.deepEqual(await good(), [true, false, false, false], "always the same encoding, whatever was asked for");

  answer = (_, response) => send(response, "deflate", built);
  assert.deepEqual(await good(), [false, false, false, false], "an encoding that no browser was offered");

  answer = (_, response) => response.writeHead(404).end(built);
  assert.deepEqual(await good(), [false, false, false, false], "a missing file");

  answer = (_, response) => response.destroy();
  assert.deepEqual(await good(), [false, false, false, false], "a line that breaks");

  const page = (last) => `<script src="/assets/index-same.js"></script><link href="/assets/${last}.js">`;
  const old = (response) => response.end(page("old"));
  const broken = (response) => response.destroy();
  const cut = (response) => response.writeHead(200, { "content-length": 999 }).write("<script", () => response.destroy());
  const steps = [broken, cut, old, (response) => response.end(page("new"))];
  answer = (_, response) => steps.shift()(response);
  await pageArrives(url, page("new"), { waitMs: 5000, gapMs: 5 });
  assert.equal(steps.length, 0, "it asks again after a broken line, a cut page and the page of the build before");

  answer = (_, response) => old(response);
  await assert.rejects(
    pageArrives(url, page("new"), { waitMs: 50, gapMs: 5 }),
    /does not serve this build: 200, another page; .*VITE_RELEASE_VERSION.*"preview .*"branch /,
  );
  answer = (_, response) => response.writeHead(404).end();
  await assert.rejects(pageArrives(url, page("new"), { waitMs: 50, gapMs: 5 }), /: 404, another page$/);
  answer = (_, response) => broken(response);
  await assert.rejects(pageArrives(url, page("new"), { waitMs: 50, gapMs: 5 }), /does not serve this build: \S/);

  const { fetch } = globalThis;
  globalThis.fetch = () => Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new AggregateError([]), { code: "ECONNREFUSED" }) }));
  await assert.rejects(pageArrives(url, page("new"), { waitMs: 50, gapMs: 5 }), /ECONNREFUSED/, "a host with several addresses refuses with an empty message");
  globalThis.fetch = fetch;
} finally {
  server.close();
}
console.log("PASS a served build is told from another one, in every encoding");
