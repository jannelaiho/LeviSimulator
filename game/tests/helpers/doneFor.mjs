import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { changedArtShader, OWN, touchesArtShaders } from "./artShaders.mjs";
import { changedLooks, drawsItself, sameCode, UNDRAWN } from "./changesLooks.mjs";

/** The looks that look-pairs.mjs pictures, one sheet each. */
export const STYLES = ["painted", "kunta"];

const DRAWABLE = /^(game\/(src|public)|places)\/.*(?<!\.(md|css|html))$/;
const drawn = (file) => (DRAWABLE.test(file) && !UNDRAWN.test(file)) || file === "game/package-lock.json";

const gitIn =
  (repo, env = {}) =>
  (...args) =>
    execFileSync("git", ["-C", repo, "-c", "core.quotePath=false", "--literal-pathspecs", ...args], {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...process.env, ...env },
    });

/** The tree of the files as they lie in the checkout, committed or not. */
function filesAsTree(repo) {
  const temp = mkdtempSync(path.join(tmpdir(), "done-for-"));
  try {
    const index = path.join(temp, "index");
    const own = gitIn(repo)("rev-parse", "--path-format=absolute", "--git-path", "index").trim();
    copyFileSync(own, index);
    // git reads a file again only when it is not older than the index: a newer copy would hide an edit made in the second of the last commit
    const second = Math.floor(statSync(own).mtimeMs / 1000);
    utimesSync(index, second, second);
    const git = gitIn(repo, { GIT_INDEX_FILE: index });
    git("add", "-A", ".");
    return git("write-tree").trim();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * A short name for what the lines and files that `counts` picks say between two commits, or "" when there are none. It stays the
 * same when main is merged in, unless main changed lines right beside or the heading of the same function, and when other files change. Without `to` it is about the files as they lie in the checkout.
 */
function mark(repo, from, to, counts) {
  const git = gitIn(repo);
  const after = to ?? filesAsTree(repo);
  const names = git("diff", "--name-only", "--no-renames", from, after).split("\n");
  const read = (file, tree) => (git("ls-tree", tree, "--", file) ? git("show", `${tree}:${file}`) : "");
  const files = names.filter((file) => file && counts(file, (tree = after) => read(file, tree)));
  if (!files.length) return "";
  const how = "-U3 --inter-hunk-context=0 --diff-algorithm=myers --indent-heuristic --binary --no-renames --no-ext-diff --no-textconv --no-color";
  const diff = git("diff", ...how.split(" "), "--src-prefix=a/", "--dst-prefix=b/", from, after, "--", ...files);
  const said = diff
    .split("\n")
    .filter((line) => !line.startsWith("index "))
    .map((line) => line.replace(/^@@ [-+,\d ]+ @@/, ""));
  return createHash("sha256").update(said.join("\n")).digest("hex").slice(0, 12);
}

/** Code beside drawn code that itself uses no three.js and names no material, shape, light or colour, such as a feature's rules, draws nothing: changing it leaves pictures and a passed shader check valid. */
const draws = (from) => (file, read) => drawn(file) && drawsItself(file, [() => read(from), read]);
const breaksShaders = (from) => (file, read) =>
  draws(from)(file, read) || OWN.includes(file) || touchesArtShaders(file, read) || touchesArtShaders(file, () => read(from));

export const looksMark = (repo, from, to) => mark(repo, from, to, draws(from));
export const shadersMark = (repo, from, to) => mark(repo, from, to, breaksShaders(from));

/** The marks as they were made before logic beside drawn code stopped counting: sheets and passed checks named by them still hold. */
export const looksMarkOfAllCode = (repo, from, to) => mark(repo, from, to, drawn);
export const shadersMarkOfAllCode = (repo, from, to) =>
  mark(repo, from, to, (file, read) => drawn(file) || OWN.includes(file) || touchesArtShaders(file, read));

/** The file name of a sheet; a sheet that does not show the whole change gets no mark. */
export const sheetName = (style, looks) => `sheet-${style}${looks ? `-of-${looks}` : ""}.jpg`;

/** Whether a description shows a sheet of every style: "none" or "old" when one is missing, "" when all show the change marked `looks`. */
export function sheetsMissing(description, looks) {
  const shown = description.replace(/<!--[\s\S]*?-->/g, "").match(/(\[[^\]\n]*\]\([^\s)]*)?\/pr-assets\/[^\s)"']+/g) ?? [];
  const lacks = (name) => STYLES.some((style) => !shown.some((link) => link.includes(`/sheet-${style}-`) && link.includes(name)));
  if (!lacks(`-of-${looks}`)) return "";
  return lacks("") ? "none" : "old";
}

const noSheetsLine = (looks) => `No sheets of ${looks}:`;

export function noSheetsExplained(description, looks) {
  return new RegExp(`^[ \\t>*_\`-]*${noSheetsLine(looks)}[ \\t*_\`]*[^\\s<*_\`]`, "m").test(description.replace(/<!--[\s\S]*?-->/g, ""));
}

/**
 * The marks of HEAD and of the branch's earlier commits whose drawn files differ from HEAD's only in comments, layout, how imports are written and statements that only play a sound:
 * what was said or pictured of those still holds.
 */
function marksStillGood(repo, base, counts, both, same) {
  const git = gitIn(repo);
  const [, ...earlier] = git("rev-list", "--topo-order", `${base}..HEAD`).split("\n").filter(Boolean);
  const alike = earlier.filter((commit) => {
    const names = git("diff", "--name-only", "--no-renames", commit, "HEAD").split("\n");
    return names.filter((file) => file && counts(file)).every((file) => sameCode(repo, commit, "HEAD", file, same));
  });
  const marks = [...both(base, "HEAD"), ...alike.flatMap((commit) => both(git("merge-base", base, commit).trim(), commit))];
  return [...new Set(marks.filter(Boolean))];
}

export const looksMarksStillGood = (repo, base) =>
  marksStillGood(repo, base, drawn, (from, to) => [looksMark(repo, from, to), looksMarkOfAllCode(repo, from, to)]);

const passedFile = (repo) => path.join(gitIn(repo)("rev-parse", "--path-format=absolute", "--git-common-dir").trim(), "art-shaders-passed");

export const noteShadersPassed = (repo, shaders) => appendFileSync(passedFile(repo), `${shaders}\n`);

export function shadersPassed(repo, shaders) {
  const file = passedFile(repo);
  return shaders !== "" && existsSync(file) && readFileSync(file, "utf8").split("\n").includes(shaders);
}

/** Whether the shaders were compiled for the change as it is now, or as it was before commits that changed only comments, layout, imports and sound. */
export function shadersCheckHolds(repo, base) {
  const any = (file) => /^(game\/(src|public)|places)\//.test(file) || OWN.includes(file);
  const both = (from, to) => [shadersMark(repo, from, to), shadersMarkOfAllCode(repo, from, to)];
  return marksStillGood(repo, base, any, both, { soundCalls: true }).some((mark) => shadersPassed(repo, mark));
}

/** What is still to be done before the review for the change between main and HEAD, or "" when nothing is. */
const TO_DO = {
  shaders(repo, base) {
    const file = changedArtShader(repo, base);
    if (!file || shadersCheckHolds(repo, base)) return "";
    return `${file} can change an art style's shaders, which no unit test compiles, and this checkout has no passed check of the change as it is now: run node tests/e2e/art-shaders.mjs from game/ (about 45 seconds) before the review`;
  },
  looks(repo, base, descriptionFile) {
    const file = changedLooks(repo, base);
    if (!file) return "";
    const description = readFileSync(descriptionFile, "utf8");
    const looks = looksMark(repo, base, "HEAD");
    const done = (mark) => noSheetsExplained(description, mark) || !sheetsMissing(description, mark);
    if (done(looks) || looksMarksStillGood(repo, base).some(done)) return "";
    const missing = sheetsMissing(description, looks);
    const why =
      missing === "old"
        ? ", and the sheets in the description are not of the change as it is now, or their link texts do not say so (keep the text that tools/pr-assets.sh prints)"
        : "";
    return `${file} changes how the game looks${why}: before the review run node tests/e2e/look-pairs.mjs /tmp/pairs from game/ (about 4.5 minutes), look at both sheets and put them in the description with the links that tools/pr-assets.sh prints, text and all. If nothing drawn changes, write this line under Screenshots instead: ${noSheetsLine(looks)} <why>`;
  },
};

if (import.meta.main) {
  const [what, repo, since, ...rest] = process.argv.slice(2);
  console.log(TO_DO[what](repo, gitIn(repo)("merge-base", since, "HEAD").trim(), ...rest));
}
