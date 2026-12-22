export const MANGA = typeof location !== "undefined" && new URLSearchParams(location.search).get("style") === "manga";

export const BODY = {
  leg: 0.56,
  size: 0.97,
  ankle: 0.08,
  neckY: 0.44,
  shoulderY: 0.36,
  shoulderX: 0.235,
  hipX: 0.125,
  poleY: 0.72,
  headTop: 0.6,
  head: 1,
};

/** Set by the sky each frame: the hour picks which coloured paper stock the page is printed on. */
export const PAGE = { hour: 12 };
