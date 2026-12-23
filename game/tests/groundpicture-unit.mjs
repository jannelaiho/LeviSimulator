import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { placeJson } from "../placeConfig.ts";

installBrowserStubs();

const load = async (style, contents) => {
  const start = style ? `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);` : "";
  const out = await buildArt({ contents: start + contents });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const { fetchGround, groundPictures, ART_STYLES } = await load(
  null,
  `export * from "./src/world/groundPicture.ts"; export { ART_STYLES } from "./src/art/styles.ts";`,
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = new URL(`../public/${placeJson.world}/`, import.meta.url);
const meta = JSON.parse(readFileSync(new URL("meta.json", world), "utf8"));
const webpSize = (name) => {
  const b = readFileSync(new URL(name, world));
  ok(b.toString("latin1", 12, 16) === "VP8 ", `${name} is a lossy WebP`);
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff].join();
};

const [small, full] = [meta.terrainTextureSmall, meta.terrainTexture];
ok(webpSize(small) === "2048,2048" && webpSize(full) === "4096,4096", "the small picture is 2048 pixels a side, the full one 4096");
ok(groundPictures(meta, true, true).join() === `${small},${full}`, "a touch device takes the small picture and keeps the full one in reserve");
ok(groundPictures(meta, false, true).join() === full, "a computer takes the full one");
ok(groundPictures({ terrainTexture: "a" }, true, true).join() === "a", "a world without a small picture gives touch devices the full one");
ok(!groundPictures(meta, true, false).length && !groundPictures(meta, false, false).length, "a style that does not draw the picture asks for none");

const quick = { tries: 2, waitMs: 1, silentMs: 200 };
const fetched = async (urls, statuses) => {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(url);
    return statuses[url] === 200 ? new Response(new Uint8Array(url.length)) : new Response("", { status: statuses[url] });
  };
  const warn = console.warn;
  console.warn = () => {};
  const got = await fetchGround(urls, undefined, quick).then(
    (b) => b && b.byteLength,
    (e) => e,
  );
  console.warn = warn;
  return { got, asked: asked.join() };
};
{
  const { got, asked } = await fetched(["/s", "/full"], { "/s": 200, "/full": 200 });
  ok(got === 2 && asked === "/s", "only the first picture is downloaded");
}
{
  const { got, asked } = await fetched(["/s", "/full"], { "/s": 404, "/full": 200 });
  ok(got === 5 && asked === "/s,/full", "a small picture that is gone makes way for the full one");
}
{
  const { got, asked } = await fetched(["/s", "/full"], { "/s": 503, "/full": 200 });
  ok(got instanceof Error && asked === "/s,/s", "a server in trouble is reported, not asked for a bigger file");
}
{
  const { got, asked } = await fetched(["/full"], { "/full": 404 });
  ok(got instanceof Error && asked === "/full", "no picture at all is an error");
}
{
  const { got, asked } = await fetched([], {});
  ok(got === null && !asked, "nothing is asked for when there is nothing to draw");
}

for (const id of [null, ...ART_STYLES.map((s) => s.id)]) {
  const game = await load(
    id,
    `export * as THREE from "three"; export { artValue } from "./src/art/hooks.ts"; export const { buildTerrain, Heightfield } = await import("./src/world/terrain.ts");`,
  );
  const { THREE } = game;
  const flat = new game.Heightfield({ heightGrid: 3, heightMin: 0, heightMax: 1, size: 8 }, new Uint16Array(9).buffer);
  const sh = { uniforms: {}, ...THREE.ShaderLib.lambert };
  game.buildTerrain(flat, new THREE.Texture(), 1).mesh.material.onBeforeCompile(sh, null);
  const own = sh.fragmentShader.split("diffuseColor *= texture2D(map, vMapUv);")[1];
  const reads = /\bmap\b|\bsampledDiffuseColor\b/.test(own) || own.search(/diffuseColor\.rgb = /) !== own.indexOf("diffuseColor");
  const wants = game.artValue("groundPicture", true);
  ok(reads === wants, `${id ?? "no style"}: ${wants ? "downloads the ground picture and reads it" : "neither downloads the ground picture nor reads it"}`);
}

process.exit(bad ? 1 : 0);
