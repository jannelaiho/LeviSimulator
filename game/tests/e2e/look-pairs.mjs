// The fixed set of pictures for a change to looks: this tree beside the commit it left main at, in every art style; see the look skill.
//   node tests/e2e/look-pairs.mjs <out dir> [--before <commit>] [--after <commit>] [--style kunta]... [--only people]...
//   Without --after it is the files as they lie here, committed or not. A second run into the same folder takes only
//   the "after" pictures again while the commit before stays the same.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { chromium } from "playwright";
import { touchesRooms } from "../helpers/changesLooks.mjs";
import { looksMark, STYLES, sheetName } from "../helpers/doneFor.mjs";
import { comparePictures, inWords } from "./helpers/comparePictures.mjs";
import { withDevPage } from "./helpers/devPage.mjs";
import { leftMainAt } from "./helpers/leftMain.mjs";
import { GPU_ARGS } from "./lib.mjs";

const SIZE = "640x360";
// the game picks low graphics by itself on software WebGL
const LOOK = `--gfx high --seed 1 --size ${SIZE} --freeze --no-hud --settle 30 --at square`.split(" ");
// each holds about 3 GB on software WebGL
const BROWSERS = Number(process.env.LOOK_PAIRS_BROWSERS) || 4;
// people outside the view of the game's own camera are not drawn, so it has to look about where --cam does
const go = (x, z, yaw = 0, view = 0) => ["--do", `L.rig.yaw=${view},L.commands.push({type:"teleport",x:${x},z:${z},yaw:${yaw}})`, "--do", "frames:20"];
// L.setup answers with a reason instead of throwing, which would leave a picture of the wrong thing
const setup = (call) => ["--do", `Promise.resolve(L.setup.${call}).then((r)=>{if(r!==true)throw new Error("setup: "+r)})`];

const AURORA = `(()=>{for(let d=0;d<30;d++)for(const h of L.events.rules.plan(d))if(h.kind==="aurora")return void (L.state.time=(h.start+h.end)/2);throw new Error("no northern lights in 30 days")})()`;

// outfits and the like come from one row of random numbers: how many were drawn before must not decide them
const RESEED = ["--do", "window.__seed.reseed()"];
const LOW = `(()=>{const s=document.querySelector(".gfx-q select");s.value="low";s.dispatchEvent(new Event("change"))})()`;
const row = (carriers) => [...go(-1351.2, -1651.2, 0.8), ...setup(`row(5, 0.7, ${carriers})`)];
const CAR = "-1352, -1657, 2.4";
const STREET = [
  "--time",
  "12:00",
  ...go(-1345, -1645),
  ...setup(`traffic(${CAR})`),
  ...RESEED,
  ...setup(`wheelSnow(${CAR})`),
  "--cam",
  "-1349.5,205.2,-1651.5,-1358,205.8,-1660",
];

/** Each stop stands for something that changed unseen before. They are taken in this order, night before day because each change of the hour costs ten seconds, and each works without the others. All are on high graphics but `low`, a computer switched to low, which stays last because nothing switches back. */
export const STOPS = {
  night: [
    "--time",
    "21:00",
    ...row(false),
    ...setup("traffic(null)"),
    ...RESEED,
    ...setup("chaser(4.9, 2.8)"),
    "--cam",
    "-1352.1,204.8,-1652.1,-1355,204.2,-1655",
  ],
  sky: ["--time", "21:00", ...go(-1336, -1648), "--do", AURORA, "--do", "frames:120", "--cam", "-1336,206,-1648,-1336,205,-1680"],
  room: ["--time", "21:00", ...setup('interior("v12", "bar")'), "--cam", "2,1.9,4,-1,1.2,-3"],
  track: ["--do", 'L.commands.push({type:"leave"})', "--do", "frames:60", "--time", "12:00", ...go(-2538, 158), "--cam", "-2540,201.5,156,-2547,197.4,153"],
  chairs: ["--time", "12:00", ...go(-60, 1262, 2.18, 2.18), "--cam", "-70,303,1262,-110,286,1290", "--crop", "240,190,240,135"],
  yard: ["--time", "12:00", ...go(-1468, -1838, 2.8), "--cam", "-1468,226,-1838,-1482,200,-1795"],
  people: ["--time", "12:00", ...row(true), "--cam", "-1351.6,204.8,-1652.2,-1354.1,204.2,-1655.3"],
  street: STREET,
  low: ["--do", LOW, ...STREET],
};

/** Started as a phone, which leaves out and simplifies things that a computer switched to low keeps. One game of its own for all of them. */
export const PHONES = {
  "phone-cars": ["--time", "21:00", ...go(-1322, -1655, -0.9), "--cam", "-1320,204.5,-1657,-1310,203.6,-1664"],
  "phone-yard": ["--time", "21:00", ...go(-1468, -1838, 2.8), "--cam", "-1468,226,-1838,-1482,200,-1795"],
};
const PHONE_LOOK = `--phone --low --dpr 1 --seed 1 --size ${SIZE} --freeze --no-hud --settle 30 --at square`.split(" ");

const BUTTON_SIZE = "844x390";
const BUTTON_LOOK = `--phone --seed 1 --size ${BUTTON_SIZE} --freeze --settle 6 --at square`.split(" ");
// frames come from the seeded clock, which runs while a step's promise is awaited
const FRAMES = "const frames=(n)=>new Promise((r)=>{const f=()=>n--?requestAnimationFrame(f):r();f()});";
/** Puts the player by the nearest villager who stands still and is offered this action: `ahead` is metres in front of them, negative behind. */
const byVillager = (action, ahead) => [
  "--time",
  "12:00",
  "--do",
  `(async()=>{${FRAMES}const me=L.state.player;const d=(b)=>Math.hypot(b.x-me.x,b.z-me.z);for(const b of L.npcs.hittables([]).sort((a,b)=>d(a)-d(b)).slice(0,60)){const yaw=b.yaw+(${ahead}>0?Math.PI:0);L.commands.push({type:"teleport",x:b.x-Math.sin(b.yaw)*${ahead},z:b.z-Math.cos(b.yaw)*${ahead},yaw});L.rig.yaw=yaw+1.2;L.rig.autoFollow=false;L.rig.snap();await frames(2);const{x,z}=b;await frames(30);if(Math.hypot(b.x-x,b.z-z)<0.1&&window.__leviTargets()[0]?.id==="${action}")return}throw new Error("no villager near the square is offered ${action}")})()`,
];
// the words the button says, which the run prints and the sheet shows
const CAPTION = `(()=>{const b=document.querySelector(".tc .tc-e");const t=b?.checkVisibility()&&b.querySelector(".tx")?.innerText.trim();if(!t)throw new Error("no action button with words on screen");return "button: "+t.replace(/\\s+/g," ")})()`;
const button = (...steps) => [...steps, "--do", "frames:10", "--do", CAPTION];

/** The phone's action button, on the whole phone screen: taken only when asked for with --only, each in a game of its own. */
export const BUTTONS = {
  "button-pickpocket": button(...byVillager("crime:pickpocket", -0.9)),
  "button-talk": button(...byVillager("talk", 1.2)),
  "button-order": button("--time", "21:00", ...setup('interior("v12", "bar")'), "--do", "frames:60"),
  "button-sit": button("--time", "12:00", ...setup('interior("v12")'), "--do", "frames:60", "--do", 'L.commands.push({type:"leave"})', "--do", "frames:60"),
  "button-car": button("--time", "12:00", ...setup('vehicle("car")'), "--do", "frames:150"),
};

/** Rooms seen from close by, drawn by rooms.html without the game: taken only for a change to rooms, or when asked for with --only. */
export const ROOMS = {
  concert: "room=v40&hour=23&from=0,2.2,0&to=0,3,-8&t=3&bar=1.6",
  club: "room=v3&hour=23.5&from=-1,2.4,1.5&to=1.5,1.6,-7&t=3&bar=1",
  kitchen: "room=v1&hour=19&from=-4.2,2,-5.2&to=-2.3,1.1,-7&t=5&bar=2.5",
  counter: "room=v0&hour=21.5&from=-3.4,1.9,-1.9&to=-3.7,1.2,-4.5&t=14.5&bar=7.25",
};

/** This row comes from the model gallery, since no animal of the game stands still at a known place. */
const ANIMALS = "animals";
const [WIDTH, HEIGHT] = SIZE.split("x").map(Number);
const GALLERY = `set=beasts&kind=moose,reindeer,reindeer,husky,fox&act=stand,stand,walk,trot,stand&at=0.3&coat=0,0,1,1,0&yaw=1&gap=1.8&dist=10.6&eye=1.8&look=1.1&w=${WIDTH}&h=${HEIGHT}`;
const ROWS = [...Object.keys(STOPS), ...Object.keys(PHONES), ANIMALS, ...Object.keys(ROOMS), ...Object.keys(BUTTONS)];

const GAME = path.resolve(import.meta.dirname, "../..");
const git = (...args) => execFileSync("git", ["-C", GAME, ...args], { encoding: "utf8" }).trim();

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { before: { type: "string" }, after: { type: "string" }, style: { type: "string", multiple: true }, only: { type: "string", multiple: true } },
});
const styles = opt.style ?? STYLES;
const unknown = [...styles.filter((s) => !STYLES.includes(s)), ...(opt.only ?? []).filter((s) => !ROWS.includes(s))];
const usage = `usage: node tests/e2e/look-pairs.mjs <out dir> [--before <commit>] [--after <commit>] [--style ${STYLES.join("|")}]... [--only ${ROWS.join("|")}]...`;
if (positionals.length !== 1 || unknown.length) {
  console.error(unknown.length ? `look-pairs: unknown: ${unknown.join(", ")}\n${usage}` : usage);
  process.exit(2);
}
if (!process.env.LOOK_PAIRS_GATED) {
  const gated = spawn("sh", ["tests/e2e/gate.sh", process.execPath, ...process.argv.slice(1)], {
    cwd: GAME,
    stdio: "inherit",
    detached: true,
    // --freeze needs software WebGL, also on a computer with a graphics card
    env: { ...process.env, LOOK_PAIRS_GATED: "1", E2E_RENDER: "software" },
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.kill(-gated.pid, signal));
  process.exit(await new Promise((resolve) => gated.on("close", (status) => resolve(status ?? 1))));
}
const commitOf = (ref) => git("rev-parse", "--verify", `${ref}^{commit}`);
const canonical = () => {
  try {
    return execFileSync("sh", [path.resolve(GAME, "../tools/role.sh"), "--print-repo"], {
      cwd: GAME,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    console.log("look-pairs: GitHub did not say which repository is the canonical one, so the main of every remote counts");
    return null;
  }
};
let newer;
let commit;
try {
  newer = opt.after && commitOf(opt.after);
  commit = opt.before ? commitOf(opt.before) : leftMainAt(GAME, newer ?? "HEAD", canonical());
} catch (e) {
  console.error(`look-pairs: FAILED: ${e.message}`);
  process.exit(2);
}
const changed = [
  ...git("diff", "--name-only", "--no-renames", commit, ...(newer ? [newer] : [])).split("\n"),
  ...(newer ? [] : git("ls-files", "--others", "--exclude-standard", "--full-name", ":/").split("\n")),
];
const repo = git("rev-parse", "--show-toplevel");
/** What the change says about looks now, so that tools/open-pr.sh can tell whether a sheet shows it. */
const markNow = () => {
  try {
    return looksMark(repo, commit, newer);
  } catch (e) {
    console.log(`look-pairs: tools/open-pr.sh will not know these sheets: ${e.message}`);
    return "";
  }
};
const mark = opt.only ? "" : markNow();
const roomFile = changed.find(touchesRooms);
const rows = ROWS.filter((s) => (opt.only ? opt.only.includes(s) : !(s in BUTTONS) && (roomFile || !(s in ROOMS))));
const PLACES = { ...STOPS, ...PHONES, ...BUTTONS };
const stops = rows.filter((s) => s in PLACES);
const pageRows = rows.filter((s) => !stops.includes(s));
// a button's row leaves the villager or the room it needed behind, so it shares its game with no other
const games = [stops.filter((s) => s in STOPS), stops.filter((s) => s in PHONES), ...stops.filter((s) => s in BUTTONS).map((s) => [s])].filter((g) => g.length);
const column = stops.some((s) => s in BUTTONS) ? Number(BUTTON_SIZE.split("x")[0]) : WIDTH;
const out = path.resolve(process.env.INIT_CWD ?? process.cwd(), positionals[0]);
const temp = mkdtempSync(path.join(tmpdir(), "look-pairs-"));
const children = new Set();
// a picture depends on the stops before it, so those of another choice of stops are no pair
const folder = (side) => path.join(out, side, opt.only ? rows.join("-") : "all");

let cleaning = null;
/** Waits for the builds and servers to end: one that still writes would leave its folder behind. */
const cleanUp = () =>
  (cleaning ??= (async () => {
    const ended = [...children].map((c) => new Promise((resolve) => c.once("close", resolve)));
    for (const c of children) c.kill();
    await Promise.race([Promise.all(ended), new Promise((resolve) => setTimeout(resolve, 10000))]);
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    git("worktree", "prune");
  })());
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => void cleanUp().finally(() => process.exit(130)));

function run(command, args, cwd, onLine = () => {}, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    children.add(child);
    let text = "";
    const take = (chunk) => {
      text += chunk;
      onLine(text);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("close", (status) => {
      children.delete(child);
      // the rest of the run stands still while it is being stopped
      if (!cleaning) resolve({ status, text });
    });
  });
}

async function serve(root, name) {
  if (!stops.length) return { root };
  const dist = path.join(temp, name);
  // tools/check.sh may be building this tree too. A commit's tree is its own, and an old commit's vite may not know the option.
  const beside = root === GAME ? ["--bypass-lock"] : [];
  const built = await run(process.execPath, ["node_modules/vite/bin/vite.js", "build", ...beside, "--outDir", dist, "--emptyOutDir"], root);
  if (built.status !== 0) throw new Error(`the ${name} build failed:\n${built.text.slice(-2000)}`);
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`the ${name} server did not say its address in 60 s`)), 60000);
    run(
      "sh",
      ["tests/e2e/look-serve.sh", "--dist", dist],
      GAME,
      (text) => {
        const url = /Local:\s+(http:\S+?)\/?\s/.exec(stripVTControlCharacters(text))?.[1];
        if (url) {
          clearTimeout(late);
          resolve({ root, url });
        }
      },
      { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0", TMPDIR: temp },
    ).then(({ text }) => reject(new Error(`the ${name} server ended:\n${text.slice(-1000)}`)));
  });
}

/** Takes the pictures of one build in one style. A stop that fails is left out and the rest still taken; returns why, by stop, for each stop the failed one that its browser was started after, and the page's clock at each picture. */
async function shoot(base, style, dir) {
  mkdirSync(dir, { recursive: true });
  for (const s of stops) rmSync(path.join(dir, `${s}.png`), { force: true });
  const failed = {};
  const since = {};
  const clocks = {};
  const captions = {};
  for (let left of games) {
    while (left.length) {
      const look = left[0] in BUTTONS ? BUTTON_LOOK : left[0] in PHONES ? PHONE_LOOK : LOOK;
      const args = left.flatMap((s) => [...RESEED, ...PLACES[s], "--shot", s]);
      const { status, text } = await run(process.execPath, ["tests/e2e/look.mjs", base, dir, "--style", style, ...look, ...args], GAME);
      for (const [, clock, shot] of text.matchAll(/"clock":(\d+),"shot":"([^"]+)"/g)) clocks[path.basename(shot, ".png")] = Number(clock);
      const caption = /"button: ((?:[^"\\]|\\.)*)"/.exec(text)?.[1];
      if (left[0] in BUTTONS && caption) captions[left[0]] = JSON.parse(`"${caption}"`);
      if (status === 0) break;
      const why = /"errors?":\s*(\[?".*)/.exec(text)?.[1] ?? text.slice(-500);
      const at = left.findIndex((s) => !existsSync(path.join(dir, `${s}.png`)));
      // every picture is there, so the page itself reported a fault such as a broken shader
      if (at < 0) {
        failed.page = why;
        break;
      }
      const failedStop = left[at];
      failed[failedStop] = why;
      left = left.slice(at + 1);
      for (const s of left) since[s] = failedStop;
    }
  }
  return { failed, since, clocks, captions };
}

const drawRoom = (query) => {
  window.__rooms.draw(query);
  return window.__rooms.png();
};

/** The gallery and the rooms are on the dev server only, so each side gets its own. Returns why, by style and row, for a picture that failed. */
async function shootPages(root, side, chosen) {
  const browser = await chromium.launch({ args: GPU_ARGS, handleSIGINT: false });
  const failed = {};
  const take = async (style, url, taken, use) => {
    const file = (row) => path.join(folder(side), style, `${row}.png`);
    mkdirSync(path.join(folder(side), style), { recursive: true });
    for (const row of taken) rmSync(file(row), { force: true });
    const page = { browser, root, cacheDir: path.join(temp, `${side}-vite`), url: `${url}&style=${style}`, viewport: { width: WIDTH, height: HEIGHT } };
    try {
      const { answer, errors } = await withDevPage(page, use);
      if (errors.length) throw new Error(errors[0]);
      for (const row of taken) if (answer[row]) writeFileSync(file(row), answer[row]);
    } catch (e) {
      for (const row of taken) (failed[style] ??= {})[row] = e.message;
    }
  };
  const rooms = pageRows.filter((s) => s in ROOMS);
  for (const style of chosen) {
    if (pageRows.includes(ANIMALS)) await take(style, `gallery.html?${GALLERY}`, [ANIMALS], async (p) => ({ [ANIMALS]: await p.screenshot() }));
    if (rooms.length)
      await take(style, "rooms.html?", rooms, async (p, errors) => {
        const shots = {};
        for (const row of rooms) {
          const png = await p.evaluate(drawRoom, `${ROOMS[row]}&gfx=high`).catch((e) => void errors.push(e.message));
          const [why] = errors.splice(0);
          if (why) (failed[style] ??= {})[row] = why;
          else shots[row] = Buffer.from(png.split(",")[1], "base64");
        }
        return shots;
      });
  }
  await browser.close();
  return failed;
}

const data = (file) => `data:image/png;base64,${readFileSync(file).toString("base64")}`;
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Before, after and what moved between them, one row a stop. Says whether a pair was taken at two different moments. */
async function sheet(browser, style, faults, shownMark) {
  const page = await browser.newPage({ viewport: { width: column * 3 + 16, height: 400 } });
  const shown = [];
  let apart = false;
  let whole = [faults.before, faults.after].every(({ failed: broken }) => !Object.keys(broken).length);
  for (const s of rows) {
    const files = ["before", "after"].map((side) => path.join(folder(side), style, `${s}.png`));
    const [before, after] = files.map((f) => (existsSync(f) ? data(f) : null));
    const pair = before && after ? await page.evaluate(comparePictures, { before, after }) : null;
    const share = pair ? inWords(pair) : "no pair";
    if (!pair) {
      unpaired++;
      whole = false;
    }
    const restarted = pair && faults.before.since[s] !== faults.after.since[s];
    const late = Math.abs(faults.before.clocks[s] - faults.after.clocks[s]) / 1000;
    let says = share;
    if (restarted) says += ", but one side was started again after a stop that failed, so people and clouds stand elsewhere";
    // a frame or two is normal between two builds
    else if (pair && !(late < 0.1)) {
      says += `, but taken ${late.toFixed(1)} s apart, so what moves stands elsewhere: take them again`;
      apart = true;
    }
    const [was, is] = ["before", "after"].map((side) => faults[side].captions?.[s]);
    const what = s in BUTTONS || s in PHONES ? "a phone" : `${s === "low" ? "the street on low" : "high"} graphics`;
    const words = is === undefined ? "" : was === undefined || was === is ? `, "${is}"` : `, "${was}" before and "${is}" after`;
    const row = `${s} (${what}${words}): ${says}`;
    console.log(`look-pairs: ${style} ${row}`);
    const cell = (url, side) => (url ? `<img src="${url}">` : `<p class="none">no picture: ${esc(faults[side].failed[s] ?? "see the log")}</p>`);
    shown.push(`<h2>${esc(row)}</h2><div>${cell(before, "before")}${cell(after, "after")}${pair ? `<img src="${pair.marked}">` : ""}</div>`);
  }
  await page.setContent(
    `<style>body{margin:0;background:#111;color:#fff;font:16px sans-serif}div{display:flex;gap:8px}h1,h2{font-size:18px;margin:6px 8px}h1{width:${column - 16}px}img,.none{width:${column}px}.none{margin:0;padding:8px;box-sizing:border-box}</style><div><h1>${esc(style)}, before (${commit.slice(0, 8)})</h1><h1>after (${newer ? newer.slice(0, 8) : `${git("rev-parse", "HEAD").slice(0, 8)}${git("status", "--porcelain", "--", ".") ? " and files not committed" : ""}`})</h1><h1>what changed</h1></div>${shown.join("")}`,
  );
  const file = path.join(out, sheetName(style, whole && !apart && shownMark));
  await page.screenshot({ path: file, type: "jpeg", quality: 88, fullPage: true });
  await page.close();
  console.log(`look-pairs: sheet ${file}`);
  return { apart };
}

/** A commit, built from a tree of its own. */
async function serveCommit(sha, name) {
  const tree = path.join(temp, `${name}-tree`);
  git("worktree", "add", "--quiet", "--detach", tree, sha);
  const root = path.join(tree, path.relative(repo, GAME));
  const lock = (dir) => readFileSync(path.join(dir, "package-lock.json"), "utf8");
  if (lock(root) === lock(GAME)) symlinkSync(path.join(GAME, "node_modules"), path.join(root, "node_modules"));
  else {
    console.log(`look-pairs: the ${name} side has other packages, installing them`);
    const { status, text } = await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], root);
    if (status !== 0) throw new Error(`npm ci failed for the ${name} side:\n${text.slice(-1000)}`);
  }
  return serve(root, name);
}

console.log(`look-pairs: before is ${git("log", "-1", "--format=%h %s", commit)}`);
if (roomFile && !opt.only) console.log(`look-pairs: ${roomFile} changed, so ${Object.keys(ROOMS).join(", ")} are pictured too`);
let failed = false;
let unpaired = 0;
const oldSheet = new RegExp(`^sheet-(${styles.join("|")})(-of-[0-9a-f]+)?\\.jpg$`);
for (const name of existsSync(out) ? readdirSync(out) : []) if (oldSheet.test(name)) rmSync(path.join(out, name));
try {
  const noteFile = path.join(out, "before", "taken.json");
  // pictures taken by another version of the tools may stand a little differently
  const tools = createHash("sha256");
  for (const f of [
    "look-pairs.mjs",
    "look.mjs",
    "lib.mjs",
    "look-pictures.mjs",
    "helpers/devPage.mjs",
    "helpers/pictureView.mjs",
    "helpers/seededPage.mjs",
    "helpers/seededTrip.mjs",
  ])
    tools.update(readFileSync(path.join(import.meta.dirname, f)));
  const key = `${commit} ${tools.digest("hex")}`;
  let note = existsSync(noteFile) ? JSON.parse(readFileSync(noteFile, "utf8")) : {};
  const fresh = note.key === key;
  if (!fresh) rmSync(path.join(out, "before"), { recursive: true, force: true });
  if (!fresh) note = { key, clocks: {}, captions: {} };
  const slot = (style) => path.relative(out, path.join(folder("before"), style));
  const missing = styles.filter((style) => !(note.clocks[slot(style)] && rows.every((s) => existsSync(path.join(folder("before"), style, `${s}.png`)))));
  const [after, before] = await Promise.all([
    newer ? serveCommit(newer, "after") : serve(GAME, "after"),
    missing.length ? serveCommit(commit, "before") : null,
  ]);
  const faults = Object.fromEntries(
    styles.map((s) => [
      s,
      { before: { failed: {}, since: {}, clocks: note.clocks[slot(s)] ?? {}, captions: note.captions[slot(s)] }, after: { failed: {}, since: {}, clocks: {} } },
    ]),
  );
  const sides = { after: { base: after, chosen: styles }, before: { base: before, chosen: missing } };
  const jobs = Object.entries(sides).flatMap(([side, { base, chosen }]) => (stops.length ? chosen.map((style) => [side, style, base]) : []));
  const report = (side, style, stop, why) => {
    console.log(`look-pairs: ${side} ${style} ${stop} FAILED: ${why}`);
    failed = true;
  };
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const [side, style, base] = job;
      const t = Date.now();
      faults[style][side] = await shoot(base.url, style, path.join(folder(side), style));
      console.log(`look-pairs: ${side} ${style}: ${Math.round((Date.now() - t) / 1000)} s`);
      for (const [stop, why] of Object.entries(faults[style][side].failed)) report(side, style, stop, why);
    }
  };
  if (pageRows.length)
    for (const [side, { base, chosen }] of Object.entries(sides)) if (chosen.length) sides[side].pages = await shootPages(base.root, side, chosen);
  await Promise.all(Array.from({ length: BROWSERS }, worker));
  for (const [side, { chosen, pages }] of Object.entries(sides))
    for (const style of pages ? chosen : []) {
      const { failed: broken, clocks } = faults[style][side];
      for (const row of pageRows) {
        // these pages have no clock: each picture is the same moment
        clocks[row] = 0;
        const why = pages[style]?.[row];
        if (!why) continue;
        broken[row] = why;
        report(side, style, row, why);
      }
    }
  const browser = await chromium.launch({ handleSIGINT: false });
  const same = !mark || markNow() === mark;
  if (!same) console.log("look-pairs: files changed during the run, so tools/open-pr.sh will ask for new sheets");
  for (const style of styles) {
    const { apart } = await sheet(browser, style, faults[style], same && mark);
    const { failed: broken, clocks } = faults[style].before;
    // the next run takes a side again that may be the odd one out
    if (apart || Object.keys(broken).length) delete note.clocks[slot(style)];
    else note.clocks[slot(style)] = clocks;
    note.captions[slot(style)] = faults[style].before.captions;
  }
  writeFileSync(noteFile, JSON.stringify(note));
  await browser.close();
  if (unpaired) console.log(`look-pairs: ${unpaired} of ${styles.length * rows.length} pairs are missing`);
} catch (e) {
  console.error(`look-pairs: FAILED: ${e.message}`);
  failed = true;
} finally {
  await cleanUp();
}
process.exit(failed ? 1 : 0);
