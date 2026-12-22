import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
const tokens = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block`);
  const out = {};
  for (const m of css.slice(at).matchAll(/^ {2}(--[\w-]+):\s*([^;]+);/gm)) out[m[1]] ??= m[2].trim();
  return out;
};
const base = tokens(read("ui/style.css"), ":root");
const looks = { today: base };
for (const d of fs.readdirSync(new URL("../src/art", import.meta.url), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  looks[d.name] = { ...base, ...tokens(read(`art/${d.name}/ui.css`), `:root[data-art="${d.name}"]`) };
}

const colour = (vars, name) => {
  let v = vars[name];
  for (let m = /^var\((--[\w-]+)\)$/.exec(v); m; m = /^var\((--[\w-]+)\)$/.exec(v)) v = vars[m[1]];
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) return [0, 2, 4].map((i) => Number.parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const rgba = /^rgba\(([^)]+)\)$/.exec(v);
  if (rgba) return rgba[1].split(",").map(Number);
  throw new Error(`cannot read ${name}: ${v}`);
};
const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
const light = (c) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const PILL = [255, 255, 255, 0.12];
let bad = 0;
for (const [look, vars] of Object.entries(looks))
  for (const plate of ["--wheel", "--wheel-hub"])
    for (const text of ["--paper", "--sign", "--wheel-soft", "--wheel-off"]) {
      const worst = Math.min(
        ...[255, 0].map((v) => {
          const behind = over(colour(vars, plate), [v, v, v]);
          return contrast(over(colour(vars, text), behind), behind);
        }),
      );
      if (worst < 4.5) bad++;
      console.log(`${worst < 4.5 ? "FAIL" : "PASS"} ${look}: ${text} on ${plate} is ${worst.toFixed(2)}:1 at worst`);
    }
for (const [look, vars] of Object.entries(looks)) {
  const worst = Math.min(
    ...[255, 0].map((v) => {
      const pill = over(PILL, over(colour(vars, "--wheel"), [v, v, v]));
      return contrast(over(colour(vars, "--paper"), pill), pill);
    }),
  );
  if (worst < 4.5) bad++;
  console.log(`${worst < 4.5 ? "FAIL" : "PASS"} ${look}: the tabs and stack counters are ${worst.toFixed(2)}:1 at worst`);
}
process.exit(bad ? 1 : 0);
