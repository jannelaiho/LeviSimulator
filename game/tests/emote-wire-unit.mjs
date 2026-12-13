// Node unit checks for the emote wire: the four-bit field plus the second-page bit (flags bit 30) that carries Six Seven.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { emoteToBits, emoteFromBits, emoteDef, EMOTES, SIX_SEVEN_EMOTE, PEE_EMOTE, GAME_EMOTE } from "./src/player/emotes.ts"; export { EMOTE_EXT_BIT, EMOTE_MAX, FLAGS_MAX, FX_EMOTE_EXT, SERVER_FX, helloFx, validState } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
// emotes.ts pulls in modules that read localStorage / navigator when loaded
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (let id = 1; id <= M.EMOTE_MAX; id++) ok(M.emoteFromBits(M.emoteToBits(id)) === id, `id ${id} round-trips on the first page`);
ok(M.emoteFromBits(M.emoteToBits(M.SIX_SEVEN_EMOTE)) === 16, "Six Seven round-trips on the second page");
ok((M.emoteToBits(16) & ~M.EMOTE_EXT_BIT) === 0, "Six Seven sets only the second-page bit, so an older client sees no emote");
ok(M.emoteFromBits(0) === 0 && M.emoteFromBits(M.emoteToBits(M.PEE_EMOTE) | 0x1ff) === M.PEE_EMOTE, "no emote and unrelated low flags are left alone");
ok(M.emoteDef(M.SIX_SEVEN_EMOTE)?.name === "Six Seven" && M.emoteDef(9) === null, "emoteDef finds ids by value");
ok(M.EMOTE_EXT_BIT <= M.FLAGS_MAX && M.FLAGS_MAX === 0x7fffffff, "the second-page bit fits inside FLAGS_MAX");
ok((M.helloFx(M.FX_EMOTE_EXT) & M.FX_EMOTE_EXT) !== 0 && (M.SERVER_FX & M.FX_EMOTE_EXT) !== 0, "the server keeps and announces FX_EMOTE_EXT");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
