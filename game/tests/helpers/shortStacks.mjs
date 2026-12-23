// Preloaded by unit.mjs, and imported by build.mjs for a test that is run by itself. Tests import their bundle as a data: URL, and an error's stack repeats all of it on every line,
// megabytes long: Node's own report of a crash is cut off before the message, and a logged one before the lines after it.
import { inspect } from "node:util";

export const short = (text) => text.replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g, "data:<bundle>");

for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write;
  stream.write = (chunk, ...rest) => write.call(stream, typeof chunk === "string" ? short(chunk) : chunk, ...rest);
}

process.on("uncaughtException", (error) => {
  process.stderr.write(`FAIL crashed: ${inspect(error)}\n`);
  process.exitCode = 1;
  process.exit();
});
