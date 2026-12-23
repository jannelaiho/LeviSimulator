import { readFileSync } from "node:fs";

export function installBody(bundle) {
  const file = readFileSync(new URL("../../src/npc/body/character.bin", import.meta.url));
  bundle.installBody(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
}
