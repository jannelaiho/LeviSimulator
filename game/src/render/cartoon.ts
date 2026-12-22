export const CARTOON = typeof location !== "undefined" && new URLSearchParams(location.search).get("style") === "cartoon";

export const TOON = {
  leg: 0.52,
  size: 1.06,
  ankle: 0.08,
  neckY: 0.5,
  shoulderY: 0.47,
  shoulderX: 0.4,
  hipX: 0.115,
  poleY: 0.72,
  headTop: 0.36,
  windX: 0.8,
  windZ: 0.6,
};
