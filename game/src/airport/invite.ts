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

export function showInvite(parent: HTMLElement, fly: () => void, later: () => void): () => void {
  const el = document.createElement("div");
  el.className = "air-invite";
  el.innerHTML = `<div class="card">
  <h2>Fly in to Kittilä airport</h2>
  <p>Every trip to Levi starts here. Wait at belt 1 for a bag that never comes, file the report, then take the bus to your hotel. A few minutes, once. Your progress stays as it is.</p>
  <div class="row">
    <button class="btn" data-a="later">Not now</button>
    <button class="btn primary" data-a="fly">Fly in</button>
  </div></div>`;
  let done = false;
  const key = (e: KeyboardEvent) => {
    if (e.code !== "Enter" && e.code !== "Escape") return;
    if (e.code === "Enter" && e.target instanceof HTMLButtonElement && el.contains(e.target)) return;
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
