/**
 * Decodes an 8-bit greyscale PNG (the world's forest mask) straight from its bytes. Reading the pixels back from a
 * canvas is not exact everywhere: browsers that resist fingerprinting add noise to getImageData. Anything that places
 * things other players name by id must read the same values on every client, so it reads them from here.
 */

export interface GrayImage {
  width: number;
  height: number;
  /** one byte per pixel, row 0 = the image's top */
  px: Uint8Array;
}

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Paeth predictor (PNG spec, filter type 4) */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c,
    pa = Math.abs(p - a),
    pb = Math.abs(p - b),
    pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Throws unless the PNG is 8-bit greyscale without interlacing, the only kind the world pipeline writes. */
export async function decodeGrayPng(bytes: Uint8Array): Promise<GrayImage> {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIG[i]) throw new Error("not a PNG");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0,
    height = 0;
  const idat: Uint8Array[] = [];
  let total = 0;
  let end = false;
  for (let o = 8; o + 8 <= bytes.length; ) {
    const n = dv.getUint32(o);
    if (o + 12 + n > bytes.length) throw new Error("PNG is cut short");
    const type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    const body = bytes.subarray(o + 8, o + 8 + n);
    if (type === "IHDR") {
      width = dv.getUint32(o + 8);
      height = dv.getUint32(o + 12);
      const depth = body[8],
        colour = body[9],
        interlace = body[12];
      if (depth !== 8 || colour !== 0 || interlace !== 0)
        throw new Error(`PNG is not 8-bit greyscale (depth ${depth}, colour ${colour}, interlace ${interlace})`);
    } else if (type === "IDAT") {
      idat.push(body);
      total += n;
    } else if (type === "IEND") {
      end = true;
      break;
    }
    o += 12 + n;
  }
  if (!width || !height) throw new Error("PNG has no header");
  if (!end) throw new Error("PNG has no end");
  const z = new Uint8Array(total);
  for (let i = 0, o = 0; i < idat.length; o += idat[i].length, i++) z.set(idat[i], o);
  const raw = await inflate(z);
  if (raw.length < (width + 1) * height) throw new Error("PNG data is short");
  const px = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (width + 1)];
    if (f > 4) throw new Error(`PNG row ${y} has filter ${f}`);
    const src = y * (width + 1) + 1,
      row = y * width,
      up = row - width;
    for (let x = 0; x < width; x++) {
      const v = raw[src + x];
      const a = x > 0 ? px[row + x - 1] : 0,
        b = y > 0 ? px[up + x] : 0,
        c = x > 0 && y > 0 ? px[up + x - 1] : 0;
      px[row + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c)) & 255;
    }
  }
  return { width, height, px };
}

/** Can this browser decode the PNG itself? DecompressionStream is missing before Safari 16.4 and Firefox 113. */
export function canDecodeGrayPng(): boolean {
  return typeof DecompressionStream === "function";
}

/**
 * The mask's pixels: decoded from its bytes where the browser can (the same on every client), else read back from
 * the already loaded image through a canvas (`canvas`), as before, so an older browser still loads the world. A
 * broken file still throws in a browser that can decode it.
 */
export async function readGrayPng(bytes: Uint8Array, canvas: () => GrayImage): Promise<GrayImage> {
  return canDecodeGrayPng() ? decodeGrayPng(bytes) : canvas();
}
