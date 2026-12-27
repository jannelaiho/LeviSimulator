// The debug pages (rooms.html, movement.html), served from a game tree without building it.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "vite";

export const GAME = path.resolve(import.meta.dirname, "../../..");
const git = (...args) => execFileSync("git", ["-C", GAME, ...args], { encoding: "utf8" }).trim();

/** The game folder of a commit in a temporary checkout, with this tree's dependencies. `bring` lists files taken from this tree, `lend` those taken only when the commit has none. */
export function checkOut(ref, bring = [], lend = []) {
  const commit = git("rev-parse", "--verify", `${ref}^{commit}`);
  const temp = mkdtempSync(path.join(tmpdir(), "levi-before-"));
  const remove = () => {
    rmSync(temp, { recursive: true, force: true });
    git("worktree", "prune");
  };
  const stopped = () => {
    remove();
    process.exit(130);
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stopped);
  try {
    const tree = path.join(temp, "tree");
    git("worktree", "add", "--quiet", "--detach", tree, commit);
    const root = path.join(tree, path.relative(git("rev-parse", "--show-toplevel"), GAME));
    symlinkSync(path.join(GAME, "node_modules"), path.join(root, "node_modules"));
    for (const file of [...bring, ...lend.filter((f) => !existsSync(path.join(root, f)))]) copyFileSync(path.join(GAME, file), path.join(root, file));
    return { root, cacheDir: path.join(temp, "vite"), remove };
  } catch (e) {
    remove();
    throw e;
  }
}

/** Serves the tree at `root` without building it: its address and how to stop. */
export async function serveTree({ root = GAME, cacheDir } = {}) {
  const server = await createServer({
    root,
    configFile: path.join(root, "vite.config.ts"),
    cacheDir,
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false, forwardConsole: false },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${server.httpServer.address().port}`, close: () => server.close() };
}

/** Opens a debug page of the tree at `root`, runs `use(page, errors)` and returns its answer with the errors the page logged; `use` may take out those it deals with. */
export async function withDevPage({ browser, root = GAME, cacheDir, url, viewport }, use) {
  const errors = [];
  // the commit before may not know a flag that this tree adds
  const fault = (m) => m.type() === "error" || (root === GAME && m.text().startsWith("[flags] unknown"));
  const server = await serveTree({ root, cacheDir });
  const page = await browser.newPage({ viewport });
  try {
    const broke = new Promise((resolve) => page.once("pageerror", resolve));
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => fault(m) && errors.push(m.text().slice(0, 600)));
    await page.goto(`${server.url}/${url}`);
    const ready = page.waitForSelector("body[data-ready]", { state: "attached", timeout: 60000 });
    await Promise.race([ready, broke.then((e) => Promise.reject(e))]).catch((e) => Promise.reject(new Error(errors[0] ?? e.message)));
    return { answer: await use(page, errors), errors };
  } finally {
    await page.close();
    await server.close();
  }
}

export const imageTag = (file) =>
  `<img src="data:image/${path.extname(file).slice(1).replace("jpg", "jpeg")};base64,${readFileSync(file).toString("base64")}">`;

/** Chromium draws the top of a page again below this many pixels. */
const SHEET_MAX = 8192;

/** Saves rows of pictures under `head`; `css` is added to a dark sheet with white text. Rows that do not fit go on `<file>-2`, `-3` and so on. */
export async function saveSheet(browser, file, { width, css, head = "", rows }) {
  // a whole-page screenshot is never lower than the viewport
  const page = await browser.newPage({ viewport: { width, height: 1 } });
  const part = (html) => `<section>${html}</section>`;
  await page.setContent(
    `<style>body{margin:0;background:#111;color:#fff;font:16px sans-serif}section{display:flow-root}section[hidden]{display:none}${css}</style>${[head, ...rows].map(part).join("")}`,
  );
  // WebKit can take the screenshot before it has decoded them, and leaves them blank
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  const [top, ...heights] = await page.$$eval("section", (all) => all.map((one) => one.getBoundingClientRect().height));
  const sheets = [[]];
  let tall = top;
  for (const [i, height] of heights.entries()) {
    if (top + height > SHEET_MAX) throw new Error(`row ${i + 1} of ${file} is too tall for a sheet: ${height} px`);
    if (tall + height > SHEET_MAX) {
      sheets.push([]);
      tall = top;
    }
    sheets.at(-1).push(i + 1);
    tall += height;
  }
  const { dir, name, ext } = path.parse(file);
  const sheetAt = (i) => (i ? path.join(dir, `${name}-${i + 1}${ext}`) : file);
  for (let i = sheets.length; existsSync(sheetAt(i)); i++) rmSync(sheetAt(i));
  for (const [i, shown] of sheets.entries()) {
    await page.$$eval("section", (all, keep) => all.forEach((one, k) => (one.hidden = k > 0 && !keep.includes(k))), shown);
    const sheet = sheetAt(i);
    await page.screenshot({ path: sheet, fullPage: true });
    console.log(JSON.stringify({ sheet }));
  }
  await page.close();
}
