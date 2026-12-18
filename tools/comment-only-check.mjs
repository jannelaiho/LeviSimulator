// Exit 0 when HEAD differs from BASE only by comments and blank lines in .ts/.mjs/.js/.py files.
// Usage: node tools/comment-only-check.mjs REPO_DIR BASE_REF HEAD_REF
// Reads both versions with `git show` and only parses them; it never runs the pull request's code. Anything it
// cannot judge (a new, deleted, renamed or other-type file) answers 1.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const [dir, base, head] = process.argv.slice(2);
if (!dir || !base || !head) {
  console.error("usage: comment-only-check.mjs REPO_DIR BASE_REF HEAD_REF");
  process.exit(2);
}
const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
// typescript comes from this checkout (main), never from REPO_DIR, which may be a pull request's tree.
// COMMENT_ONLY_TS points at another install when game/node_modules has none.
const ts = createRequire(new URL("../game/package.json", import.meta.url))(process.env.COMMENT_ONLY_TS || "typescript");

// The parser's leaf tokens, comments and whitespace excluded. (The plain scanner cannot tell a template literal's
// text from code after it, so it would compare whitespace inside templates wrongly.)
function tokens(src, file) {
  const out = [];
  const walk = (node, sf, first = false) => {
    const kids = node.getChildren(sf).filter((k) => k.kind < ts.SyntaxKind.FirstJSDocNode || k.kind > ts.SyntaxKind.LastJSDocNode);
    if (kids.length === 0) {
      // A formatter drops the leading | of a union type when its member comments go: same type.
      const leadingOp = first && (node.kind === ts.SyntaxKind.BarToken || node.kind === ts.SyntaxKind.AmpersandToken);
      if (!leadingOp) out.push(`${node.kind}:${node.getText(sf)}`);
    } else {
      const typeList =
        node.kind === ts.SyntaxKind.SyntaxList && (node.parent.kind === ts.SyntaxKind.UnionType || node.parent.kind === ts.SyntaxKind.IntersectionType);
      kids.forEach((k, i) => walk(k, sf, typeList && i === 0));
    }
  };
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  walk(sf, sf);
  return out.join("\u0001");
}

const PY = `
import io, sys, tokenize
def toks(p):
    with open(p, "rb") as f:
        return [(t.type, t.string) for t in tokenize.tokenize(f.readline)
                if t.type not in (tokenize.COMMENT, tokenize.NL, tokenize.ENCODING)]
sys.exit(0 if toks(sys.argv[1]) == toks(sys.argv[2]) else 1)
`;
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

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
    const a = git("show", `${base}:${file}`);
    const b = git("show", `${head}:${file}`);
    let same;
    if (file.endsWith(".py")) {
      writeFileSync(path.join(tmp, "a.py"), a);
      writeFileSync(path.join(tmp, "b.py"), b);
      try {
        execFileSync("python3", ["-I", "-c", PY, path.join(tmp, "a.py"), path.join(tmp, "b.py")]);
        same = true;
      } catch {
        same = false;
      }
    } else {
      same = tokens(a, file) === tokens(b, file);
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
