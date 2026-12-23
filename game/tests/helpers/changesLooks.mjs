import { execFileSync } from "node:child_process";

const DRAWN = /^game\/src\/(art|render)\//;
export const UNDRAWN = /^game\/src\/(audio|debug|net|phone|sim|ui)\//;
const PAINTS =
  /\bart[A-Z]\w*\(|THREE\.\w*(Material|Geometry|Light|Color)\b|["'`]#(?:[0-9a-f]{3}|[0-9a-f]{6})\b|\b0x[0-9a-f]{6}\b|\bvec[234] |\bgl_[A-Z]|ShaderChunk|\b(emissive\w*|opacity|roughness|metalness|castShadow|vertexColors|flatShading|intensity)\b\s*[:=]|\.color\.\w+\(/i;
const NO_CODE = /^\s*(import\b|\/\/|\*|\/\*|$)/;

/** Whether a changed line of `file` can change how the world, its people or its things are drawn. */
export function changesLook(file, line) {
  if (file === "game/package-lock.json") return line.includes("/three/-/three-");
  if (!/^(game\/src|places)\/.*\.(ts|glsl)$/.test(file) || UNDRAWN.test(file) || NO_CODE.test(line)) return false;
  return DRAWN.test(file) || PAINTS.test(line);
}

/** Whether `file` shapes the inside of rooms or the people at work there. */
export const touchesRooms = (file) => /^(game\/src|places)\/(.*\/)?interiors\/|^game\/src\/art\/\w+\/rooms?\.ts$/.test(file);

/** The first file of a unified diff without context whose changed lines can change looks. */
export function fileThatChangesLooks(diff) {
  let file = "";
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk) file = /^(?:---|\+\+\+) [ab]\/(.*)$/.exec(line)?.[1] ?? file;
    else if (/^[+-]/.test(line) && changesLook(file, line.slice(1))) return file;
  }
}

/** The first file changed between `base` and HEAD that can change looks. */
export function changedLooks(repo, base) {
  const flags = "-U0 --no-renames --no-ext-diff --no-color --src-prefix=a/ --dst-prefix=b/".split(" ");
  const args = ["-C", repo, "-c", "core.quotePath=false", "diff", ...flags, base, "HEAD", "--", "game/src", "places", "game/package-lock.json"];
  return fileThatChangesLooks(execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 }));
}
