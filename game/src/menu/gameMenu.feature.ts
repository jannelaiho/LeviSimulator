/**
 * The game menu: Esc opens a short list (Resume, Map, Phone, Controls, Settings, Back to the title) when nothing else
 * took the key. main.ts offers Esc to it only after every overlay, wheel, minigame and event handler has passed, so
 * it never competes with them. Each entry presses the key that already does the job; there is no second code path.
 * With the mouse captured, browsers spend the first Esc on releasing the capture and send no key at all, so a release
 * that the game did not ask for opens the menu too. Touch has the round Menu button instead.
 */
import { defineFeature } from "../features/context";

declare module "../features/context" {
  interface Handles {
    gameMenu: { open(): boolean; close(): void; readonly isOpen: boolean };
  }
}

const CSS = `
.gm{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:58;pointer-events:auto;width:min(260px,calc(100vw - 24px));box-sizing:border-box;
  padding:8px;background:var(--plate-solid);color:var(--paper);font:400 15px/1.2 var(--f-body);display:none}
.gm.show{display:block}
.gm h2{margin:4px 8px 8px;font:600 13px/1 var(--f-display);color:var(--muted)}
.gm button{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:40px;padding:0 10px;border:0;background:transparent;
  color:var(--paper);font:inherit;text-align:left;cursor:pointer}
.gm button:hover,.gm button:focus-visible,.gm button.sel{background:var(--sign);color:var(--ink);outline:none}
.gm button kbd{font:inherit;font-size:12px;opacity:.6}
html.touch .gm button kbd{display:none}
.gm button+button{border-top:1px solid var(--rule)}
`;

interface Entry {
  label: string;
  hint: string;
  run: () => void;
}

export default defineFeature("gameMenu", {
  after: ["profiles", "phone"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const press = (code: string): void => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
    };
    const entries: Entry[] = [
      { label: "Resume", hint: "Esc", run: () => {} },
      { label: "Map", hint: "M", run: () => ctx.ui.toggleMap(true) },
      { label: "Phone", hint: "O", run: () => press("KeyO") },
      { label: "Controls", hint: "H", run: () => press("KeyH") },
      { label: "Settings", hint: "", run: () => document.querySelector<HTMLElement>(".snd-btn")?.click() },
      { label: "Back to the title", hint: "", run: () => profiles.onQuit?.() },
    ];

    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const root = document.createElement("div");
    root.className = "gm";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Menu");
    const h = document.createElement("h2");
    h.textContent = "Menu";
    root.append(h);
    const btns = entries.map((e) => {
      const b = document.createElement("button");
      b.type = "button";
      b.append(e.label);
      if (e.hint) {
        const k = document.createElement("kbd");
        k.textContent = e.hint;
        b.append(k);
      }
      b.addEventListener("click", () => {
        close();
        if (e.label === "Resume") ctx.controls.lock();
        e.run();
      });
      root.append(b);
      return b;
    });
    ctx.hud.root.append(root);

    let open = false;
    let sel = 0;
    let wasLocked = false;
    const mark = (): void => btns.forEach((b, i) => b.classList.toggle("sel", i === sel));
    function close(): void {
      if (!open) return;
      open = false;
      root.classList.remove("show");
      ctx.controls.enabled = true;
    }
    function show(): boolean {
      // controls are off while a minigame or cutscene owns the player: leave those alone
      if (open || !ctx.controls.enabled || ctx.ui.overlayOpen()) return false;
      open = true;
      sel = 0;
      mark();
      root.classList.add("show");
      ctx.controls.enabled = false;
      // a menu opened by key can arrive while the mouse is still captured, and clicks would go nowhere
      ctx.controls.unlock();
      return true;
    }

    // while the list is up it owns the keyboard, so nothing behind it moves
    addEventListener(
      "keydown",
      (e) => {
        if (!open) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (e.repeat) return;
        if (e.code === "Escape") close(), ctx.controls.lock();
        else if (e.code === "ArrowDown" || e.code === "KeyS") (sel = (sel + 1) % btns.length), mark();
        else if (e.code === "ArrowUp" || e.code === "KeyW") (sel = (sel + btns.length - 1) % btns.length), mark();
        else if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") btns[sel].click();
      },
      true,
    );
    // a mouse click outside the list dismisses it
    addEventListener(
      "mousedown",
      (e) => {
        if (open && !root.contains(e.target as Node)) close();
      },
      true,
    );

    // the browser drops the mouse capture when the window loses focus too, and that must not open the menu
    let blurAt = -Infinity;
    addEventListener("blur", () => (blurAt = performance.now()));
    // Esc that closes the map, phone or another overlay frees the capture as well: remember it
    let overlayEscAt = -Infinity;
    addEventListener(
      "keydown",
      (e) => {
        if (e.code === "Escape" && ctx.ui.overlayOpen()) overlayEscAt = performance.now();
      },
      true,
    );

    // the mouse capture ended on its own (Esc) while playing with nothing else open: show the menu
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === ctx.renderer.domElement;
      const lost = wasLocked && !locked;
      wasLocked = locked;
      if (!lost) return;
      const lostAt = performance.now();
      // the window's blur can arrive just after the capture is released, so decide a moment later
      setTimeout(() => {
        const leftWindow = document.hidden || !document.hasFocus() || blurAt > lostAt - 1000;
        if (lostAt - ctx.controls.unlockAskedAt > 1000 && lostAt - overlayEscAt > 1500 && !leftWindow && ctx.active() && !ctx.ui.overlayOpen()) show();
      }, 150);
    });
    ctx.debug("gameMenu", { show, close, entries: () => entries.map((e) => e.label) });
    ctx.onDispose(() => (close(), root.remove(), style.remove()));
    return {
      open: show,
      close,
      get isOpen() {
        return open;
      },
    };
  },
});
