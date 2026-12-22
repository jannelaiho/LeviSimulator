export const CARTOON = typeof location !== "undefined" && new URLSearchParams(location.search).get("style") === "cartoon";

export const TOON = {
  leg: 0.62,
  size: 0.91,
  ankle: 0.08,
  neckY: 0.47,
  shoulderY: 0.37,
  shoulderX: 0.225,
  hipX: 0.12,
  poleY: 0.72,
  headTop: 0.74,
  head: 1.2,
};
