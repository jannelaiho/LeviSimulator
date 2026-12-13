// Node unit check for the Quests phone app (src/quests/phoneApp.ts): a joined co-op quest is listed under "On now"
// with its group, Track and Leave, and nothing co-op shows when no group is joined. Uses a stub document, no browser.
import { build } from "esbuild";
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
console.log("questsphone-unit: ok");
