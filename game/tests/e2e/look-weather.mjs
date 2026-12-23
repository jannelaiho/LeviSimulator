/** Moments of the game's own weather schedule (`weatherAt` in src/render/weather.ts), and the snow and cloud it has then. */
export const WEATHER = {
  clear: { at: 1766401350000, snow: 0, cloud: 0 },
  overcast: { at: 1766769450000, snow: 0, cloud: 0.48 },
  lightsnow: { at: 1766529300000, snow: 0.24, cloud: 0.66 },
  snow: { at: 1766411490000, snow: 0.54, cloud: 0.89 },
  heavysnow: { at: 1766404590000, snow: 0.88, cloud: 0.97 },
  storm: { at: 1766404590000, snow: 1, cloud: 1, blizzard: true },
  // the whiteout errand's weather (src/whiteout), which the schedule never reaches
  whiteout: { at: 1766404590000, snow: 1, cloud: 1, windX: 9, windZ: 5, forced: true },
};
