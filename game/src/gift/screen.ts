/**
 * The gift prompt: a card over the game with big CLAIM and then EQUIP buttons, shown when a character the gift was
 * made for starts playing (src/gift/gift.ts giftEligible). Plain DOM, removed when done; Esc or LATER closes it.
 */
export interface GiftScreen {
  claim(): void;
  equip(): void;
}

/** the game's input, so the card can take the mouse and keys while it is open */
export interface GiftControls {
  enabled: boolean;
  unlock(): void;
}

export function showGiftScreen(host: HTMLElement, o: GiftScreen, controls?: GiftControls): void {
  document.querySelector(".gift-screen")?.remove();
  const root = document.createElement("div");
  root.className = "gift-screen";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "A gift for you");
  root.innerHTML = `<div class="gift-card"><div class="gift-flames" aria-hidden="true">🔥🔥🔥</div><h2>A gift for you</h2><p class="gift-body">Founding Tester fire gear: beanie, overalls and skis, and a title over your name.</p><div class="gift-row"><button class="gift-main" data-act="claim">CLAIM</button></div></div>`;
  host.appendChild(root);
  // the Play click locks the pointer just after this card opens: give the mouse back, and keep the game still
  const free = () => {
    if (controls) controls.enabled = false;
    if (document.pointerLockElement) controls?.unlock();
  };
  free();
  document.addEventListener("pointerlockchange", free);
  const close = () => {
    removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerlockchange", free);
    if (controls) controls.enabled = true;
    root.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    close();
  };
  addEventListener("keydown", onKey, true);
  const row = root.querySelector<HTMLElement>(".gift-row")!;
  const body = root.querySelector<HTMLElement>(".gift-body")!;
  const btn = row.querySelector<HTMLButtonElement>("[data-act=claim]")!;
  btn.focus();
  btn.onclick = () => {
    o.claim();
    body.textContent = "Claimed! Put it on now?";
    row.innerHTML = `<button class="gift-main" data-act="equip">EQUIP</button><button class="gift-later" data-act="later">LATER</button>`;
    const eq = row.querySelector<HTMLButtonElement>("[data-act=equip]")!;
    eq.focus();
    eq.onclick = () => {
      o.equip();
      close();
    };
    row.querySelector<HTMLButtonElement>("[data-act=later]")!.onclick = close;
  };
}
