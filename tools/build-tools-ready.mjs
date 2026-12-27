#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

if (process.argv.length > 2) {
  console.log(`Say whether the installed packages and browser are the ones game/package-lock.json asks for. tools/pr.sh runs it before the start check.

Usage: node tools/build-tools-ready.mjs

Prints nothing and exits 0 when they are. Exits 1 and says what to install when a package has another version or the browser is
missing. Exits 0 with one line when another Chromium stands in for the one Playwright asks for: that one stays untested.`);
  process.exit(process.argv[2] === "--help" ? 0 : 2);
}

const game = path.resolve(import.meta.dirname, "../game");
const packages = (file) => JSON.parse(readFileSync(path.join(game, file), "utf8")).packages;
function refuse(why) {
  console.log(why);
  process.exit(1);
}

const notes = "node_modules/.package-lock.json";
if (!existsSync(path.join(game, notes))) refuse("npm has not installed the packages; run `npm ci` in game/");
const installed = packages(notes);
const stale = Object.entries(packages("package-lock.json")).find(
  // npm leaves out the optional packages of other systems
  ([name, { version, optional }]) => name && (installed[name] ? installed[name].version !== version : !optional),
);
if (stale) refuse(`${stale[0]} is ${installed[stale[0]]?.version ?? "not installed"}, the lockfile asks for ${stale[1].version}; run \`npm ci\` in game/`);

const fromGame = createRequire(path.join(game, "package.json"));
const core = path.dirname(fromGame.resolve("playwright-core/package.json"));
const { version } = JSON.parse(readFileSync(path.join(core, "package.json"), "utf8"));
const { browsers } = JSON.parse(readFileSync(path.join(core, "browsers.json"), "utf8"));
const wanted = browsers.find(({ name }) => name === "chromium-headless-shell").browserVersion;
const asked = `Chromium ${wanted}, the browser of Playwright ${version}`;

const browser = await fromGame("playwright")
  .chromium.launch()
  .catch((e) =>
    refuse(
      /Executable doesn't exist/.test(e.message)
        ? `${asked}, is not installed; run \`npx playwright install chromium webkit\` in game/`
        : `${asked}, does not start: ${e.message.split("\n")[0]}`,
    ),
  );
const got = browser.version();
await browser.close();
// a folder linked under the new browser's name still holds the old browser
if (got !== wanted) console.log(`${asked}: Chromium ${got} is installed in its place`);
