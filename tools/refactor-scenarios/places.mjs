import { bundleWorld, buildWorld } from "../../game/tests/helpers/world.mjs";

export const setup = async () => {
  const M = await bundleWorld();
  return buildWorld(M).world;
};

const fx = (k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v);

export default (M, seed, THREE, world) => {
  const p = M.buildPlaces(world);
  const { barWalk, ...rest } = p;
  const log = [JSON.stringify(rest, fx), JSON.stringify(barWalk, fx)];
  return log;
};
