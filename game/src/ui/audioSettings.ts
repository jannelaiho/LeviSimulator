import { audio, type AudioSettings } from "../audio";
import { TOUCH } from "./device";
import { keyText } from "./keyLayout";
import { usingKeys } from "./panelKeys";
import { addSettingToggle, SETTING_GROUPS, type SettingGroup, settingGroup } from "./settingToggle";
import { setShown } from "./shown";
export { addSettingToggle };

const GEAR_BOTTOM = 164;
const GEAR_SIZE = 34;
/** how far the gear's upper edge is from the bottom of the window */
export const GEAR_TOP = GEAR_BOTTOM + GEAR_SIZE;

const CSS = `
@media (max-height:639px){html:has(.ev-panel.show:not(.ev-mirror)) .snd-btn{visibility:hidden}}
.snd-btn{position:fixed;left:16px;bottom:${GEAR_BOTTOM}px;z-index:60;width:${GEAR_SIZE}px;height:${GEAR_SIZE}px;border-radius:var(--r);border:0;
  background:var(--plate);color:var(--paper);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.snd-btn{opacity:.65;transition:opacity .2s}
/* the title keeps its gear; over the map or the controls card it sat on top of the overlay */
html:has(.overlay.show:not(.title):not(.loading)) .snd-btn{display:none}
.snd-btn:hover,.snd-btn:focus-visible{background:var(--sign);color:var(--ink);opacity:1}
.snd-btn svg{width:20px;height:20px}
.snd-panel{position:fixed;left:16px;top:max(16px,calc(100vh - 646px));z-index:60;box-sizing:border-box;width:340px;max-height:min(440px,calc(100vh - 222px));padding:12px 14px 4px;border-radius:var(--r);background:var(--plate-solid);box-shadow:var(--mis);
  color:var(--paper);font:400 var(--t-body)/1.3 var(--f-body);display:none;flex-direction:column}
.snd-panel.show{display:flex}
.snd-panel header{display:flex;align-items:baseline;gap:10px}
.snd-panel h4{margin:0;font:600 var(--t-title)/1 var(--f-display)}
html:not(.touch):has(.snd-panel.show) .hud-tl{visibility:hidden}
html.touch .snd-x kbd{display:none}
.snd-panel .snd-x{align-self:center;display:flex;align-items:center;justify-content:center;gap:6px;min-width:32px;height:32px;margin:-6px -8px -4px auto;padding:0 8px;border:0;background:transparent;color:var(--paper);font:400 22px/1 var(--f-body);cursor:pointer}
.snd-panel .snd-x:hover{color:var(--sign)}
.snd-tabs{display:flex;flex:none;margin:8px 0 6px;border-bottom:1px solid var(--rule)}
.snd-panel .snd-tabs button{flex:1;min-height:32px;margin-bottom:-1px;padding:0 4px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted);font:600 var(--t-body)/1 var(--f-display);cursor:pointer}
.snd-panel .snd-tabs button:hover{color:var(--paper)}
.snd-panel .snd-tabs button[aria-selected=true]{border-bottom-color:var(--sign);color:var(--paper)}
.snd-panel :is(.snd-tabs button,.snd-x):focus-visible{outline:2px solid var(--sign);outline-offset:-2px}
.snd-body{flex:0 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding-bottom:8px}
.snd-body>[hidden]{display:none}
.snd-panel label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.snd-panel input[type=range]{width:120px;accent-color:var(--sign)}
.snd-panel input[type=range],.snd-panel input[type=checkbox]{margin:0}
.snd-panel input[type=checkbox]{accent-color:var(--sign)}
/* without a colour the browser's black select text sits on the ink background; color-scheme darkens the native list too */
.snd-panel select{box-sizing:border-box;width:160px;padding:2px 4px;font:inherit;background:var(--ink)!important;color:var(--paper);color-scheme:dark;border-radius:var(--r-sm)!important;border:1px solid var(--rule)!important}
.snd-panel option{background:var(--ink);color:var(--paper)}
.snd-body .hint{margin-top:12px;color:var(--muted);font-size:var(--t-small)}
.snd-version{color:var(--muted);font-size:var(--t-note)}
.snd-flash{position:fixed;left:58px;bottom:168px;z-index:60;color:var(--paper);font:600 var(--t-body)/1 var(--f-display);background:var(--plate);border-radius:var(--r-sm);
  padding:6px 9px;opacity:0;transition:opacity .25s;pointer-events:none}
.snd-flash.show{opacity:1}
`;

const SETTINGS_ICON = `<svg data-icon="settings" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.7 3.3 9 5a7.8 7.8 0 0 0-1.5.9l-1.8-.2-1.9 3.2 1.1 1.4a8.3 8.3 0 0 0 0 1.7l-1.1 1.4 1.9 3.2 1.8-.2A7.8 7.8 0 0 0 9 17.3l.7 1.7h3.7l.7-1.7a7.8 7.8 0 0 0 1.5-.9l1.8.2 1.9-3.2-1.1-1.4a8.3 8.3 0 0 0 0-1.7l1.1-1.4-1.9-3.2-1.8.2a7.8 7.8 0 0 0-1.5-.9l-.7-1.7H9.7Z" transform="translate(.5 1)"/><circle cx="12" cy="12" r="3"/></svg>`;

export function closeAudioSettings(): boolean {
  const panel = document.querySelector<HTMLElement>(".snd-panel");
  if (!panel?.classList.contains("show")) return false;
  setShown(panel, false);
  panel.dispatchEvent(new Event("close"));
  const btn = document.querySelector<HTMLButtonElement>(".snd-btn");
  btn?.setAttribute("aria-expanded", "false");
  const active = document.activeElement;
  if (active instanceof HTMLElement && panel.contains(active)) {
    active.blur();
    // not in play, where Enter and Space are the chat's and a jump's
    if (usingKeys() && document.querySelector(".title.show")) btn?.focus();
  }
  return true;
}

export function addSettingSelect(
  group: SettingGroup,
  label: string,
  opts: [string, string][],
  get: () => string,
  set: (v: string) => void,
): HTMLSelectElement | null {
  const box = settingGroup(group);
  if (!box) return null;
  const l = document.createElement("label");
  l.textContent = label;
  const sel = document.createElement("select");
  for (const [v, t] of opts) sel.append(new Option(t, v));
  sel.value = get();
  sel.addEventListener("change", () => set(sel.value));
  sel.addEventListener("keydown", (e) => e.stopPropagation()); // arrow keys pick, they don't walk
  l.append(sel);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => (sel.value = get()));
  return sel;
}

export function addSettingSlider(
  group: SettingGroup,
  label: string,
  min: number,
  max: number,
  step: number,
  get: () => number,
  set: (v: number) => void,
  fmt: (v: number) => string = String,
): void {
  const box = settingGroup(group);
  if (!box) return;
  const l = document.createElement("label");
  const name = document.createElement("span");
  const r = document.createElement("input");
  r.type = "range";
  r.min = String(min);
  r.max = String(max);
  r.step = String(step);
  const show = () => (name.textContent = `${label} ${fmt(Number(r.value))}`);
  r.value = String(get());
  show();
  r.addEventListener("input", () => (set(Number(r.value)), show()));
  l.append(name, r);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => ((r.value = String(get())), show()));
}

export function mountAudioSettings(parent: HTMLElement = document.body): void {
  if (document.querySelector(".snd-btn")) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const btn = document.createElement("button");
  btn.className = "snd-btn";
  btn.type = "button";
  btn.title = "Settings";
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = SETTINGS_ICON;
  // The touch controls send made-up key events, which do not count as a keyboard.
  let byPointer = TOUCH;
  addEventListener("pointerdown", () => (byPointer = true), true);
  addEventListener("keydown", (e) => (e.isTrusted || !TOUCH) && !e.repeat && (byPointer = false), true);
  const panel = document.createElement("div");
  panel.className = "snd-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Settings");
  const flash = document.createElement("div");
  flash.className = "snd-flash";
  parent.append(btn, panel, flash);

  const rows: [keyof AudioSettings, string][] = [
    ["master", "Master"],
    ["music", "Music"],
    ["sfx", "Effects"],
    ["ambience", "Ambience"],
  ];
  panel.innerHTML =
    `<header><h4>Settings</h4><button type="button" class="snd-x" aria-label="Close settings"><kbd>Esc</kbd>×</button></header>` +
    `<div class="snd-tabs" role="tablist" aria-label="Settings groups">${SETTING_GROUPS.map(([id, name]) => `<button type="button" role="tab" id="snd-tab-${id}" aria-controls="snd-${id}" data-tab="${id}">${name}</button>`).join("")}</div>` +
    `<div class="snd-body">${SETTING_GROUPS.map(([id]) => `<div role="tabpanel" id="snd-${id}" aria-labelledby="snd-tab-${id}" data-group="${id}"></div>`).join("")}</div>`;
  settingGroup("sound")!.innerHTML =
    rows.map(([k, l]) => `<label>${l}<input type="range" min="0" max="100" step="1" data-k="${k}"></label>`).join("") +
    `<label>Mute<input type="checkbox" data-k="muted"></label>`;
  const releaseVersion = import.meta.env.VITE_RELEASE_VERSION?.trim();
  const version = document.createElement("div");
  version.className = "snd-version";
  version.textContent = releaseVersion ? `Version ${releaseVersion}` : "Unreleased build";
  panel.querySelector("h4")?.after(version);

  const tabs = [...panel.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  const body = panel.querySelector<HTMLElement>(".snd-body")!;
  const pick = (tab: HTMLButtonElement): void => {
    for (const t of tabs) {
      t.setAttribute("aria-selected", String(t === tab));
      t.tabIndex = t === tab ? 0 : -1;
      settingGroup(t.dataset.tab as SettingGroup)!.hidden = t !== tab;
    }
    body.scrollTop = 0;
  };
  pick(tabs[0]);
  for (const [i, tab] of tabs.entries()) {
    tab.addEventListener("click", () => {
      pick(tab);
      if (byPointer) tab.blur();
    });
    tab.addEventListener("keydown", (e) => {
      const step = e.code === "ArrowRight" ? 1 : e.code === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const to = tabs[(i + step + tabs.length) % tabs.length];
      pick(to);
      to.focus();
    });
  }
  panel.querySelector(".snd-x")!.addEventListener("click", () => closeAudioSettings());

  const sync = (s: AudioSettings) => {
    for (const [k] of rows) (panel.querySelector(`[data-k=${k}]`) as HTMLInputElement).value = String(Math.round((s[k] as number) * 100));
    (panel.querySelector("[data-k=muted]") as HTMLInputElement).checked = s.muted;
  };
  sync(audio.getSettings());
  audio.onSettings(sync);

  panel.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.k as keyof AudioSettings | undefined;
    if (!k) return;
    if (k === "muted") audio.setSettings({ muted: el.checked });
    else audio.setSettings({ [k]: Number(el.value) / 100 } as Partial<AudioSettings>);
  });
  for (const el of [btn, panel]) {
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => e.stopPropagation());
  }
  panel.addEventListener("change", (e) => {
    if (byPointer && e.target instanceof HTMLElement) e.target.blur();
  });
  btn.addEventListener("click", () => {
    audio.start();
    const opening = !panel.classList.contains("show");
    if (opening) setShown(panel, true);
    else closeAudioSettings();
    btn.setAttribute("aria-expanded", String(opening));
    audio.play("click", null, { bus: "ui" });
    btn.blur();
    if (opening && !byPointer) tabs.find((t) => t.tabIndex === 0)?.focus();
  });
  const shown = () => panel.classList.contains("show") && panel.style.visibility !== "hidden";
  addEventListener(
    "keydown",
    (e) => {
      if (e.code !== "Escape" || !shown()) return;
      e.stopImmediatePropagation();
      closeAudioSettings();
    },
    true,
  );
  if (!TOUCH)
    addEventListener(
      "mousedown",
      (e) => {
        const t = e.target as Node;
        const own = t instanceof Element && !!t.closest(".snd-btn, .vc-chip");
        if (shown() && !panel.contains(t) && !own) closeAudioSettings();
      },
      true,
    );

  let flashT = 0;
  addEventListener("keydown", (e) => {
    if (e.code !== "KeyN" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    const muted = audio.toggleMute();
    flash.textContent = keyText(muted ? "Sound off (N)" : "Sound on (N)");
    flash.classList.add("show");
    clearTimeout(flashT);
    flashT = window.setTimeout(() => flash.classList.remove("show"), 1200);
  });
}
