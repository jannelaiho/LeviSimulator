// node tests/helpers/builtPage.mjs [folder]   looks at the build in game/dist without a browser; tools/check.sh runs it after the build
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** What would keep the build in this folder from being released, or "". */
export function pageFault(dist) {
  const page = path.join(dist, "index.html");
  if (!existsSync(page)) return "no build in game/dist, run `npm run build` first";
  // tools/auto-release.sh tells by this text which release the live page is
  const first = readFileSync(page, "utf8").match(/(?<= (?:src|href)=")\/assets\/[^"]+\.js/g) ?? [];
  const lost = first.find((file) => !existsSync(path.join(dist, file)));
  if (lost) return `the page asks for ${lost}, which was not built`;
  if (first.some((file) => /Unreleased build|Version v\d/.test(readFileSync(path.join(dist, file), "utf8")))) return "";
  return "no script that the page loads at once names the release (audioSettings.ts)";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const fault = pageFault(path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../../dist")));
  if (fault) console.log(`built page: FAILED: ${fault}`);
  process.exitCode = fault ? 1 : 0;
}
