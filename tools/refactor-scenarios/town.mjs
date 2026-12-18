import { readFileSync } from "node:fs";
import { bundleWorld, WORLD_DIR } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  const meta = JSON.parse(readFileSync(`${WORLD_DIR}meta.json`, "utf8"));
  const f = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
  const hb = readFileSync(WORLD_DIR + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  return { M, meta, f, hf };
};

const hashNums = (a) => {
  let h = 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    h = (Math.imul(h, 31) + Math.round(a[i] * 1e4)) | 0;
    s += a[i];
  }
  return `${a.length},${h},${s.toFixed(3)}`;
};

export default (Mod, _seed, THREE, { M, meta, f, hf }) => {
  const q = new M.WorldQueries(f, meta.size / 2);
  q.groundAt = (x, z) => hf.heightAt(x, z);
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = () => {};
  const town = new Mod.Town(hf, f, q, glow, lights, {});
  console.info = info;
  // town.ts does not export it; append `export { deferredMeshes } from "./mesh";` to both versions to compare geometry
  Mod.deferredMeshes?.buildAll();
  const log = [];
  let i = 0;
  town.group.traverse((o) => {
    if (!o.geometry) return;
    const g = o.geometry;
    const parts = Object.keys(g.attributes)
      .sort()
      .map((k) => `${k}:${hashNums(g.attributes[k].array)}`);
    log.push(`mesh,${i++},${o.name},${g.index ? hashNums(g.index.array) : 0},${parts.join(";")},${o.count ?? 0}`);
    if (o.isInstancedMesh) log.push(`inst,${i},${hashNums(o.instanceMatrix.array.subarray(0, o.count * 16))}`);
  });
  log.push(`doors,${town.doors.length},${hashNums(town.doors.flatMap((d) => [d.x, d.z, d.y, d.nx, d.nz]))}`);
  log.push(`fronts,${town.venueFronts.length},${hashNums(town.venueFronts.flatMap((d) => [d.edge, d.doorS, d.base, d.top]))}`);
  log.push(`chimneys,${hashNums(town.chimneys)}`);
  log.push(`eaves,${hashNums(town.eaves.flat())}`);
  log.push(`windows,${town.windows.size},${hashNums([...town.windows.values()].flat())}`);
  log.push(`roofInfo,${town.roofInfo.size}`);
  log.push(`lights,${lights.length},${hashNums(lights.flatMap((l) => [l.x ?? 0, l.z ?? 0, l.y ?? 0]))}`);
  log.push(`glow,${hashNums(Array.from(glow.data ?? glow.arr ?? []))}`);
  return log;
};
