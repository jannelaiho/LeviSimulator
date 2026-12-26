import fs from "node:fs";

const source = fs.readFileSync(new URL("../../src/art/styles.ts", import.meta.url), "utf8");

/** What `?style=` opens: every art style, finished or not, and `today`, the plain look the game falls back to after crashes. */
export const STYLE_IDS = [...[...source.matchAll(/\{ id: "(\w+)", name: /g)].map((m) => m[1]), /NO_STYLE = "(\w+)"/.exec(source)[1]];

export function checkStyle(id) {
  if (!STYLE_IDS.includes(id)) throw new Error(`no art style "${id ?? ""}": --style is one of ${STYLE_IDS.join(", ")} (the plain rescue look is today)`);
}
