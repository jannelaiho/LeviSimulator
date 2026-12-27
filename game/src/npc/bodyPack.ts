/** The start of every vertex of a body: x, y, z (16 bits each), two plain bytes, then the normal (three signed bytes). */
const POSITION_BYTES = 6;
const isNormal = (byte: number): boolean => byte >= 8 && byte < 11;

const fold = (off: number): number => (off << 1) ^ (off >> 31);
const unfold = (folded: number): number => (folded >> 1) ^ -(folded & 1);
const short = (n: number): number => (n << 16) >> 16;

interface Level {
  verts: number;
  index: number;
}
interface Part extends Level {
  at: number;
  indexAt: number;
}

/** Where each level of detail lies: the same places in the plain and in the packed file. */
function partsOf(file: Uint8Array, vertexBytes: number): { head: number; parts: Part[] } {
  const head = 4 + new DataView(file.buffer, file.byteOffset).getUint32(0, true);
  const { levels } = JSON.parse(new TextDecoder().decode(file.subarray(4, head))) as { levels: Level[] };
  let at = head;
  const parts = levels.map(({ verts, index }) => {
    const part = { verts, index, at, indexAt: at + verts * vertexBytes };
    at = part.indexAt + Math.ceil(index / 2) * 4;
    return part;
  });
  if (at !== file.length) throw new Error(`body: ${file.length} bytes where ${at} were expected`);
  return { head, parts };
}

/**
 * A body as it is sent: byte by byte through all vertices instead of vertex by vertex, positions and normals as the
 * step from the vertex before, corners as the step from the next vertex not used yet. Smaller only once compressed, and exact.
 */
export function packBody(plain: Uint8Array, vertexBytes: number): Uint8Array<ArrayBuffer> {
  const { head, parts } = partsOf(plain, vertexBytes);
  const from = new DataView(plain.buffer, plain.byteOffset, plain.length);
  const packed = new Uint8Array(plain.length);
  packed.set(plain.subarray(0, head));
  for (const { verts, index, at, indexAt } of parts) {
    for (let byte = 0; byte < vertexBytes; byte++) {
      const out = at + byte * verts;
      if (byte < POSITION_BYTES) {
        if (byte % 2) continue;
        for (let v = 0, last = 0; v < verts; v++) {
          const here = from.getInt16(at + v * vertexBytes + byte, true);
          const folded = fold(short(here - last));
          last = here;
          packed[out + v] = folded;
          packed[out + verts + v] = folded >> 8;
        }
      } else if (isNormal(byte)) {
        for (let v = 0, last = 0; v < verts; v++) {
          const here = plain[at + v * vertexBytes + byte];
          packed[out + v] = fold(((here - last) << 24) >> 24);
          last = here;
        }
      } else for (let v = 0; v < verts; v++) packed[out + v] = plain[at + v * vertexBytes + byte];
    }
    for (let i = 0, next = 0; i < index; i++) {
      const corner = from.getUint16(indexAt + i * 2, true);
      const folded = fold(short(corner - next));
      next = Math.max(next, corner + 1);
      packed[indexAt + i] = folded;
      packed[indexAt + index + i] = folded >> 8;
    }
  }
  return packed;
}

export function unpackBody(packed: Uint8Array, vertexBytes: number): ArrayBuffer {
  const { head, parts } = partsOf(packed, vertexBytes);
  const plain = new Uint8Array(packed.length);
  plain.set(packed.subarray(0, head));
  for (const { verts, index, at, indexAt } of parts) {
    for (let byte = 0; byte < vertexBytes; byte++) {
      const from = at + byte * verts;
      let to = at + byte;
      if (byte < POSITION_BYTES) {
        if (byte % 2) continue;
        for (let v = 0, here = 0; v < verts; v++, to += vertexBytes) {
          here += unfold(packed[from + v] | (packed[from + verts + v] << 8));
          plain[to] = here;
          plain[to + 1] = here >> 8;
        }
      } else if (isNormal(byte)) {
        for (let v = 0, here = 0; v < verts; v++, to += vertexBytes) plain[to] = here += unfold(packed[from + v]);
      } else for (let v = 0; v < verts; v++, to += vertexBytes) plain[to] = packed[from + v];
    }
    for (let i = 0, next = 0; i < index; i++) {
      const corner = (next + unfold(packed[indexAt + i] | (packed[indexAt + index + i] << 8))) & 0xffff;
      next = Math.max(next, corner + 1);
      plain[indexAt + i * 2] = corner;
      plain[indexAt + i * 2 + 1] = corner >> 8;
    }
  }
  return plain.buffer;
}
