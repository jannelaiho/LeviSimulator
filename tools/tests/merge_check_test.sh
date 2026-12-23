#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TMPDIR="$tmp/temp"
mkdir "$TMPDIR"

repo=$tmp/repo
mkdir -p "$repo"/game/{src,worker,tests/helpers} "$repo/tools/tests"
cd "$repo"
git init -q -b main
git config user.name Tester
git config user.email test@example.invalid
mkdir -p game/tests/helpers && cp "$root/game/tests/unit.mjs" game/tests/ && cp "$root/game/tests/helpers/unitPart.mjs" game/tests/helpers/
cp "$root"/game/tests/helpers/{shortStacks,ordinaryDay}.mjs game/tests/helpers/
printf 'node_modules\n' >.gitignore
printf '#!/bin/sh\n' >tools/ensure-game-deps.sh
printf 'import fs from "node:fs";\nif (fs.readFileSync("game/src/c.ts", "utf8").includes("road12345")) process.exit(1);\n' >tools/check-place-ids.mjs
printf 'import { old } from "../src/a.ts";\nexport const kept = old;\n' >game/worker/room.ts
printf '{"scripts":{"check":"! grep -rn FORBIDDEN src"},"type":"module"}\n' >game/package.json
printf '{}\n' >game/package-lock.json
options='"noEmit":true,"allowImportingTsExtensions":true,"module":"esnext","moduleResolution":"bundler","types":[]'
printf '{"compilerOptions":{%s},"include":["src"]}\n' "$options" >game/tsconfig.json
printf '{"compilerOptions":{%s},"include":["."]}\n' "$options" >game/worker/tsconfig.json
mkdir game/node_modules
ln -s "$root/game/node_modules/.bin" game/node_modules/.bin
printf 'export const speed = 1;\nexport const old = 1;\n' >game/src/a.ts
printf 'import { speed } from "./a.ts";\nexport const twice = speed * 2;\n' >game/src/b.ts
printf 'export const c = 1;\n' >game/src/c.ts
printf 'import { twice } from "../src/b.ts";\nif (twice > 5) { console.log(`FAIL twice is ${twice}`); process.exit(1); }\n' >game/tests/b-unit.mjs
printf 'console.log("FAIL always"); process.exit(1);\n' >game/tests/unrelated-unit.mjs
printf 'limit=2\n' >tools/limit.sh
printf 'used=1\n' >tools/used.sh
printf 'root=$(cd "$(dirname "$0")/../.." && pwd)\n. "$root/tools/limit.sh"\n. "$root/tools/used.sh"\n[ "$used" -le "$limit" ] || { echo "FAIL over the limit"; exit 1; }\n' >tools/tests/limit_test.sh
printf 'exit 1\n' >tools/tests/unrelated_test.sh
git add -A
git commit -qm base
base=$(git rev-parse HEAD)

# change NAME FROM COMMAND commits what COMMAND does to FROM's files and puts the commit in $NAME.
change() {
  git checkout -q --detach "$2"
  eval "$3"
  git add -A
  git commit -qm "$1"
  printf -v "$1" %s "$(git rev-parse HEAD)"
  git checkout -q main
}

check() {
  local expected=$1 message=$2 status=0
  shift 2
  node "$root/tools/merge-check.mjs" "$@" >"$tmp/output" 2>&1 || status=$?
  if [[ $status -ne $expected ]] || ! grep -Fq -- "$message" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-check: expected %s with "%s", got %s\n' "$expected" "$message" "$status" >&2
    exit 1
  fi
  [ -z "$(find "$TMPDIR" -name 'merge-check-*')" ] && [ "$(git worktree list | wc -l)" -eq 1 ] && [ -e game/node_modules/.bin/tsc ] && [ -z "$(git status --porcelain)" ] || {
    echo 'FAIL merge-check left something behind' >&2
    exit 1
  }
}

refute() {
  if grep -Fq -- "$1" "$tmp/output"; then
    cat "$tmp/output" >&2
    printf 'FAIL merge-check: the output names "%s"\n' "$1" >&2
    exit 1
  fi
}

change removes "$base" "rm game/worker/room.ts; touch game/worker/empty.ts; sed -i.bak '/old/d' game/src/a.ts; rm game/src/a.ts.bak"
change uses "$base" "printf 'import { old } from \"./a.ts\";\nexport const again = old;\n' >game/src/d.ts"
check 3 'game/src/d.ts: error TS' "$removes" "$uses"
check 0 'already holds the newest main' "$base" "$uses"

change faster "$base" "printf 'export const speed = 2;\nexport const old = 1;\n' >game/src/a.ts"
change triple "$base" "printf 'import { speed } from \"./a.ts\";\nexport const twice = speed + speed + speed;\n' >game/src/b.ts"
check 3 'game/tests/b-unit.mjs' "$faster" "$triple"
grep -Fq 'FAIL twice is 6' "$tmp/output"
refute unrelated
change other "$base" "printf 'export const c = 2;\n' >game/src/c.ts"
check 0 'types, lint, 0 unit and 0 tools tests' "$other" "$triple"
change later "$faster" "printf 'export const c = 3;\n' >game/src/c.ts"
check 0 'types, lint, 0 unit' "$later" "$triple" --since "$faster"
change cent "$base" "printf 'import { c } from \"../src/c.ts\";\nimport { twice } from \"../src/b.ts\";\nif (c + twice > 9) process.exit(1);\n' >game/tests/cb-unit.mjs"
change branch "$cent" "printf 'import { speed } from \"./a.ts\";\nexport const twice = speed + speed;\n' >game/src/b.ts"
change first "$cent" "echo '// remark' >>game/src/a.ts"
change second "$first" "printf 'export const c = 3;\n' >game/src/c.ts"
check 0 '2 unit and 0 tools tests' "$second" "$branch"
check 0 '1 unit and 0 tools tests' "$second" "$branch" --since "$first"
check 0 '1 unit and 0 tools tests' "$second" "$branch" --since "$first" --near
refute 'left to Check main'
change split "$base" "printf 'import { c } from \"./c.ts\";\nexport const e = c;\n' >game/src/e.ts; printf 'import { e } from \"../src/e.ts\";\nimport { twice } from \"../src/b.ts\";\nif (e + twice > 9) process.exit(1);\n' >game/tests/eb-unit.mjs"
change ahead "$split" "printf 'export const c = 3;\n' >game/src/c.ts"
change behind "$split" "printf 'import { speed } from \"./a.ts\";\nexport const twice = speed + speed;\n' >game/src/b.ts"
check 0 'types, lint, 1 unit and 0 tools tests' "$ahead" "$behind" --since "$split"
check 0 '0 unit and 0 tools tests; 1 that main and the branch reach only by separate ways' "$ahead" "$behind" --since "$split" --near
check 3 'game/tests/b-unit.mjs' "$faster" "$triple" --since "$base" --near
check 3 'game/src/d.ts: error TS' "$removes" "$uses" --since "$base" --near
for wrong in --near "--since $base --far" "--since $base --near more"; do
  check 2 'Usage:' "$faster" "$triple" $wrong
done

change tighter "$base" "echo limit=1 >tools/limit.sh"
change grow "$base" "echo used=2 >tools/used.sh"
check 3 'tools/tests/limit_test.sh' "$tighter" "$grow"
grep -Fq 'FAIL over the limit' "$tmp/output"
refute unrelated
change looser "$base" "echo limit=3 >tools/limit.sh"
check 3 'conflicts with the newest main in' "$tighter" "$looser"
grep -Fq '  tools/limit.sh' "$tmp/output"
change main_name "$base" "sed -i.bak '1i\\
import \"./b.ts\";' game/src/c.ts; rm game/src/c.ts.bak"
change branch_name "$base" "sed -i.bak '1i\\
import \"./a.ts\";' game/src/c.ts; rm game/src/c.ts.bak"
check 4 'conflicts with the newest main, only in import lines, in' "$main_name" "$branch_name"
grep -Fxq '  game/src/c.ts' "$tmp/output"
change main_code "$main_name" "echo 'export const d = 1;' >>game/src/c.ts"
change branch_code "$branch_name" "echo 'export const d = 2;' >>game/src/c.ts"
check 3 'conflicts with the newest main in' "$main_code" "$branch_code"

change broken "$base" "printf 'export const c: string = 1;\n' >game/src/c.ts"
check 0 'warning: main fails these without the branch' "$broken" "$triple"
change both "$broken" "sed -i.bak '/old/d' game/src/a.ts; rm game/src/a.ts.bak"
check 3 'game/src/d.ts: error TS' "$both" "$uses"
change odd "$broken" "echo '// FORBIDDEN' >>game/src/c.ts; echo 'export const speed = 2; export const old = 1;' >game/src/a.ts"
check 3 'game/tests/b-unit.mjs' "$odd" "$triple"
change six "$base" "printf 'import { speed } from \"./a.ts\";\nexport const twice = speed * 6;\n' >game/src/b.ts"
change remark "$base" "echo '// remark' >>game/src/a.ts"
check 0 'do not count: game/tests/b-unit.mjs' "$six" "$remark"
change sibling "$base" "printf 'console.log(\"FAIL always\"); process.exit(1);\n' >game/tests/ab-unit.mjs; echo '// remark' >>game/src/a.ts"
change apart "$base" "echo '// remark' >>game/src/b.ts"
check 0 'do not count: game/tests/ab-unit.mjs' "$sibling" "$apart"
change below "$base" "echo limit=0 >tools/limit.sh"
change mention "$base" "echo '# remark' >>tools/used.sh"
check 0 'do not count: tools/tests/limit_test.sh' "$below" "$mention"

# What only the branch has cannot fail on main, and main alone is not judged by the branch's dependencies.
change newtest "$base" "sed 's/ -le / -lt /' tools/tests/limit_test.sh >tools/tests/new_test.sh; echo '# remark' >>tools/used.sh"
check 3 'tools/tests/new_test.sh' "$tighter" "$newtest"
change bumped "$base" "echo '{ }' >game/package-lock.json; echo '// remark' >>game/src/a.ts"
mkdir "$tmp/bin"
printf '#!/bin/sh\n[ "$1" = ci ] || exec "%s" "$@"\nmkdir node_modules && ln -s "%s" node_modules/.bin\n' "$(command -v npm)" "$root/game/node_modules/.bin" >"$tmp/bin/npm"
chmod +x "$tmp/bin/npm"
PATH="$tmp/bin:$PATH" check 3 'game/src/c.ts: error TS' "$broken" "$bumped"
refute 'do not count'

change breaksworker "$base" "sed -i.bak '/old/d' game/src/a.ts; rm game/src/a.ts.bak game/worker/room.ts; touch game/worker/empty.ts"
change usesworker "$base" "printf 'import { old } from \"../src/a.ts\";\nexport const two = old + old;\n' >game/worker/two.ts"
check 3 'game/worker/two.ts: error TS' "$breaksworker" "$usesworker"
change lint "$base" "sed -i.bak 's/FORBIDDEN/remark/' game/package.json; rm game/package.json.bak"
check 3 'lint and format' "$lint" "$remark"
change ids "$base" "sed -i.bak 's/road12345/again/' tools/check-place-ids.mjs; rm tools/check-place-ids.mjs.bak"
change named "$base" "printf 'export const again = 1;\n' >game/src/c.ts"
check 3 'tools/check-place-ids.mjs' "$ids" "$named"

git worktree add -q --detach "$tmp/away" "$base"
mv "$tmp/away" "$tmp/moved"
node "$root/tools/merge-check.mjs" "$other" "$triple" >/dev/null
mv "$tmp/moved" "$tmp/away"
git -C "$tmp/away" status >/dev/null || { echo 'FAIL merge-check dropped a worktree that was away for a moment' >&2; exit 1; }
git worktree remove --force "$tmp/away"

change words "$base" "echo hello >README.md"
check 0 'only documents' "$words" "$triple"
check 0 'only documents' "$triple" "$words"
check 2 'could not check the merge' "$base" 0123456789012345678901234567890123456789

cat >"$tmp/select.mjs" <<'EOF'
const { testsForBoth } = await import(process.argv[2]);
const tree = {
  "game/src/sky.ts": 'import type { Sun } from "./sun";\nimport { moon } from "./moon";',
  "game/src/sun.ts": "",
  "game/src/moon.ts": "",
  "game/src/stars.ts": "",
  "game/public/world/meta.json": "",
  "game/tests/sky-unit.mjs": 'import "../src/sky.ts"; read(W + "meta.json"); read(`src/${name}`, "stars.ts");',
  "game/tests/helpers/jobs.mjs": "fs.readdirSync(dir)",
  "game/tests/folder-unit.mjs": 'import "./helpers/jobs.mjs";',
  "game/tests/e2e/jump.mjs": "",
  "tools/outer.sh": '# see other.sh\nsh "$(dirname "$0")/inner.sh"',
  "tools/inner.sh": "node game/src/sky.ts",
  "tools/other.sh": "",
  "tools/runs.py": "",
  "tools/tests/outer_test.sh": '"$root/tools/outer.sh"',
  "tools/tests/runs_test.sh": "from runs import group",
};
const cases = [
  ["game/src/moon.ts", "game/public/world/meta.json", "sky folder"],
  ["game/src/moon.ts", "game/src/stars.ts", "sky folder"],
  ["game/src/moon.ts", "game/src/sun.ts", "folder"],
  ["game/tests/e2e/jump.mjs", "game/src/gone.ts", "folder"],
  ["tools/inner.sh", "tools/tests/outer_test.sh", "outer"],
  ["tools/other.sh", "tools/tests/outer_test.sh", ""],
  ["game/src/sky.ts", "tools/tests/outer_test.sh", ""],
  ["tools/runs.py", "tools/tests/runs_test.sh", "runs"],
];
for (const [ours, theirs, want] of cases) {
  const tests = testsForBoth(Object.keys(tree), (f) => tree[f], [ours], [theirs]);
  const got = tests.map((t) => t.split("/").pop().replace(/[-_](unit|test)\..*/, "")).join(" ");
  if (got !== want) {
    console.error(`FAIL ${ours} and ${theirs} select "${got}", not "${want}"`);
    process.exitCode = 1;
  }
}

const hub = {
  "game/src/hub.ts": 'import "./left.ts"; import "./right.ts";',
  "game/src/left.ts": 'import "./leaf.ts";',
  "game/src/right.ts": "",
  "game/src/leaf.ts": "",
  "game/src/body.bin": "",
  "game/src/hub.css": "",
  "places/levi/extra.ts": "",
  "places/levi/data.json": "",
  "game/public/world/map.json": "",
  "game/package.json": "",
  "game/tests/hub-unit.mjs": 'import "../src/hub.ts"; read("hub.css", "extra.ts"); read("../../places/levi/extra.ts");',
  "game/tests/both-unit.mjs": 'import "../src/left.ts"; import "../src/right.ts";',
  "game/tests/helped-unit.mjs": 'import "./helpers/setup.mjs"; import "../src/hub.ts";',
  "game/tests/helpers/setup.mjs": 'import "./inner.mjs";',
  "game/tests/helpers/inner.mjs": "",
  "game/tests/helpers/village.mjs": 'src("far1.ts"); src("far2.ts");',
  "game/tests/village-unit.mjs": 'import "./helpers/village.mjs";',
  "game/src/far1.ts": 'import "./deep.ts";',
  "game/src/far2.ts": "",
  "game/src/deep.ts": "",
  "game/src/user.ts": 'import { one } from "./barrel";',
  "game/src/barrel/index.ts": 'import "./apart.ts";\nexport {\n  one,\n} from "./inner";\nexport type { T } from "./typed";',
  "game/src/barrel/inner.ts": 'export * from "./one";',
  "game/src/barrel/one.ts": "",
  "game/src/barrel/apart.ts": "",
  "game/src/rules.ts": 'import {\n  clamp,\n  type Range,\n  wide as broad,\n} from "./maths";\nimport { unused } from "./quiet";\nexport { clamp, type Range };\nexport { broad as wide };',
  "game/src/ruler.ts": 'import { clamp } from "./rules";',
  "game/src/maths.ts": "",
  "game/src/quiet.ts": "",
  "game/tests/ruler-unit.mjs": 'src("ruler.ts");',
  "game/tests/film-unit.mjs": 'import "./e2e/film.mjs"; src("ruler.ts");',
  "game/tests/e2e/film.mjs": "",
  "game/tests/barrel-unit.mjs": 'src("user.ts");',
  "game/tests/folder-unit.mjs": "fs.readdirSync(dir)",
  "tools/a.sh": "",
  "tools/b.sh": "",
  "tools/both.sh": 'sh "$here/a.sh"\nsh "$here/b.sh"',
  "tools/tests/both_test.sh": '"$root/tools/both.sh"',
};
const nearCases = [
  ["game/src/left.ts", "game/src/right.ts", "both folder"],
  ["game/src/leaf.ts", "game/src/right.ts", "folder"],
  ["game/src/right.ts", "game/src/right.ts", "both folder helped hub"],
  ["game/src/left.ts", "game/src/leaf.ts", "both folder helped hub"],
  ["game/src/hub.ts", "game/src/right.ts", "folder helped hub"],
  ["game/tests/hub-unit.mjs", "game/src/leaf.ts", "folder hub"],
  ["game/tests/helpers/setup.mjs", "game/src/leaf.ts", "folder helped"],
  ["game/tests/helpers/inner.mjs", "game/src/leaf.ts", "folder helped"],
  ["game/src/far1.ts", "game/src/far2.ts", "folder village"],
  ["game/src/deep.ts", "game/src/far2.ts", "folder"],
  ["game/src/user.ts", "game/src/barrel/one.ts", "barrel folder"],
  ["game/src/user.ts", "game/src/barrel/apart.ts", "folder"],
  ["game/src/ruler.ts", "game/src/maths.ts", "film folder ruler"],
  ["game/src/ruler.ts", "game/src/quiet.ts", "folder"],
  ["game/tests/e2e/film.mjs", "game/src/quiet.ts", "film folder"],
  ["tools/a.sh", "tools/b.sh", "both"],
  ["game/src/leaf.ts", "game/src/right.ts game/package.json", "both folder helped hub"],
  ["game/src/leaf.ts", "game/src/right.ts game/public/world/map.json", "both folder helped hub"],
  ["game/src/leaf.ts", "game/src/right.ts game/src/body.bin", "both folder helped hub"],
  ["game/src/leaf.ts", "game/src/right.ts places/levi/data.json", "both folder helped hub"],
  ["game/src/leaf.ts", "game/src/right.ts game/tests/unit.mjs", "both folder helped hub"],
  ...[".nvmrc", "game/wrangler.jsonc", "game/placeConfig.ts", "game/wranglerPlace.mjs", "game/worker/tsconfig.json", "game/tests/helpers/shortStacks.mjs", "game/tests/helpers/ordinaryDay.mjs", "game/tests/helpers/villageRun.mjs", "game/tests/helpers/fingerprint.mjs"].map(
    (f) => ["game/src/leaf.ts", `game/src/right.ts ${f}`, "both folder helped hub"],
  ),
  ["game/src/leaf.ts", "game/src/right.ts places/levi/extra.ts", "folder"],
  ["game/src/leaf.ts", "game/src/right.ts game/src/hub.css", "folder"],
];
for (const [ours, theirs, want] of nearCases)
  for (const [one, other] of [[ours, theirs], [theirs, ours]]) {
    const tests = testsForBoth(Object.keys(hub), (f) => hub[f], one.split(" "), other.split(" "), true);
    const got = tests.map((t) => t.split("/").pop().replace(/[-_](unit|test)\..*/, "")).sort().join(" ");
    if (got !== want) {
      console.error(`FAIL near: ${one} and ${other} select "${got}", not "${want}"`);
      process.exitCode = 1;
    }
  }
EOF
node "$tmp/select.mjs" "$root/tools/merge-check.mjs"

echo 'PASS merge-check refuses a merge that conflicts, does not type-check or fails a test both sides touch, and leaves nothing behind'
