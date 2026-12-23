import { sceneTaken } from "../cutscene/holdSkip";
import { keyText, withKeyLayout } from "../ui/keyLayout";
import { defineFeature } from "../features/context";
import { MENU } from "./names";

declare module "../features/context" {
  interface Handles {
    gameMenu: { open(): boolean; close(): void; readonly isOpen: boolean };
  }
}

const CSS = `
.gm{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:58;pointer-events:auto;width:min(260px,calc(100vw - 24px));box-sizing:border-box;
  padding:8px;border-radius:var(--r);background:var(--plate-solid);color:var(--paper);font:400 var(--t-item)/1.2 var(--f-body);display:none}
.gm.show{display:block}
.gm h2{margin:4px 8px 8px;font:600 var(--t-body)/1 var(--f-display);color:var(--muted)}
.gm button{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:40px;padding:0 10px;border:0;border-radius:var(--r-sm);background:transparent;
  color:var(--paper);font:inherit;text-align:left;cursor:pointer}
.gm button:hover,.gm button:focus-visible,.gm button.sel{background:var(--sign);color:var(--ink);outline:none}
.gm button kbd{font:inherit;font-size:var(--t-small);opacity:.6}
html.touch .gm button kbd{display:none}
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
      // on the body, like a real key: an event sent to the window itself skips the capture order the menus rely on
      for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
    };
    const entries: Entry[] = [
      { label: "Resume", hint: "Esc", run: () => {} },
      { label: MENU.map, hint: "M", run: () => ctx.ui.toggleMap(true) },
      { label: MENU.phone, hint: "P", run: () => press("KeyO") },
      { label: MENU.today, hint: "", run: () => ctx.maybe("today")?.show(false) },
      { label: MENU.dayRecap, hint: "", run: () => ctx.maybe("recap")?.soFar() },
      { label: MENU.controls, hint: "H", run: () => press("KeyH") },
      { label: MENU.settings, hint: "", run: () => document.querySelector<HTMLElement>(".snd-btn")?.click() },
      { label: MENU.title, hint: "", run: () => profiles.onQuit?.() },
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
        ctx.onDispose(withKeyLayout(() => (k.textContent = keyText(e.hint))));
        b.append(k);
      }
      b.addEventListener("click", () => {
        close();
        if (e.label === "Resume") resume();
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
    function resume(): void {
      // a photo still waiting to be posted needs the mouse
      if (!ctx.get("phone").feed.sheetOpen || sceneTaken()) ctx.controls.lock();
    }
    function show(): boolean {
      if (open || !ctx.controls.enabled || ctx.ui.overlayOpen()) return false;
      open = true;
      sel = 0;
      mark();
      root.classList.add("show");
      ctx.controls.enabled = false;
      // the mouse can still be captured when a menu opens by key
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
        if (e.code === "Escape") close(), resume();
        else if (e.code === "ArrowDown" || e.code === "KeyS" || (e.code === "Tab" && !e.shiftKey)) (sel = (sel + 1) % btns.length), mark();
        else if (e.code === "ArrowUp" || e.code === "KeyW" || e.code === "Tab") (sel = (sel + btns.length - 1) % btns.length), mark();
        else if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") btns[sel].click();
        else btns[entries.findIndex((q) => e.code === `Key${q.hint}`)]?.click();
      },
      true,
    );
    addEventListener(
      "mousedown",
      (e) => {
        if (open && !root.contains(e.target as Node)) close();
      },
      true,
    );

    // the browser drops the mouse capture when the window loses focus too, and that must not open the menu
    let blurAt = -Infinity;
    addEventListener("blur", () => {
      if (!ctx.controls.lettingGo) blurAt = performance.now();
    });

    // Chrome spends the first Esc on freeing the mouse and never sends the key, so the game plays it back
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === ctx.renderer.domElement;
      const lost = wasLocked && !locked;
      wasLocked = locked;
      if (!lost) return;
      const lostAt = performance.now();
      // the window's blur can arrive just after the capture is released, so decide a moment later
      setTimeout(() => {
        const leftWindow = document.hidden || !document.hasFocus() || blurAt > lostAt - 1000;
        const asked = lostAt - ctx.controls.unlockAskedAt <= 1000;
        const escArrived = lostAt - ctx.controls.escAt <= 1500;
        if (!leftWindow && !asked && !escArrived && ctx.active()) press("Escape");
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
