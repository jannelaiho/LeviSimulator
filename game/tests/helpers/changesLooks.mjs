import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const DRAWN = /^game\/src\/(art|render)\//;
export const UNDRAWN = /^game\/src\/(audio|debug|net|phone|sim|ui)\//;
const PAINTS =
  /\bart[A-Z]\w*\(|THREE\.\w*(Material|Geometry|Light|Color)\b|["'`]#(?:[0-9a-f]{3}|[0-9a-f]{6})\b|\b0x[0-9a-f]{6}\b|\bvec[234] |\bgl_[A-Z]|ShaderChunk|\b(emissive\w*|opacity|roughness|metalness|castShadow|vertexColors|flatShading|intensity)\b\s*[:=]|\.color\.\w+\(/i;
const NO_CODE = /^\s*(\/\/|\*|\/\*|$)/;

/** Whether a changed line of `file` can change how the world, its people or its things are drawn. */
export function changesLook(file, line) {
  if (file === "game/package-lock.json") return line.includes("/three/-/three-");
  if (!/^(game\/src|places)\/.*\.(ts|glsl)$/.test(file) || UNDRAWN.test(file) || NO_CODE.test(line)) return false;
  return DRAWN.test(file) || PAINTS.test(line);
}

const BUILDS = /\bTHREE\.|from ["']three["'/]/;

/**
 * Whether `file` draws something itself: an asset, a file of the art or render code, or code that uses three.js or names a material, a
 * shape, a light or a colour. `texts` are functions that give its text before and after a change.
 */
export function drawsItself(file, texts) {
  if (!/\.(ts|glsl)$/.test(file) || DRAWN.test(file)) return true;
  const draws = (line) => !NO_CODE.test(line) && (PAINTS.test(line) || BUILDS.test(line));
  return texts.some((text) => text().split("\n").some(draws));
}

/** Whether `file` shapes the inside of rooms or the people at work there. */
export const touchesRooms = (file) => /^(game\/src|places)\/(.*\/)?interiors\/|^game\/src\/art\/\w+\/rooms?\.ts$/.test(file);

const IMPORT = /(?<=^|[;\n}])import([\w$*{},\s]*)from("[^"\n]*");/g;

/** Built code as the names it binds, in any order, and the rest. */
function namesAndRest(built) {
  const names = [];
  const rest = built.replace(IMPORT, (_, clause, source) => {
    const [, braced = ""] = /\{([^}]*)\}/.exec(clause) ?? [];
    const plain = clause.replace(/\{[^}]*\}/, "").split(",");
    const bind = (parts, whole) => {
      for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
        const [, imported, local] = /^(\S+?)\s*(?:\bas\s+(\S+))?$/.exec(part);
        names.push(`${local ?? imported} ${whole(imported)} ${source}`);
      }
    };
    bind(braced.split(","), (imported) => imported);
    bind(plain, (imported) => (imported === "*" ? "*" : "default"));
    return "";
  });
  return `${names.sort().join("\n")}\n${rest}`;
}

const SOUND = new Set(["play", "playOutdoors"]);
const CHANGES = new Set([
  "NewExpression",
  "AssignmentExpression",
  "UpdateExpression",
  "AwaitExpression",
  "YieldExpression",
  "TaggedTemplateExpression",
  "TemplateLiteral",
  "ArrowFunctionExpression",
  "FunctionExpression",
]);
const CALLS = new Set(["CallExpression"]);

function has(node, wanted) {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((part) => has(part, wanted));
  return wanted(node) || Object.values(node).some((part) => has(part, wanted));
}

/** `audio` or `<name>.audio`, reached without a call. */
function isPlayer(node) {
  if (node.type === "Identifier") return node.name === "audio";
  const plain = node.type === "MemberExpression" && !node.computed && node.property.name === "audio";
  return plain && (node.object.type === "Identifier" || node.object.type === "ThisExpression");
}

/**
 * Source without the statements that only play a sound, such as `audio.play("bang", at)`. One whose arguments make or set something, or hold
 * a function or a template text, stays; one whose arguments call something (a random pitch) stays unless `calls` says such a call may go too.
 */
function withoutSound(file, source, calls) {
  const { program, errors } = createRequire(import.meta.url)("oxc-parser").parseSync(file, source);
  if (errors.length) throw new Error(`${file} does not parse`);
  const cuts = [];
  const acts = (part) => CHANGES.has(part.type) || (!calls && CALLS.has(part.type));
  const onlySound = (node) => {
    const call = node.type === "ExpressionStatement" && node.expression.type === "CallExpression" && node.expression;
    const to = call && call.callee.type === "MemberExpression" && !call.callee.computed && call.callee;
    return !!to && SOUND.has(to.property.name) && isPlayer(to.object) && !has(call.arguments, acts);
  };
  const look = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) node.forEach(look);
    else if (onlySound(node)) cuts.push([node.start, node.end]);
    else Object.values(node).forEach(look);
  };
  look(program);
  return cuts.reduceRight((text, [start, end]) => `${text.slice(0, start)};${text.slice(end)}`, source);
}

/**
 * Whether two texts of `file` differ by nothing but comments, layout, how its imports are written and ordered, and statements that only
 * play a sound. With `soundCalls`, a sound whose arguments call something is passed over too: right for shaders, not for pictures, where one
 * more random number moves what is drawn after it.
 */
export function sameText(file, before, after, { soundCalls = false } = {}) {
  if (!/\.(ts|mjs|js)$/.test(file)) return false;
  try {
    const esbuild = createRequire(import.meta.url)("esbuild");
    const options = { loader: file.endsWith(".ts") ? "ts" : "js", legalComments: "none", minifyWhitespace: true, minifySyntax: true };
    const code = (source) => namesAndRest(esbuild.transformSync(withoutSound(file, source, soundCalls), options).code);
    return code(before) === code(after);
  } catch {
    return false;
  }
}

/** Whether `file` differs between two commits by nothing that sameText counts. */
export function sameCode(repo, from, to, file, options) {
  if (!/\.(ts|mjs|js)$/.test(file)) return false;
  try {
    const at = (commit) => execFileSync("git", ["-C", repo, "show", `${commit}:${file}`], { encoding: "utf8", maxBuffer: 1 << 28, stdio: "pipe" });
    return sameText(file, at(from), at(to), options);
  } catch {
    return false;
  }
}

/** The first file of a unified diff without context whose changed lines can change looks, passing over those `unchanged` clears. */
export function fileThatChangesLooks(diff, unchanged = () => false) {
  let file = "";
  let inHunk = false;
  const cleared = new Set();
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk) file = /^(?:---|\+\+\+) [ab]\/(.*)$/.exec(line)?.[1] ?? file;
    else if (/^[+-]/.test(line) && !cleared.has(file) && changesLook(file, line.slice(1))) {
      if (!unchanged(file)) return file;
      cleared.add(file);
    }
  }
}

/** The first file changed between `base` and HEAD that can change looks. */
export function changedLooks(repo, base) {
  const flags = "-U0 --no-renames --no-ext-diff --no-color --src-prefix=a/ --dst-prefix=b/".split(" ");
  const args = ["-C", repo, "-c", "core.quotePath=false", "diff", ...flags, base, "HEAD", "--", "game/src", "places", "game/package-lock.json"];
  const diff = execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
  return fileThatChangesLooks(diff, (file) => sameCode(repo, base, "HEAD", file));
}
