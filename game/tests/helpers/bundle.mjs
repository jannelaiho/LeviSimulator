import "./shortStacks.mjs";
import { build } from "esbuild";

/** Game code in Node: `contents` is a module that exports what the test needs, with paths from `game/`. */
export async function bundle(contents) {
  const root = new URL("../..", import.meta.url).pathname;
  const out = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    nodePaths: [`${root}node_modules`],
    mainFields: ["module", "main"],
    define: { "import.meta.env": "{}" },
    loader: { ".css": "empty" },
    write: false,
    logLevel: "silent",
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}
