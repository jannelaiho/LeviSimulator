import { build } from "./helpers/build.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-questsphone-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: { contents: `export * from "./src/quests/phoneApp.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.document = { activeElement: null, createElement: () => ({}), head: { appendChild() {} } };
const { questsPhoneApp } = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

const body = { innerHTML: "", scrollTop: 0, contains: () => false, querySelectorAll: () => [] };
const base = { active: [], offers: [], done: 0, total: 3, max: 3 };
const draw = (log) => {
  questsPhoneApp({ log: () => log, sections: () => "", track() {}, drop() {}, leaveCoop() {} }).render(body);
  return body.innerHTML;
};

const none = draw({ ...base, coop: null });
assert.ok(none.includes("Nothing on"), "an empty log says nothing is on");
assert.ok(!none.includes("co-op"), "no co-op card without a group");

const co = { title: "Group photo", giver: "Jonna", step: "Waiting for players: 1/2", prog: "", who: "you, <b>Anna</b>", tracked: true };
const html = draw({ ...base, coop: co });
assert.ok(html.includes("Group photo") && html.includes("co-op"), "the co-op quest is listed");
assert.ok(html.includes("With you, &lt;b&gt;Anna&lt;/b&gt;"), "the group is shown, escaped");
assert.ok(html.includes("data-leave") && html.includes("Tracking"), "Leave is offered and a tracked quest says so");
assert.ok(!html.includes("Nothing on"), "a co-op quest alone is not 'nothing on'");
const solo = { id: "a", n: 0, title: "Solo", giver: "Pirjo", step: 1, steps: 2, text: "Go", prog: "", handIn: false, tracked: false };
const mixed = draw({ ...base, active: [solo], coop: { ...co, tracked: false } });
assert.ok(mixed.includes('data-track="1"'), "the co-op card tracks the index after the solo quests");

const offer = { id: "w", title: "Wax run", giver: "Pirjo", giverId: "ski", x: 1, z: 2, reach: 4, pitch: "Go", money: 20, dist: 50 };
const offered = (log, marked = false) => {
  const taps = [];
  const buttons = [];
  const live = { ...body, querySelectorAll: (sel) => (sel === "[data-offer]" ? (buttons.push({ dataset: { offer: "0" } }), [buttons.at(-1)]) : []) };
  questsPhoneApp({
    log: () => log,
    sections: () => "LOCALS",
    ways: () => null,
    offerMarked: () => marked,
    markOffer: (o) => taps.push(o),
  }).render(live);
  buttons[0].onclick();
  return { html: live.innerHTML, taps };
};
const idle = offered({ ...base, coop: null, offers: [offer] });
assert.ok(idle.html.indexOf("Wax run") < idle.html.indexOf("LOCALS"), "with no quest on, the jobs come before the locals");
assert.ok(idle.html.includes("Show on map"), "a job on offer has a map button");
assert.equal(idle.taps[0], offer, "the button marks that job");
const working = offered({ ...base, active: [solo], coop: null, offers: [offer] }, true);
assert.ok(working.html.indexOf("Wax run") > working.html.indexOf("LOCALS"), "with a quest on, the jobs stay below");
assert.ok(working.html.includes("Remove marker"), "a marked job offers to remove the marker");
console.log("questsphone-unit: ok");
