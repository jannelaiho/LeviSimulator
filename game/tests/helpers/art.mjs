import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const GAME = fileURLToPath(new URL("../..", import.meta.url));

export const buildArt = ({ contents, loader, ...options }) =>
  build({
    stdin: { contents, resolveDir: GAME, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    nodePaths: [`${GAME}node_modules`],
    write: false,
    logLevel: "silent",
    ...options,
    loader: { ".css": "text", ...loader },
  });
