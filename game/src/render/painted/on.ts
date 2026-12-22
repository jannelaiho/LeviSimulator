export const PAINTED = typeof location !== "undefined" && new URLSearchParams(location.search).get("art") === "painted";
