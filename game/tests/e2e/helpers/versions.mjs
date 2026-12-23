// Players on different builds of the game against one server: tools/run-e2e.sh --versions (docs/agent-testing-run.md).
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream";

const HERE = "here";
const TYPES = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webmanifest": "application/json",
};

/** The build file for a request path, or null when this build does not have it. */
export function buildFile(dist, pathname) {
  let file;
  try {
    file = path.join(dist, pathname === "/" ? "index.html" : decodeURIComponent(pathname));
  } catch {
    return null;
  }
  if (!file.startsWith(dist + path.sep)) return null;
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** Which state of the checkout at `dir` a build made now takes: its commit and the files that differ from it. */
export function checkoutState(dir) {
  const read = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trimEnd();
  const changed = read("status", "--porcelain", "--untracked-files=all");
  return `${read("rev-parse", "--short=8", "HEAD")}${changed ? ` with uncommitted changes:\n${changed}` : ", nothing uncommitted"}`;
}

function commitOf(version) {
  const ref = version === "main" ? "origin/main" : version;
  try {
    if (version === "main") execFileSync("sh", [path.join(git("rev-parse", "--show-toplevel"), "tools/sync-main.sh")], { stdio: "ignore" });
    return git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  } catch {
    try {
      git("fetch", "--quiet", "--no-tags", "origin", `refs/tags/${version}:refs/tags/${version}`);
      return git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
    } catch {
      throw new Error(`--versions: no release, branch or commit named "${version}"`);
    }
  }
}

/** The game folder of a version, built. A commit is built once in its own worktree; `here` is this checkout, built on every run. */
function gameOf(version, here) {
  const vite = (cwd) => execFileSync("npm", ["run", "build"], { cwd, stdio: ["ignore", "ignore", "inherit"] });
  if (version === HERE) {
    console.log(`versions: building ${HERE} from ${checkoutState(here)}`);
    vite(here);
    return here;
  }
  const commit = commitOf(version);
  const tree = path.join(realpathSync(tmpdir()), "levi-versions", commit);
  const game = path.join(tree, "game");
  const built = path.join(game, "dist", ".built");
  console.log(`versions: ${version} is ${commit.slice(0, 8)} in ${tree}`);
  if (!existsSync(game)) {
    mkdirSync(path.dirname(tree), { recursive: true });
    git("worktree", "prune");
    git("worktree", "add", "--detach", tree, commit);
  }
  const lock = (dir) => readFileSync(path.join(dir, "package-lock.json"), "utf8");
  if (lock(game) !== lock(here)) console.log(`versions: ${version} was made with other packages, but is built with the ones installed here`);
  if (existsSync(built)) return game;
  if (!existsSync(path.join(game, "node_modules"))) symlinkSync(realpathSync(path.join(here, "node_modules")), path.join(game, "node_modules"));
  console.log(`versions: building ${version}`);
  vite(game);
  writeFileSync(built, "");
  return game;
}

export function openVersions({ names, here, base, data, log, turn }) {
  const games = new Map();
  for (const name of new Set(names)) games.set(name, gameOf(name, here));
  const unknown = (version) => new Error(`no build named "${version}" in this run: name it in --versions or --server`);
  const { hostname: host, port } = new URL(base);
  const output = openSync(log, "a");
  let worker = null;
  const alive = () => worker && worker.exitCode === null && worker.signalCode === null;
  const kill = () => {
    if (alive()) process.kill(-worker.pid, "SIGTERM");
  };
  const healthy = () =>
    fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) }).then(
      (r) => r.ok,
      () => false,
    );
  const settle = async (want, seconds) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
      if ((await healthy()) === want) return true;
      if (want && !alive()) return false;
    }
    return false;
  };

  /** Stops the server and starts the one of `version` on the same stored data. */
  const server = async (version) => {
    const files = games.get(version);
    if (!files) throw unknown(version);
    if (alive()) {
      const ended = new Promise((done) => worker.once("exit", done));
      kill();
      await ended;
    }
    if (!(await settle(false, 20))) throw new Error(`another server still answers on ${base}`);
    const args = ["wrangler", "dev", "--port", port, "--ip", host, "--persist-to", data, "--var", "FEED_DEBUG:1"];
    if (process.env.E2E_REAL_HOLD === "1") args.push("--var", "REAL_RESUME_HOLD:1");
    if (turn) args.push("--var", `VOICE_DEV_TURN:${turn}`);
    worker = spawn("npx", args, { cwd: files, detached: true, stdio: ["ignore", output, output] });
    if (!(await settle(true, 60))) throw new Error(`the server of ${version} did not start, see ${log}`);
    return version;
  };

  /**
   * Gives the page an address of its own that serves the build in `page.version`; the server stays shared.
   * Chromium refuses the local WebSocket to a page filled through Playwright's route(), so this is a small proxy.
   */
  const front = async (page, version) => {
    let current;
    Object.defineProperty(page, "version", {
      get: () => current,
      set: (next) => {
        if (!games.has(next)) throw unknown(next);
        current = next;
      },
    });
    page.version = version;
    page.missing = [];
    const web = http.createServer((q, r) => {
      const { pathname } = new URL(q.url, base);
      if (pathname.startsWith("/api/")) {
        const up = http.request({ host, port, path: q.url, method: q.method, headers: q.headers }, (from) => {
          r.writeHead(from.statusCode, from.headers);
          pipeline(from, r, () => {}); // ends the answer too when the server is stopped half-way through it
        });
        up.on("error", () => (r.headersSent ? r.destroy() : r.writeHead(502).end()));
        q.pipe(up);
        return;
      }
      const file = buildFile(path.join(games.get(current), "dist"), pathname);
      if (!file) {
        page.missing.push(pathname);
        r.writeHead(404, { "cache-control": "no-store" }).end();
        return;
      }
      r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      createReadStream(file).pipe(r);
    });
    web.on("upgrade", (q, socket, head) => {
      const up = net.connect(Number(port), host, () => {
        const headers = [];
        for (let i = 0; i < q.rawHeaders.length; i += 2) headers.push(`${q.rawHeaders[i]}: ${q.rawHeaders[i + 1]}\r\n`);
        up.write(`${q.method} ${q.url} HTTP/1.1\r\n${headers.join("")}\r\n`);
        up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      const end = () => {
        up.destroy();
        socket.destroy();
      };
      for (const side of [up, socket]) side.on("error", end).on("close", end);
    });
    await new Promise((ready) => web.listen(0, "127.0.0.1", ready));
    web.unref();
    const own = `http://127.0.0.1:${web.address().port}`;
    const goto = page.goto.bind(page);
    page.goto = (url, options) => goto(url.replace(base, own), options);
    return page;
  };

  return { server, front, kill };
}
