// Exit 0 when HEAD differs from BASE only by comments and blank lines in .ts/.mjs/.js/.py files.
// Usage: node tools/comment-only-check.mjs REPO_DIR BASE_REF HEAD_REF
// Reads both versions with `git show` and only parses them; it never runs the pull request's code. esbuild (from this
// checkout's game/node_modules, never from REPO_DIR, which may be a pull request's tree) rebuilds each file from its
// syntax tree, which drops comments and keeps what a line break means (automatic semicolon insertion). Anything it
// cannot judge answers 1: a new, deleted, renamed or other-type file, a parse error, a directive comment.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const [dir, base, head] = process.argv.slice(2);
if (!dir || !base || !head) {
  console.error("usage: comment-only-check.mjs REPO_DIR BASE_REF HEAD_REF");
  process.exit(2);
}
// latin1 keeps every byte as one character, so a changed byte inside a non-UTF-8 string still shows.
const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "latin1", maxBuffer: 1 << 28 });
const esbuild = createRequire(new URL("../game/package.json", import.meta.url))("esbuild");

// A comment that changes what the build, the linter or the type checker does is not just a comment.
const DIRECTIVE = /^[+-].*(@ts-|biome-ignore|eslint-|@vite-ignore|#__PURE__|@__PURE__|@__NO_SIDE_EFFECTS__|@jsx|\/\/\/\s*<|#!|# *(type|noqa|pylint|fmt)|-\*-)/;

function normalized(src, file) {
  return esbuild.transformSync(src, { loader: file.endsWith(".ts") ? "ts" : "js", legalComments: "none", minify: true, target: "esnext" }).code;
}

const PY = `
import sys, tokenize
def toks(p):
    with open(p, "rb") as f:
        return [(t.type, t.string) for t in tokenize.tokenize(f.readline)
                if t.type not in (tokenize.COMMENT, tokenize.NL, tokenize.ENCODING)]
sys.exit(0 if toks(sys.argv[1]) == toks(sys.argv[2]) else 1)
`;

const changes = git("diff", "--no-renames", "--name-status", "-z", base, head).split("\0").filter(Boolean);
let bad = 0;
const tmp = mkdtempSync(path.join(tmpdir(), "comment-only-"));
try {
  for (let i = 0; i + 1 < changes.length; i += 2) {
    const [status, file] = [changes[i], changes[i + 1]];
    if (status !== "M" || !/\.(ts|mjs|js|py)$/.test(file)) {
      console.error(`not comment-only: ${status} ${file}`);
      bad++;
      continue;
    }
    const modes = /^:(\d+) (\d+)/.exec(git("diff", "--raw", "--no-renames", base, head, "--", file));
    if (!modes || modes[1] !== modes[2]) {
      console.error(`mode changed: ${file}`);
      bad++;
      continue;
    }
    if (
      git("diff", "-U0", base, head, "--", file)
        .split("\n")
        .some((l) => !/^(\+\+\+|---)/.test(l) && DIRECTIVE.test(l))
    ) {
      console.error(`directive comment changed: ${file}`);
      bad++;
      continue;
    }
    const a = git("show", `${base}:${file}`);
    const b = git("show", `${head}:${file}`);
    let same = false;
    try {
      if (file.endsWith(".py")) {
        writeFileSync(path.join(tmp, "a.py"), a, "latin1");
        writeFileSync(path.join(tmp, "b.py"), b, "latin1");
        execFileSync("python3", ["-I", "-c", PY, path.join(tmp, "a.py"), path.join(tmp, "b.py")], { stdio: "ignore" });
        same = true;
      } else {
        same = normalized(a, file) === normalized(b, file);
      }
    } catch {
      same = false;
    }
    if (!same) {
      console.error(`code changed: ${file}`);
      bad++;
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(bad === 0 && changes.length > 0 ? 0 : 1);
