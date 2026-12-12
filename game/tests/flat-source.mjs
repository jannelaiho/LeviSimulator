// A source file with comments and all whitespace removed, trailing commas and TypeScript non-null "!" dropped: for the
// few unit checks about wiring inside code that cannot run in Node (the Durable Object room, the browser socket), so
// a re-wrap, a renamed local or a moved comment does not change what they match.
import { readFileSync } from "node:fs";

export function flatSource(url) {
  return readFileSync(url, "utf8")
    .replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
    .replace(/\s+/g, "")
    .replace(/,([)\]}])/g, "$1")
    .replace(/([\w)\]])!(?!=)/g, "$1");
}
