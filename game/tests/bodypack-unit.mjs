import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { packBody, unpackBody } from "../src/npc/bodyPack.ts";

const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const sent = (bytes) => brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;

function plainBody(vertexBytes, levels, value) {
  const head = Buffer.from(JSON.stringify({ levels }).padEnd(80));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  const parts = levels.map(({ verts, index }) => {
    const part = Buffer.alloc(verts * vertexBytes + Math.ceil(index / 2) * 4);
    for (let i = 0; i < verts * vertexBytes + index * 2; i++) part[i] = value(i);
    return part;
  });
  return Buffer.concat([length, head, ...parts]);
}

let seed = 7;
const noise = () => (seed = (seed * 48271) % 2147483647) >> 8;
const levels = [
  { verts: 41, index: 99 },
  { verts: 5, index: 12 },
];
for (const [name, value] of [
  ["noise", noise],
  ["the lowest and highest values side by side", (i) => [0, 255, 128, 127, 1][(i * 3) % 5]],
])
  for (const vertexBytes of [20, 24]) {
    const plain = plainBody(vertexBytes, levels, value);
    assert.ok(same(unpackBody(packBody(plain, vertexBytes), vertexBytes), plain), `${name}, ${vertexBytes} bytes a vertex, comes back exactly`);
  }

const shifted = Buffer.concat([Buffer.alloc(3), plainBody(20, levels, noise)]).subarray(3);
assert.ok(same(unpackBody(packBody(shifted, 20), 20), shifted), "a file that starts in the middle of its buffer comes back exactly");

assert.throws(() => unpackBody(packBody(shifted, 20).subarray(0, -4), 20), /body:/, "a file cut short is refused");
assert.throws(() => unpackBody(packBody(shifted, 20), 24), /body:/, "a file with another vertex size is refused");

function oddNormals(plain, vertexBytes) {
  const bytes = new DataView(plain);
  let at = 4 + bytes.getUint32(0, true);
  const { levels } = JSON.parse(new TextDecoder().decode(new Uint8Array(plain, 4, at - 4)));
  let odd = 0;
  for (const { verts, index } of levels) {
    for (let v = 0; v < verts; v++, at += vertexBytes) {
      const length = Math.hypot(bytes.getInt8(at + 8), bytes.getInt8(at + 9), bytes.getInt8(at + 10));
      if (Math.abs(length - 127) > 2) odd++;
    }
    at += Math.ceil(index / 2) * 4;
  }
  return odd;
}

const beasts = new URL("../src/npc/beast/", import.meta.url);
const shipped = readdirSync(beasts)
  .filter((f) => f.endsWith(".bin"))
  .map((f) => [new URL(f, beasts), 24]);
shipped.push([new URL("../src/npc/body/character.bin", import.meta.url), 20]);
for (const [url, vertexBytes] of shipped) {
  const packed = readFileSync(url);
  const body = unpackBody(packed, vertexBytes);
  assert.equal(oddNormals(body, vertexBytes), 0, `${url.pathname}: every normal is one long, so the file was packed the way the game unpacks it`);
  const plain = new Uint8Array(body);
  assert.ok(same(packBody(plain, vertexBytes), packed), `${url.pathname} is packed as the tools pack it`);
  assert.ok(sent(packed) < sent(plain) * 0.9, `${url.pathname} is sent at least a tenth smaller than the plain body`);
}
console.log(`PASS ${shipped.length} bodies are packed, and come back exactly`);
