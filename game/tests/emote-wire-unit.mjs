import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { emoteToBits, emoteFromBits, emoteDef, EMOTES, SIX_SEVEN_EMOTE, PEE_EMOTE, GAME_EMOTE, BUSK_EMOTE, remoteEmote, remoteEmoteFor } from "./src/player/emotes.ts"; export { NET_EMOTE } from "./src/fishnet/pose.ts"; export { COLD_EMOTE } from "./src/coldspot/pose.ts"; export { newPose } from "./src/npc/rig.ts"; export { EMOTE_EXT_BIT, EMOTE_MAX, FLAGS_MAX, FX_EMOTE_EXT, SERVER_FX, helloFx, validState, withoutExtEmote } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
// emotes.ts pulls in modules that read localStorage / navigator on load
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (let id = 1; id <= M.EMOTE_MAX; id++) ok(M.emoteFromBits(M.emoteToBits(id)) === id, `id ${id} round-trips on the first page`);
ok(M.emoteFromBits(M.emoteToBits(M.SIX_SEVEN_EMOTE)) === 16, "Six Seven round-trips on the second page");
ok((M.emoteToBits(16) & ~M.EMOTE_EXT_BIT) === 0, "Six Seven sets only the second-page bit, so an older client sees no emote");
{
  const flags = M.emoteToBits(M.NET_EMOTE) | 5;
  ok(M.emoteFromBits(flags) === M.NET_EMOTE, "pulling a net round-trips on the second page");
  ok(M.withoutExtEmote(flags) === 5, "a server without the second page gets no emote, not a wave");
  ok(M.withoutExtEmote(M.emoteToBits(M.GAME_EMOTE) | 5) === (M.emoteToBits(M.GAME_EMOTE) | 5), "and first-page emotes are untouched there");
  const p = M.newPose();
  const still = JSON.stringify(p);
  ok(M.remoteEmote(1, 5, p, 3, false, 0) === 3 && JSON.stringify(p) === still, "a friend standing at the net keeps their pose");
  M.remoteEmote(1, flags, p, 3, false, 0);
  const start = p.shL;
  M.remoteEmote(1, flags, p, 3, false, 0.3);
  ok(p.torsoPitch > 0.5 && p.shL !== start, "a friend pulling a net bends down and moves their arms");
}
{
  const flags = M.emoteToBits(M.BUSK_EMOTE) | 5;
  ok(M.emoteFromBits(flags) === M.BUSK_EMOTE && flags <= M.FLAGS_MAX, "busking round-trips on the second page");
  ok(M.withoutExtEmote(flags) === 5, "a server without the second page gets a standing player");
  ok(M.emoteDef(M.BUSK_EMOTE) === null, "busking is not on the emote wheel");
  const p = M.newPose();
  const still = JSON.stringify(p);
  ok(M.remoteEmote(2, flags, p, 3, false, 0) === 3 && p.armOutL > 0.5 && p.armOutR > 0.5, "a busking friend spreads their arms");
  const start = p.shL;
  M.remoteEmote(2, flags, p, 3, false, 0.5);
  ok(p.shL !== start, "and moves them to the song");
  const q = M.newPose();
  M.remoteEmote(2, 5, q, 3, false, 1);
  ok(JSON.stringify(q) === still, "until the set is over");
}
{
  const flags = M.emoteToBits(M.COLD_EMOTE) | 5;
  ok(M.emoteFromBits(flags) === M.COLD_EMOTE && flags <= M.FLAGS_MAX, "reading a thermometer round-trips on the second page");
  ok(M.withoutExtEmote(flags) === 5 && M.emoteDef(M.COLD_EMOTE) === null, "an older server gets a standing player, and it is not on the emote wheel");
  const p = M.newPose();
  M.remoteEmote(3, flags, p, 3, false, 0);
  ok(p.shR > 0.5 && p.elbowR > 1 && M.remoteEmoteFor(3, M.COLD_EMOTE, 1) === 1, "a friend who reads holds the arm up");
  M.remoteEmote(3, 5, M.newPose(), 3, false, 2);
  ok(M.remoteEmoteFor(3, M.COLD_EMOTE, 3) === -1, "until the thermometer goes away");
}
ok(M.emoteFromBits(0) === 0 && M.emoteFromBits(M.emoteToBits(M.PEE_EMOTE) | 0x1ff) === M.PEE_EMOTE, "no emote and unrelated low flags are left alone");
ok(M.emoteDef(M.SIX_SEVEN_EMOTE)?.name === "Six Seven" && M.emoteDef(9) === null, "emoteDef finds ids by value");
ok(M.EMOTE_EXT_BIT <= M.FLAGS_MAX && M.FLAGS_MAX === 0x7fffffff, "the second-page bit fits inside FLAGS_MAX");
ok((M.helloFx(M.FX_EMOTE_EXT) & M.FX_EMOTE_EXT) !== 0 && (M.SERVER_FX & M.FX_EMOTE_EXT) !== 0, "the server keeps and announces FX_EMOTE_EXT");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
