const KEY = "levisim.nostats";

let cached: boolean | null = null;

export function statsOptOut(): boolean {
  if (cached !== null) return cached;
  let on = false;
  try {
    const q = new URLSearchParams(location.search).get("nostats");
    if (q === "1") localStorage.setItem(KEY, "1");
    else if (q === "0") localStorage.removeItem(KEY);
    on = localStorage.getItem(KEY) === "1";
  } catch {
    on = new URLSearchParams(location.search).get("nostats") === "1";
  }
  return (cached = on);
}
