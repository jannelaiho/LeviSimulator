import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: [
      `export { wx } from "./src/weather/state.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { coatOf, coatStopsLeave } from "./src/sim/coat.ts";`,
      `export { applyPeeCommand, peeFreezes } from "./src/sim/pee.ts";`,
      `export { tickXc, xcOf } from "./src/sim/xc.ts";`,
      `export { gatherWorld } from "./src/radio/world.ts";`,
      `export { stampText } from "./src/webcams/webcams.ts";`,
      `export { wxPanelLines, wxPhoneLine } from "./src/weather/runtime.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "__noModules" },
  banner: { js: "const __noModules = () => ({});" },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { wx } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const flat = { features: { venues: [], buildings: [], pistes: [], lifts: [], roads: [] } };
const said = (s) => s.events.map((e) => e.text).join(" | ");

for (const [c, shown] of [
  [-27.4, "−27 °C"],
  [-0.3, "0 °C"],
  [6.2, "6 °C"],
]) {
  wx.tempC = wx.hereC = c;
  for (const line of [M.wxPhoneLine(), M.wxPanelLines().join("\n")])
    ok(line.includes(shown.replace(" ", "\u00a0")) && !line.includes(" °C"), `${c}: the phone says ${shown}, and no line breaks before the unit`);

  const s = M.newState(0, 0, 1);
  s.time = 13 * 60 + 5;
  const stamp = M.stampText(new Date(2026, 11, 23), s);
  ok(stamp === `23.12.2026  13:05  ${shown}`, `the webcam says the same (${stamp})`);

  s.interior = { id: "v1" };
  M.coatOf(s).at = "v1";
  M.coatStopsLeave(s, flat);
  ok(said(s).includes(`It's ${shown} outside`), `so does the coat line (${said(s)})`);

  const radio = M.gatherWorld({}, s, null, 13, 0, "plain").tempC;
  ok(radio === Number(shown.replace("−", "-").replace(" °C", "")), `so does the radio (${radio})`);

  const cold = M.newState(0, 0, 1);
  Object.assign(M.xcOf(cold), { sweat: 0.9, chill: 0.349, heat: 0 });
  for (let i = 0; i < 100 && !said(cold); i++) M.tickXc(cold, flat, 0.1);
  ok(said(cold).includes(`+ ${shown} =`), `so does the sweaty skier's line (${said(cold)})`);

  const lamp = M.newState(0, 0, 1);
  lamp.player.pee = { t: 1 };
  M.applyPeeCommand(lamp, { lamp: true });
  const freezes = c <= -20;
  ok(M.peeFreezes() === freezes && /amber icicle/.test(said(lamp)) === freezes, `the lamp post freezes only when that is cold (${said(lamp)})`);
  ok(!freezes || said(lamp).includes(shown), "and names the same temperature");
}

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
