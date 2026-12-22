import { readFileSync } from "node:fs";

export function installBeasts({ BEASTS, installBeast }) {
  return Object.fromEntries(
    BEASTS.map((kind) => {
      const file = readFileSync(new URL(`../../src/npc/beast/${kind}.bin`, import.meta.url));
      return [kind, installBeast(kind, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))];
    }),
  );
}
