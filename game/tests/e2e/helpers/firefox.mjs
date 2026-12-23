import { spawn } from "node:child_process";

const PRETEND_CALL = {
  "media.navigator.streams.fake": true,
  "media.navigator.permission.disabled": true,
  "media.peerconnection.ice.loopback": true,
};

/** Firefox gets WebGL on a machine without a screen only when a display is there, even headless. */
function pretendDisplay() {
  const server = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1280x800x24", "-nolisten", "tcp"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  process.once("exit", () => server.kill());
  return new Promise((resolve, reject) => {
    server.once("error", (e) => reject(new Error(`Firefox needs Xvfb on a machine without a display: ${e.message}`)));
    server.once("exit", (code) => reject(new Error(`Xvfb ended before it was ready (${code})`)));
    server.stdio[3].once("data", (number) => resolve(`:${String(number).trim()}`));
  });
}

export async function firefoxOptions({ calls = false } = {}) {
  const env = { ...process.env };
  if (process.platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY) env.DISPLAY = await pretendDisplay();
  return { env, firefoxUserPrefs: { "webgl.force-enabled": true, ...(calls ? PRETEND_CALL : {}) } };
}
