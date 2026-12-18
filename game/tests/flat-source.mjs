// Source with comments and whitespace removed, for wiring checks on code that cannot run in Node.
import { readFileSync } from "node:fs";

export function flatSource(url) {
  return readFileSync(url, "utf8")
    .replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
    .replace(/\s+/g, "")
    .replace(/,([)\]}])/g, "$1")
    .replace(/([\w)\]])!(?!=)/g, "$1");
}
