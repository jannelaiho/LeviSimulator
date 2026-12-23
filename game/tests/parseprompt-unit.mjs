import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export { parsePrompt } from "./src/ui/parsePrompt.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { parsePrompt } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const is = (html, label, hold = "") => {
  const got = parsePrompt(html);
  const ok = got.label === label && got.hold === hold;
  console.log(`${ok ? "PASS" : "FAIL"} the touch button for ${html} says ${JSON.stringify(got)}`);
  if (!ok) failed++;
};
is("<b>E</b>: Enter Hissi Après Ski &amp; Night Club", "Enter Hissi Après Ski & Night Club");
is("<b>E</b>: Talk to &lt;b&gt;&quot;Moi&quot;", 'Talk to <b>"Moi"');
is("<b>E</b>: Read &amp;lt;", "Read &lt;");
is("<b>E</b>/<b>WASD</b>: Stand up", "Stand up");
is("<b>E</b>: Sit down · <b>Hold E</b>: Grab the chair", "Sit down", "Grab the chair");
is("", "");

console.log(failed ? `SOME FAILED (${failed})` : "ALL OK");
if (failed) process.exit(1);
