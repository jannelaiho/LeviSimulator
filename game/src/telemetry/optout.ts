/** Per-device "don't count me" switch for the stats page: open the game once with ?nostats=1 (?nostats=0 undoes it). */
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
    /* no storage: the URL flag then only lasts while it is in the address */
    on = new URLSearchParams(location.search).get("nostats") === "1";
  }
  return (cached = on);
}
