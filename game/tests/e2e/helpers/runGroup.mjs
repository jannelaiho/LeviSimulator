import { spawn } from "node:child_process";

/**
 * Runs a command to its end. When this process exits first, everything the command started ends with it: npx and npm do
 * not pass a signal on to what they run.
 */
export function runGroup(command, args, options = {}) {
  return new Promise((yes, no) => {
    const child = spawn(command, args, { ...options, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const kill = () => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch (e) {
        if (e.code !== "ESRCH") throw e;
      }
    };
    if (child.pid) process.once("exit", kill);
    const out = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"]) child[name].setEncoding("utf8").on("data", (text) => (out[name] += text));
    child.on("error", (e) => no(Object.assign(e, out)));
    child.on("close", (code, signal) => {
      process.off("exit", kill);
      if (code === 0) yes(out);
      else no(Object.assign(new Error(`${[command, ...args].join(" ")} ended with ${signal ?? `exit ${code}`}`), out));
    });
  });
}
