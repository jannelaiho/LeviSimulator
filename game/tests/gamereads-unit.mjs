import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strayReads } from "./helpers/gameReads.mjs";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const told = ({ file, line, name, owner }) => `${file}:${line} reads "${name}", which ${owner} does not have`;
const stray = strayReads();
ok(!stray.length, `every name the browser scripts read from the running game is there${stray.map((s) => `\n  ${told(s)}`).join("")}`);
if (stray.length) console.log("  It was moved or renamed in game/src: change the script to the new place (docs/agent-testing.md, Names read from the game).");

const changed = new Map();
const change = (file, from, to) => {
  const text = changed.get(file) ?? fs.readFileSync(path.join(REPO, file), "utf8");
  if (!text.includes(from)) throw new Error(`${file} no longer holds "${from}": plant this fault another way`);
  changed.set(file, text.replaceAll(from, to));
};
const HOLD = "game/tests/e2e/helpers/holdDraws.mjs";
change(HOLD, "phone?.camera ?? phone", "phone");
change("game/src/player/cameraRig.ts", "autoFollow", "followsAlone");
change("game/src/snowcannon/snowcannon.late.feature.ts", 'ctx.debug("snowcannon"', 'ctx.debug("snowGun"');
change("places/levi/content/ufo.feature.ts", 'ctx.debug("ufo"', 'ctx.debug("saucer"');
change("game/src/net/index.ts", "__leviNet: this", "__leviLine: this");
change("game/src/airport/model.ts", "airport?: AirportState", "terminal?: AirportState");
change("game/src/world/seats.ts", "__seats", "__chairs");
change("game/tests/e2e/look.mjs", "L.world.stats?.square ?? L.world.square", "L.world.plaza ?? L.world.piazza");
change(
  "game/tests/e2e/look-growth.mjs",
  "async function throwThings(page) {",
  "async function throwThings(page) { ((p, L) => [L.gone, L.props.takeables(), L.props.spareBay])();",
);
const found = strayReads(changed);
const names = (name, file = "") => found.some((s) => s.name === name && s.file.includes(file));
ok(names("wantShot", HOLD) && names("sceneCap", HOLD), "a private field that moved from the phone to its camera is found in the helper that read it");
ok(names("autoFollow"), "a renamed field of a class is found");
ok(names("ufo", "tests/touch.mjs"), "a renamed part of window.__levi is found");
ok(names("snowcannon", "style-day.mjs"), "code handed to the page as text is looked at too");
ok(names("__leviNet"), "a renamed debug handle on window is found");
ok(names("__seats", "helpers/play.mjs"), "so is one whose name does not begin with __levi");
ok(names("plaza") && names("piazza"), "a place asked for under two names is found when neither is there");
ok(names("gone"), "a function that is handed window.__levi as L is looked at, wherever L stands");
ok(names("spareBay") && !names("takeables") && !names("props"), "the village's props are on window.__levi, and a name they do not have is found");
ok(names("airport"), "a renamed field that a feature adds to the state is found");

process.exit(failed ? 1 : 0);
