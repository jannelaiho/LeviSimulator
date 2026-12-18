import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  return buildWorld(M).world;
};

const j = (v) => JSON.stringify(v, (k, x) => (typeof x === "number" ? Math.round(x * 1e4) / 1e4 : x));

export default (M, seed, THREE, world) => {
  const log = [];
  if (M.buildPlaces) {
    const p = M.buildPlaces(world);
    log.push(j({ santa: p.santa, sculptures: p.sculptures }));
  }
  if (M.reservedSpots) {
    const sq = world.stats?.square ?? [0, 0];
    const dx = (seed - 1) * 3;
    const w = { f: world.features, q: world, heightAt: (x, z) => world.heightAt(x, z), square: [sq[0] + dx, sq[1] - dx] };
    log.push(j(M.reservedSpots(w)));
  }
  return log;
};
