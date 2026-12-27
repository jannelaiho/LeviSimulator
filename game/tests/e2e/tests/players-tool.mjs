// e2e: players-tool low
// covers: game/tests/e2e/helpers/players.mjs
// covers: game/tests/e2e/helpers/helperWatch.mjs
// covers: game/tests/e2e/helpers/playerLooks.mjs
// covers: game/tests/e2e/helpers/runGroup.mjs
// covers: game/tests/e2e/helpers/stepResult.mjs
// covers: game/tests/e2e/helpers/firefox.mjs
// covers: game/tests/e2e/helpers/liveGuard.mjs
// covers: tools/run-e2e.sh
// The players tool (tools/run-e2e.sh --players) starts one player, runs a step and is stopped during another: no listed test ever starts it.
// It starts helpers/players.mjs itself, so the --players branch of the shell script is not exercised.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { check, exception, finish, SLOW, untilNode } from "../lib.mjs";

const e2e = path.resolve(import.meta.dirname, "..");
const dir = mkdtempSync(path.join(tmpdir(), "levi-players-"));
const read = (name) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), "utf8") : "");
const tool = spawn(process.execPath, ["--import", "./preload.mjs", "helpers/players.mjs"], {
  cwd: e2e,
  env: { ...process.env, E2E_STEPS: dir, E2E_PLAYERS: "1", E2E_PHONE: "", E2E_AS: "", E2E_QUERY: "", E2E_VERSIONS: "", E2E_ENGINE: "" },
  stdio: ["ignore", "inherit", "inherit"],
});
const ended = new Promise((res) => tool.on("exit", res));
try {
  const online = await untilNode(() => /online|ended/.test(read("ready.out")), 90000 * SLOW);
  if (check(!!online && read("ready.out").startsWith("1 online"), `one player came online: ${read("ready.out").trim() || "nothing yet"}`)) {
    writeFileSync(path.join(dir, "step.mjs"), "export default async ({ A }) => A.evaluate(() => window.__levi.state.player.mode);\n");
    await untilNode(() => read("step.out"), 30000 * SLOW);
    check(read("step.out").trim() === '"walk"', `the step ran: ${read("step.out").trim() || "no result"}`);
    const endless =
      'import { writeFileSync } from "node:fs";\nexport default () => new Promise(() => writeFileSync(new URL("started", import.meta.url), ""));\n';
    writeFileSync(path.join(dir, "endless.mjs"), endless);
    check(await untilNode(() => existsSync(path.join(dir, "started")), 30000 * SLOW), "a step that never ends has started");
  }
  writeFileSync(path.join(dir, "stop"), "");
  const code = await Promise.race([ended, new Promise((res) => setTimeout(res, 30000 * SLOW, "still running"))]);
  check(code === 0, `the tool ended by itself: ${code}`);
  if (online) check(read("endless.out").includes("CUT OFF"), `the stop cut the endless step off: ${read("endless.out").trim() || "no result"}`);
} catch (e) {
  await exception(e);
} finally {
  tool.kill();
  rmSync(dir, { recursive: true, force: true });
}
await finish();
