import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Cloudflare packs only the types on its own fixed list. These are the ones the game has; public/_headers puts /assets/*.bin on it.
const PACKED = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
};

/** The type of a file that Cloudflare packs, null for one that it sends as it is. */
export const packedType = (file) => PACKED[path.extname(file)] ?? (/[\\/]assets[\\/][^\\/]+\.bin$/.test(file) ? "application/x-protobuf" : null);

/** A file of a build as a player downloads it. */
export function pack(file) {
  const bytes = fs.readFileSync(file);
  return packedType(file) ? zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }) : bytes;
}

/** Every file of a build that a player can download. */
export const filesOf = (dist) =>
  fs
    .readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && !f.name.endsWith(".map") && f.name !== "_headers")
    .map((f) => path.join(f.parentPath, f.name));
