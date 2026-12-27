// A row of people at six moments of a pose, this tree beside the commit it left main at, in every art style; see the look skill.
//   node tests/e2e/pose-pairs.mjs <out dir> --pose drill [--pose shovel]... [--before <commit>] [--build small]... [--yaw 2.4,0.5] [--gap 1.15] [--style kunta]...
//   --film 0.4 [--film 1]... [--step 2]: one person at six successive frames from that second of the pose, eased as in the game
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { STYLES } from "../helpers/doneFor.mjs";
import { comparePictures, inWords } from "./helpers/comparePictures.mjs";
import { checkOut, GAME, saveSheet, withDevPage } from "./helpers/devPage.mjs";
import { canonicalRepo, leftMainAt } from "./helpers/leftMain.mjs";
import { GPU_ARGS } from "./lib.mjs";
import { checkStyle } from "./look-styles.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    pose: { type: "string", multiple: true },
    build: { type: "string", multiple: true, default: [""] },
    before: { type: "string" },
    yaw: { type: "string" },
    gap: { type: "string" },
    style: { type: "string", multiple: true, default: STYLES },
    film: { type: "string", multiple: true },
    step: { type: "string" },
  },
});
const [out] = positionals;
if (!out || !opt.pose || (opt.step && !opt.film)) {
  console.error(
    "usage: node tests/e2e/pose-pairs.mjs <out dir> --pose <name>... [--before <commit>] [--build small]... [--yaw 2.4,0.5] [--gap 1.15] [--style kunta]... [--film <second>... [--step <frames>]]",
  );
  process.exit(2);
}
for (const style of opt.style) checkStyle(style);
const SIZE = { width: 1500, height: 560 };
// what this tree draws the row with, so the commit before draws the same row
const BRING = ["poses.html", "src/debug/poses.ts", "src/debug/still.ts"];
const ROWS = opt.pose.flatMap((pose) =>
  opt.build.flatMap((build) =>
    (opt.film ?? [undefined]).map((film) => ({ pose, build, film, name: [pose, build, film && `from ${film} s`].filter(Boolean).join(" ") })),
  ),
);
const queryOf = ({ pose, build, film }) =>
  String(
    new URLSearchParams({
      pose,
      ...(build && { build }),
      ...(opt.yaw && { yaw: opt.yaw }),
      ...(opt.gap && { gap: opt.gap }),
      ...(film !== undefined && { film }),
      ...(opt.step && { step: opt.step }),
    }),
  );

/** Every row in one style: a PNG data URL each, or why there is none. */
async function shoot(tree, style) {
  const shots = {};
  try {
    const { errors } = await withDevPage({ browser, ...tree, url: `poses.html?${new URLSearchParams({ style })}`, viewport: SIZE }, async (page, errors) => {
      for (const row of ROWS) {
        const url = await page.evaluate((query) => window.__poses.draw(query), queryOf(row)).catch((e) => void errors.push(e.message.split("\n")[0]));
        const [why] = errors.splice(0);
        shots[row.name] = why ? { why } : { url };
      }
    });
    if (errors.length) throw new Error(errors[0]);
  } catch (e) {
    for (const { name } of ROWS) shots[name] = { why: e.message };
  }
  return shots;
}

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const cell = (side, { url, why }) => (url ? `<p>${side}</p><img src="${url}">` : `<p>${side}: no picture: ${esc(why)}</p>`);

const ref = opt.before ?? leftMainAt(GAME, "HEAD", canonicalRepo(GAME));
const commit = execFileSync("git", ["-C", GAME, "rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" }).trim();
const browser = await chromium.launch({ args: GPU_ARGS });
let old;
try {
  mkdirSync(out, { recursive: true });
  old = checkOut(commit, BRING);
  const compare = await browser.newPage();
  const rows = [];
  for (const style of opt.style) {
    const before = await shoot(old, style);
    const after = await shoot({}, style);
    for (const { name } of ROWS) {
      // a pose that this tree does not draw is a fault; one that the commit before lacks is only new
      if (after[name].why) process.exitCode = 1;
      const pair = before[name].url && after[name].url && (await compare.evaluate(comparePictures, { before: before[name].url, after: after[name].url }));
      const title = `${name}, ${style}: ${pair ? inWords(pair) : "no pair"}`;
      console.log(`pose-pairs: ${title}`);
      for (const [side, shot] of [
        ["before", before[name]],
        ["after", after[name]],
      ])
        if (shot.why) console.log(`pose-pairs: ${side} ${style} ${name} FAILED: ${shot.why}`);
      rows.push(`<h2>${esc(title)}</h2>${cell(`before (${esc(commit.slice(0, 8))})`, before[name])}${cell("after", after[name])}`);
    }
  }
  await compare.close();
  await saveSheet(browser, path.join(out, "sheet.png"), { width: SIZE.width, css: "h2,p{margin:6px 8px;font-size:18px}img{display:block}", rows });
} catch (e) {
  console.error(`pose-pairs: FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  old?.remove();
  await browser.close();
}
