// Runs the art style shader check's world without a browser, to find a material hook it never builds.
import assert from "node:assert/strict";
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { glob, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

installBrowserStubs({ storage: memStorage() });
globalThis.innerWidth = 1280;
globalThis.innerHeight = 720;
globalThis.devicePixelRatio = 1;
globalThis.ImageData = class {
  constructor(width, height) {
    Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) });
  }
};
globalThis.Image = class {
  width = 4;
  height = 4;
  set src(_) {
    queueMicrotask(() => this.onload?.());
  }
  addEventListener(type, done) {
    if (type === "load") queueMicrotask(done);
  }
  decode() {
    return Promise.resolve();
  }
};
const bins = new Map(globSync("src/**/*.bin", { cwd: ROOT }).map((f) => [path.basename(f), ROOT + f]));
globalThis.fetch = async (url) => {
  const name = String(url).replace(/^(file:.*)?\//, "");
  const published = `${ROOT}public/${name}`;
  const file = readFileSync(existsSync(published) ? published : bins.get(path.basename(name)));
  return {
    ok: true,
    json: async () => JSON.parse(file),
    arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
  };
};

// Vite's eager import.meta.glob, which esbuild leaves as it is.
const viteGlob = {
  name: "vite-glob",
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, async ({ path: file }) => {
      let code = await readFile(file, "utf8");
      if (!code.includes("import.meta.glob")) return;
      const imports = [];
      for (const [call, pattern] of code.matchAll(/import\.meta\.glob(?:<[^(]*>)?\(\s*"([^"]+)"[^)]*\)/g)) {
        const entries = [];
        for await (const found of glob(pattern, { cwd: path.dirname(file) })) {
          const from = found.startsWith(".") ? found : `./${found}`;
          const name = `__glob${imports.length}`;
          imports.push(/import:\s*"default"/.test(call) ? `import ${name} from "${from}";` : `import * as ${name} from "${from}";`);
          entries.push(`"${from}": ${name}`);
        }
        code = code.replace(call, `({${entries.join(",")}})`);
      }
      return { contents: `${imports.join("\n")}\n${code}`, loader: "ts" };
    });
  },
};
// The style must be on before the game's modules load, as some build their materials then.
const watch = {
  name: "watch-hooks",
  setup(b) {
    b.onResolve({ filter: /^\.\/watch-hooks$/ }, () => ({ path: "watch-hooks", namespace: "test" }));
    b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
      contents: `import { useArtStyle } from "./src/art/hooks.ts"; useArtStyle({ materials: globalThis.__watched });`,
      resolveDir: ROOT,
    }));
  },
};

const declared = /export interface ArtMaterials \{([\s\S]*?)\n\}/.exec(readFileSync(`${ROOT}src/art/hooks.ts`, "utf8"))[1];
const slots = [...declared.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
assert.ok(slots.length > 50, `read only ${slots.length} hooks from ArtMaterials`);
const given = new Map(slots.map((slot) => [slot, []]));
globalThis.__watched = Object.fromEntries(
  slots.map((slot) => [slot, (today) => given.get(slot).push(...("isMaterial" in today ? [today] : Object.values(today)))]),
);

const out = await buildArt({
  contents: `import "./watch-hooks"; export { compileAll } from "./src/debug/shaderWorld.ts";`,
  define: { "import.meta.env": '{"DEV":false,"BASE_URL":"/"}' },
  external: ["cloudflare:*"],
  loader: { ".glb": "binary", ".png": "dataurl", ".svg": "text" },
  plugins: [viteGlob, watch],
});
mkdirSync(`${ROOT}node_modules/.cache`, { recursive: true });
const bundle = `${ROOT}node_modules/.cache/artshader-hooks-bundle.mjs`;
writeFileSync(bundle, out.outputFiles[0].text);

// a renderer that accepts every call and draws nothing
const anything = (known = {}) =>
  new Proxy(function () {}, {
    get: (_, key) => {
      if (key === Symbol.toPrimitive) return () => 16;
      if (key === "then") return undefined;
      known[key] ??= anything();
      return known[key];
    },
    apply: () => anything(),
  });
const renderer = anything({ isContextLost: undefined, getContext: () => ({ isContextLost: () => false }), info: anything({ programs: [] }) });

const { log, info, warn, error } = console;
const errors = [];
console.log = console.info = console.warn = () => {};
console.error = (...line) => errors.push(line.join(" "));
const { compileAll } = await import(bundle);
await compileAll(given, renderer);
Object.assign(console, { log, info, warn, error });

assert.deepEqual(errors, [], "the shader check's world builds every hook in ArtMaterials");
console.log(`art shader hooks: all ${slots.length} built`);
process.exit(0);
