// A local TURN relay for voice and screen-share checks: node tests/e2e/turn.mjs [port]; stops on SIGTERM. Prints the VOICE_DEV_TURN value.
// Uses coturn when it is installed: the node-turn fallback loses every link after about 40 seconds.
import { spawn, spawnSync } from "node:child_process";

const port = Number(process.argv[2] ?? 3478);
const coturn = !spawnSync("turnserver", ["--help"], { stdio: "ignore" }).error;
if (coturn) {
  const relay = spawn(
    "turnserver",
    [
      "-n",
      "--lt-cred-mech",
      "--user=levi:levi",
      "--realm=levi",
      "--listening-ip=127.0.0.1",
      "--relay-ip=127.0.0.1",
      `--listening-port=${port}`,
      "--allow-loopback-peers",
      "--no-cli",
      "--no-tls",
      "--no-dtls",
      "--log-file=stdout",
      "--pidfile=",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  relay.on("exit", (code) => process.exit(code ?? 0));
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => relay.kill(sig));
} else {
  console.error("turn: coturn is not installed (apt-get install coturn): calls will drop after about 40 seconds");
  const { default: Turn } = await import("node-turn");
  new Turn({
    authMech: "long-term",
    credentials: { levi: "levi" },
    listeningPort: port,
    listeningIps: ["127.0.0.1"],
    relayIps: ["127.0.0.1"],
    debugLevel: "ERROR",
  }).start();
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
}
console.log(`turn:127.0.0.1:${port}|levi|levi`);
