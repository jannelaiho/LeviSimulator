import { anything } from "./featureCtx.mjs";

export const tripGame = (own = {}) => ({
  run: { playing: false, introPlaying: false, hotelStart: false, keepPlace: false },
  late: { here: true, ready: async () => {} },
  ...Object.fromEntries("hud title controls net cover avatar npcs".split(" ").map((k) => [k, anything()])),
  world: { heightAt: () => 0 },
  f: { venues: [] },
  spawn: { x: 0, z: 0 },
  commands: [],
  rig: { snap: () => {} },
  renderer: {},
  gfx: { warm: async () => {} },
  profiles: { ensure: () => true, store: { active: null }, activeSave: () => null, begin: () => {} },
  host: { get: () => anything(), maybe: () => null },
  ...own,
});
