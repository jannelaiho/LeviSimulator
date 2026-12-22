export const PRINT = typeof location !== "undefined" && new URLSearchParams(location.search).get("style") === "print";
