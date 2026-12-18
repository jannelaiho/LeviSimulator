// A local TURN relay for voice and screen-share checks: node tests/e2e/turn.mjs [port]; stops on SIGTERM. Prints the VOICE_DEV_TURN value.
import Turn from "node-turn";

const port = Number(process.argv[2] ?? 3478);
const server = new Turn({
  authMech: "long-term",
  credentials: { levi: "levi" },
  listeningPort: port,
  listeningIps: ["127.0.0.1"],
  relayIps: ["127.0.0.1"],
  debugLevel: "ERROR",
});
server.start();
console.log(`turn:127.0.0.1:${port}|levi|levi`);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
