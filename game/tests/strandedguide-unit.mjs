import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/strandedGuide/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(M.FEE > 0 && M.REACH > 0 && M.SHOP_REACH > 0, "the guide pays and the reaches are positive");
ok(typeof M.LINES.fit(M.FEE) === "string" && M.LINES.fit(60).includes("60"), "the thank-you line names the payout");

process.exit(bad ? 1 : 0);
