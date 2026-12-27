// A part made away from the origin and turned afterwards swings round the origin instead of turning in place.
import { readdirSync, readFileSync } from "node:fs";
import { ROOT } from "./helpers/world.mjs";

const SIZES = { box: 3, bx: 3, cyl: 4, cy: 4, sphere: 3 };
const ACROSS = { X: [1, 2], Y: [0, 2], Z: [0, 1] };
const MADE = new RegExp(`(?<![\\w.])(${Object.keys(SIZES).join("|")})\\(`, "g");

function argsFrom(text, open) {
  const args = [""];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (")]}".includes(c) && --depth === 0) return { args: args.map((a) => a.trim()), end: i + 1 };
    if (c === "," && depth === 1) args.push("");
    else if (depth) args[args.length - 1] += c;
    if ("([{".includes(c)) depth++;
  }
  return { args, end: text.length };
}

const isZero = (arg) => Number(arg ?? 0) === 0;

function swungParts(text) {
  const found = [];
  for (const made of text.matchAll(MADE)) {
    const { args, end } = argsFrom(text, made.index + made[0].length - 1);
    const turn = /^\s*\.rotate([XYZ])\(/.exec(text.slice(end, end + 80));
    if (!turn || isZero(argsFrom(text, end + turn[0].length - 1).args[0])) continue;
    const at = args.slice(SIZES[made[1]]);
    if (ACROSS[turn[1]].some((axis) => !isZero(at[axis]))) found.push(text.slice(0, made.index).split("\n").length);
  }
  return found;
}

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(swungParts("box(1, 1, 1, 0, 2, 0)\n  .rotateX(0.3)").length === 1, "a part turned after it was moved is found");
ok(swungParts("box(1, f(1, 2), 1).rotateX(0.3).translate(0, 2, 0)").length === 0, "a part turned first is fine");
ok(swungParts("cyl(1, 1, 1, 8, 0, 2, 0).rotateY(0.3)").length === 0, "a part on the axis that it turns about is fine");

let files = 0;
const swung = [];
for (const dir of ["src", "../places"])
  for (const name of readdirSync(`${ROOT}${dir}`, { recursive: true })) {
    if (!name.endsWith(".ts")) continue;
    files++;
    for (const line of swungParts(readFileSync(`${ROOT}${dir}/${name}`, "utf8"))) swung.push(`${dir}/${name}:${line}`);
  }
ok(files > 500, `the game's code was read (${files} files)`);
ok(swung.length === 0, `every part is turned before it is moved: turn it with .rotate…() first, then .translate() it (${swung.join(", ") || "none swings"})`);

process.exit(bad ? 1 : 0);
