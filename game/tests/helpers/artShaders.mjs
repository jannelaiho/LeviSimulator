import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { sameText } from "./changesLooks.mjs";

export const OWN = [
  "game/shaders.html",
  "game/src/debug/shaders.ts",
  "game/src/debug/shaderWorld.ts",
  "game/tests/e2e/art-shaders.mjs",
  "game/package-lock.json",
];
const GLSL = /art\/hooks|\bvec[234] |ShaderChunk|\bvarying |gl_[A-Z]|onBeforeCompile/;

/** Whether a changed file can break a shader of an art style. `read` returns its text, "" when it was deleted. */
export function touchesArtShaders(file, read) {
  if (OWN.includes(file) || (file.startsWith("game/src/art/") && !/\.(md|css)$/.test(file))) return true;
  return /^(game\/src|places)\/.*\.(ts|glsl)$/.test(file) && GLSL.test(read());
}

/** The first file changed since the branch left `since`, committed or not, that can break a shader of an art style. */
export function changedArtShader(repo, since) {
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  const base = git("merge-base", since, "HEAD").trim();
  const names = `${git("diff", "--name-only", "--no-renames", base)}${git("ls-files", "--others", "--exclude-standard")}`;
  const read = (file) => (existsSync(path.join(repo, file)) ? readFileSync(path.join(repo, file), "utf8") : "");
  const before = (file) => (git("ls-tree", base, "--", file) ? git("show", `${base}:${file}`) : "");
  const can = (file) => touchesArtShaders(file, () => read(file)) || touchesArtShaders(file, () => before(file));
  return names.split("\n").find((file) => file && can(file) && !sameText(file, before(file), read(file), { soundCalls: true }));
}
