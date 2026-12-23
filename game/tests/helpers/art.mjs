import { build } from "./build.mjs";
import { fileURLToPath } from "node:url";

const GAME = fileURLToPath(new URL("../..", import.meta.url));

export const buildArt = ({ contents, loader, ...options }) =>
  build({
    stdin: { contents, resolveDir: GAME, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    ...options,
    loader: { ".css": "text", ...loader },
  });
