import { functionNames } from "./helpers/functionNames.mjs";

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const source = `const ä: number = 1;
export function walk(list: number[]) {
  const twice = (v: number) => v * 2;
  return list.map((v) => twice(v)).filter((v) => v > 0);
}
export class Crowd {
  private near = () => 1;
  constructor(private n: number) {}
  get size() { return this.n; }
  update(dt: number) {
    this.list.forEach(({ x }) => x + dt);
  }
}
export const feature = { id: "sled", start(ctx: unknown) { return () => ctx; } };
net.listen(QUEST, (id) => id);
both(() => "first", () => "second");
handlers.wave = function (x) { return x; };
`;
/** The name of the function that begins where `text` stands, `skip` characters into it. */
const named = (code, text, skip = 0) => {
  const lines = code.slice(0, code.indexOf(text) + skip).split("\n");
  return functionNames("game/src/a.ts", code)(lines.length - 1, lines.at(-1).length);
};
const is = (text, skip, name) => {
  const got = named(source, text, skip);
  ok(got === name, `${JSON.stringify(text)} is in "${name}"${got === name ? "" : `, not "${got}"`}`);
};
is("walk(list", 4, "walk");
is("(v: number) => v * 2", 0, "walk > twice");
is("(v) => twice", 0, "walk > map(...)");
is("map((v)", 0, "walk > map(...)");
is("filter(", 0, "walk > filter(...)");
is("(v) => v > 0", 0, "walk > filter(...)");
is("() => 1", 0, "Crowd > near");
is("constructor(", 11, "Crowd > constructor");
is("size()", 4, "Crowd > get size");
is("update(dt", 6, "Crowd > update");
is("update(dt", 0, "Crowd > update");
is("({ x })", 0, "Crowd > update > forEach(...)");
is("start(ctx", 5, "feature > start");
is("() => ctx", 0, "feature > start > (unnamed)");
is("(id) => id", 0, "listen(...)");
is("QUEST", 0, "listen(...)");
is('() => "first"', 0, "both(...)");
is("function (x)", 9, "wave");
is("handlers", 0, "wave");
is("const ä", 0, "");
const pair = "run(x, function a() {}, function b() {});";
ok(named(pair, "function a") === "run(...) > a" && named(pair, "function b") === "run(...) > b", "two functions given to one call each keep their own name");
const moved = `import "./other";\n\n${source.replace("const twice", "const more = 3;\n\n  const twice")}`;
ok(
  ["(v: number) => v * 2", "(v) => twice", "({ x })"].every((text) => named(moved, text) === named(source, text)),
  "a function that moved to another line keeps its name",
);
let refused = "";
try {
  functionNames("game/src/a.ts", "const = ;");
} catch (e) {
  refused = e.message;
}
ok(refused.startsWith("game/src/a.ts could not be read"), "a source that cannot be read is told, not left without names");

console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);
