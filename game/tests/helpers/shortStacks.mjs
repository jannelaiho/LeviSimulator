// Preloaded by unit.mjs. Tests import their bundle as a data: URL, and Node's own report of a crash repeats all of it,
// megabytes long and cut off before the message.
import { inspect } from "node:util";

process.on("uncaughtException", (error) => {
  process.stderr.write(`FAIL crashed: ${inspect(error).replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, "data:<bundle>")}\n`);
  process.exitCode = 1;
  process.exit();
});
