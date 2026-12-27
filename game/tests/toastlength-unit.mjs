import { globSync, readFileSync } from "node:fs";

// five lines on a 568 px phone at the wheel, the least room a message ever has (ui/touchCss.ts)
const MOST = 150;
const LITERAL = String.raw`"(?:[^"\\\n]|\\.)*"|` + "`(?:[^`\\\\]|\\\\.)*`";
const SHOWN = [new RegExp(String.raw`\b(?:toast|say)\(\s*(?:\w+,\s*)?(${LITERAL})`, "g"), new RegExp(String.raw`\btext:\s*(${LITERAL}),\s*kind:`, "g")];
const VALUE = "six ch";
/** The longest text a value in the message can turn into, as far as it is written there. */
const longest = (_, value) => (value.match(/"[^"]*"/g) ?? []).map((s) => s.slice(1, -1)).reduce((a, b) => (b.length > a.length ? b : a), VALUE);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const root = new URL("..", import.meta.url).pathname;
const texts = [];
for (const file of globSync("src/**/*.ts", { cwd: root })) {
  const code = readFileSync(`${root}${file}`, "utf8");
  for (const shown of SHOWN)
    for (const [, literal] of code.matchAll(shown)) texts.push({ file, text: literal.slice(1, -1).replace(/\$\{([^}]*)\}/g, longest) });
}
ok(texts.length > 300, `finds the messages in the source (${texts.length})`);

const long = texts.filter(({ text }) => text.length > MOST);
ok(
  !long.length,
  `every message can be read whole on the smallest phone${long.map(({ file, text }) => `\n  ${file}: ${text.length} characters: ${text}`).join("")}`,
);

process.exit(failed ? 1 : 0);
