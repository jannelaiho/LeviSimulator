/**
 * The airport arrival for players who already have a trip: one big invite on the title screen, and if they say not
 * now, a smaller "Fly in to Kittilä" link beside "Watch the intro" until they have flown in once. Both are remembered
 * on the device, so a second character on the same device is not asked again.
 */
const PLAYED = "levi.airport.played";
const ASKED = "levi.airport.invited";

const read = (k: string): boolean => {
  try {
    return localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
};
const write = (k: string): void => {
  try {
    localStorage.setItem(k, "1");
  } catch {
    // private browsing: the invite may come back next time, which is harmless
  }
};

export const playedArrival = (): boolean => read(PLAYED);
export const markPlayed = (): void => write(PLAYED);
export const invited = (): boolean => read(ASKED);
export const markInvited = (): void => write(ASKED);

/** The big invite: a card over the title screen. Calls `fly` or `later` once, then removes itself. */
export function showInvite(parent: HTMLElement, fly: () => void, later: () => void): () => void {
  const el = document.createElement("div");
  el.className = "air-invite";
  el.style.cssText =
    "position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(4,8,16,.55);backdrop-filter:blur(2px)";
  el.innerHTML = `<div style="max-width:min(440px,88vw);background:#0e1726;color:#eef3fa;border:1px solid #2c3d58;border-radius:14px;padding:22px 24px;font:15px/1.5 system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.5)">
  <div style="font-size:12px;letter-spacing:.12em;color:#ffd23a;margin-bottom:6px">NEW</div>
  <div style="font-size:21px;font-weight:600;margin-bottom:8px">Fly in to Kittilä airport</div>
  <div style="color:#b9c6d8;margin-bottom:18px">Every trip to Levi starts here. Wait at belt 1 for a bag that never comes, file the report, then take the bus to your hotel. A few minutes, once. Your progress stays as it is.</div>
  <div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">
    <button class="btn" data-a="later">Not now</button>
    <button class="btn primary" data-a="fly">Fly in</button>
  </div></div>`;
  let done = false;
  const key = (e: KeyboardEvent) => {
    if (e.code !== "Enter" && e.code !== "Escape") return;
    // the title's own Enter handler stands down while this card is up (profiles' titleUp)
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
    (e.code === "Enter" ? fly : later)();
  };
  const close = () => {
    if (done) return;
    done = true;
    el.remove();
    window.removeEventListener("keydown", key, true);
  };
  window.addEventListener("keydown", key, true);
  el.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
    if (!a) return;
    e.stopPropagation();
    close();
    (a === "fly" ? fly : later)();
  });
  parent.append(el);
  return close;
}
