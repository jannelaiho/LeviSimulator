// Sculpts the game's animals: node tools/animals/build.mjs [species…], writes game/src/npc/beast/<species>.bin.
// A shape is in <species>.mjs beside this file, the coat colours in game/src/npc/beast/coats.ts.
import fs from "node:fs";
import { packBody } from "../../game/src/npc/bodyPack.ts";
import { clamp } from "../character/sdf.mjs";
import { BONES, meshOf, openness, skin } from "./kit.mjs";

const ALL = fs
  .readdirSync(import.meta.dirname)
  .filter((f) => f.endsWith(".mjs") && f !== "build.mjs" && f !== "kit.mjs")
  .map((f) => f.slice(0, -4));
const VERTEX = 24;
const asked = process.argv.slice(2);

for (const name of asked.length ? asked : ALL) {
  const beast = (await import(`./${name}.mjs`)).default;
  const scale = Math.floor(32000 / beast.reach);
  const chunks = [];
  const levels = beast.levels.map(({ keep, err }, level) => {
    const verts = [],
      index = [];
    for (const p of beast.pieces) {
      if (level ? p.far === false : p.near === false) continue;
      const m = meshOf(p, (p.tris ?? 0) * ((level && p.keep) || keep), (p.err ?? 0.01) * err, beast.preview);
      const first = verts.length;
      for (let i = 0; i < m.pos.length; i += 3) {
        const q = m.pos.slice(i, i + 3),
          n = m.nor.slice(i, i + 3);
        const { bones, bytes } = skin(p.weights(q));
        const [a, b, t] = p.paint(q, n);
        const v = Buffer.alloc(VERTEX);
        q.forEach((c, k) => v.writeInt16LE(Math.round(c * scale), k * 2));
        v.writeUInt8(p.part, 6);
        n.forEach((c, k) => v.writeInt8(Math.round(clamp(c, -1, 1) * 127), 8 + k));
        [a, b, Math.round(clamp(t) * 255), Math.round(openness(beast.pieces, q, n, beast.shade) * 255)].forEach((c, k) => v.writeUInt8(c, 12 + k));
        bones.forEach((c, k) => v.writeUInt8(c, 16 + k));
        bytes.forEach((c, k) => v.writeUInt8(c, 20 + k));
        verts.push(v);
      }
      for (const i of m.idx) index.push(i + first);
    }
    const ib = Buffer.alloc(Math.ceil(index.length / 2) * 4);
    index.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
    chunks.push(...verts, ib);
    console.log(`${name} level ${level}: ${verts.length} vertices, ${index.length / 3} triangles`);
    return { verts: verts.length, index: index.length };
  });
  const head = Buffer.from(JSON.stringify({ scale, bones: BONES.length, joints: beast.joints, levels }));
  const padded = Buffer.alloc(Math.ceil((head.length + 4) / 4) * 4, " ");
  padded.writeUInt32LE(padded.length - 4, 0);
  head.copy(padded, 4);
  fs.writeFileSync(new URL(`../../game/src/npc/beast/${name}.bin`, import.meta.url), packBody(Buffer.concat([padded, ...chunks]), VERTEX));
}
