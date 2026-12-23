import assert from "node:assert/strict";
import { setHtml, setPlain } from "../src/ui/writeOnce.ts";

const element = () => {
  const writes = [];
  return {
    writes,
    set innerHTML(v) {
      writes.push(`html ${v}`);
    },
    set textContent(v) {
      writes.push(`text ${v}`);
    },
  };
};

const score = element();
for (let frame = 0; frame < 3; frame++) setHtml(score, "<b>12</b>");
setHtml(score, "<b>20</b>");
setHtml(score, "<b>12</b>");
assert.deepEqual(score.writes, ["html <b>12</b>", "html <b>20</b>", "html <b>12</b>"], "the same markup is written once, a change every time");

const line = element();
for (let frame = 0; frame < 3; frame++) setPlain(line, "");
setPlain(line, "Your throw.");
assert.deepEqual(line.writes, ["text ", "text Your throw."], "an empty line is written too");

const other = element();
setPlain(other, "Your throw.");
assert.deepEqual(other.writes, ["text Your throw."], "each element has its own memory");

const both = element();
setHtml(both, "a");
setPlain(both, "b");
setHtml(both, "a");
assert.deepEqual(both.writes, ["html a", "text b", "html a"], "the two ways of writing share it");

console.log("ok writeonce-unit");
