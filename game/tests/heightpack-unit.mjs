import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { build } from "vite";
import { heightAsset } from "../heightAsset.ts";
import { build as bundle } from "./helpers/build.mjs";
import { placeJson } from "../placeConfig.ts";
import { packHeights, unpackHeights, WrongSize } from "../src/world/heightPack.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const bytesOf = (values) => new Uint8Array(Uint16Array.from(values).buffer);
const thrown = (f) => {
  try {
    f();
  } catch (e) {
    return e;
  }
};

const world = new URL(`../public/${placeJson.world}/`, import.meta.url);
const meta = JSON.parse(readFileSync(new URL("meta.json", world), "utf8"));
const raw = readFileSync(new URL(meta.heightFile, world));
const packed = packHeights(raw, meta.heightGrid);

ok(same(unpackHeights(packed, meta.heightGrid), raw), `all ${meta.heightGrid ** 2} heights of the shipped map come back exactly`);
const sent = brotliCompressSync(packed, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
ok(sent < raw.length / 2, `packed and compressed it is under half the plain file (${sent} of ${raw.length} bytes)`);

let seed = 7;
const noise = Array.from({ length: 33 * 33 }, () => (seed = (seed * 48271) % 2147483647) & 0xffff);
ok(same(unpackHeights(packHeights(bytesOf(noise), 33), 33), bytesOf(noise)), "heights that jump anywhere in the range come back exactly");
const extremes = Array.from({ length: 16 }, (_, i) => [0, 65535, 32768, 32767, 1][(i * 3) % 5]);
ok(same(unpackHeights(packHeights(bytesOf(extremes), 4), 4), bytesOf(extremes)), "so do the lowest and highest ones side by side");

ok(thrown(() => unpackHeights(packed.subarray(1), meta.heightGrid)) instanceof WrongSize, "a file of the wrong size is refused");
ok(
  thrown(() => packHeights(raw.subarray(2), meta.heightGrid)),
  "the build refuses a height map that does not fit its grid",
);

{
  const js = await bundle({
    entryPoints: [new URL("../src/world/fetchHeights.ts", import.meta.url).pathname],
    bundle: true,
    format: "esm",
    write: false,
    logLevel: "silent",
  });
  const { fetchHeights } = await import(`data:text/javascript;base64,${Buffer.from(js.outputFiles[0].text).toString("base64")}`);
  const plain = bytesOf(noise);
  const small = packHeights(plain, 33);
  const warn = console.warn;
  const load = async (packedAnswer, url = "/assets/height-x.bin") => {
    const asked = [];
    globalThis.fetch = async (u) => {
      asked.push(u);
      return u === "/world/height.bin" ? new Response(plain) : packedAnswer();
    };
    console.warn = () => {};
    const got = await fetchHeights(url, "/world/height.bin", 33, undefined, { tries: 1, waitMs: 1 }).catch((e) => e);
    console.warn = warn;
    return { asked: asked.length, right: got instanceof ArrayBuffer && same(got, plain), failed: got instanceof Error };
  };
  const good = await load(() => new Response(small));
  ok(good.right && good.asked === 1, "the game takes the packed map and nothing more");
  const gone = await load(() => new Response("", { status: 404 }));
  ok(gone.right && gone.asked === 2, "a packed map that a release took away is replaced by the plain file");
  const odd = await load(() => new Response(small.subarray(9)));
  ok(odd.right && odd.asked === 2, "so is one of the wrong size");
  const down = await load(() => Promise.reject(new TypeError("Failed to fetch")));
  ok(down.failed && down.asked === 1, "with no network the player is told, without waiting for a second file");
  const dev = await load(null, null);
  ok(dev.right && dev.asked === 1, "without a packed map the plain file is used");
}

const out = mkdtempSync(join(tmpdir(), "height-asset-"));
try {
  mkdirSync(join(out, "src/world"), { recursive: true });
  mkdirSync(join(out, "public/world"), { recursive: true });
  writeFileSync(join(out, "public/world/meta.json"), JSON.stringify({ heightFile: "height.bin", heightGrid: 33 }));
  writeFileSync(join(out, "public/world/height.bin"), bytesOf(noise));
  writeFileSync(join(out, "index.html"), '<script type="module" src="/src/main.ts"></script>');
  writeFileSync(join(out, "src/main.ts"), 'import { PACKED_HEIGHTS } from "./world/packedHeights";\ndocument.title = String(PACKED_HEIGHTS);');
  writeFileSync(join(out, "src/world/packedHeights.ts"), readFileSync(new URL("../src/world/packedHeights.ts", import.meta.url)));
  await build({ root: out, configFile: false, logLevel: "silent", plugins: [heightAsset("world")] });
  const assets = readdirSync(join(out, "dist/assets"));
  const file = assets.find((f) => /^height-[\w-]+\.bin$/.test(f));
  ok(
    file && same(unpackHeights(readFileSync(join(out, "dist/assets", file)), 33), bytesOf(noise)),
    `a build writes the packed map under a hashed name (${file})`,
  );
  const code = assets
    .filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(join(out, "dist/assets", f), "utf8"))
    .join("");
  ok(file && code.includes(file), "and the game asks for that file");
  ok(same(readFileSync(join(out, "dist/world/height.bin")), bytesOf(noise)), "the plain file stays for pages of the version before");
} finally {
  rmSync(out, { recursive: true, force: true });
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
