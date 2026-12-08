/**
 * Settings: a small speaker button (bottom-left, above the speed panel) with volume sliders + mute, and extra
 * toggles other modules add with addSettingToggle() (e.g. the minimap). N still mutes (unlisted alias).
 */
import { audio, type AudioSettings } from "../audio";
import { TOUCH } from "./device";

const CSS = `
.snd-btn{position:fixed;left:16px;bottom:164px;z-index:60;width:34px;height:34px;border-radius:0;border:0;
  background:var(--plate);color:var(--paper);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.snd-btn{opacity:.65;transition:opacity .2s}
.snd-btn:hover,.snd-btn:focus-visible{background:var(--sign);color:var(--ink);opacity:1}
.snd-btn svg{width:20px;height:20px}
.snd-panel{position:fixed;left:16px;bottom:206px;z-index:60;min-width:240px;padding:12px 14px;border-radius:0;background:var(--plate-solid);border-top:4px solid var(--sign);
  color:var(--paper);font:400 13px/1.3 var(--f-body);display:none}
.snd-panel.show{display:block}
/* rows other modules add (voice text the longest) outgrow a laptop window: scroll instead of running off the top */
html:not(.touch) .snd-panel{box-sizing:border-box;max-width:340px;max-height:calc(100vh - 222px);overflow-y:auto}
.snd-panel h4{margin:0 0 8px;font:700 18px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.snd-panel label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.snd-panel input[type=range]{width:120px;accent-color:var(--sign)}
.snd-panel input[type=checkbox]{accent-color:var(--sign)}
/* without a colour the browser's black select text sits on the ink background; color-scheme darkens the native list too */
.snd-panel select{background:var(--ink)!important;color:var(--paper);color-scheme:dark;border-radius:0!important;border:1px solid var(--rule)!important}
.snd-panel option{background:var(--ink);color:var(--paper)}
.snd-panel .hint{margin-top:8px;color:var(--muted);font-size:12px}
.snd-version{margin:-4px 0 8px;color:var(--muted);font-size:11px}
.snd-flash{position:fixed;left:58px;bottom:168px;z-index:60;color:var(--paper);font:600 13px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;background:var(--plate);
  padding:6px 9px 4px;opacity:0;transition:opacity .25s;pointer-events:none}
.snd-flash.show{opacity:1}
`;

const SETTINGS_ICON = `<svg data-icon="settings" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.7 3.3 9 5a7.8 7.8 0 0 0-1.5.9l-1.8-.2-1.9 3.2 1.1 1.4a8.3 8.3 0 0 0 0 1.7l-1.1 1.4 1.9 3.2 1.8-.2A7.8 7.8 0 0 0 9 17.3l.7 1.7h3.7l.7-1.7a7.8 7.8 0 0 0 1.5-.9l1.8.2 1.9-3.2-1.1-1.4a8.3 8.3 0 0 0 0-1.7l1.1-1.4-1.9-3.2-1.8.2a7.8 7.8 0 0 0-1.5-.9l-.7-1.7H9.7Z" transform="translate(.5 1)"/><circle cx="12" cy="12" r="3"/></svg>`;

export function closeAudioSettings(): boolean {
  const panel = document.querySelector<HTMLElement>(".snd-panel");
  if (!panel?.classList.contains("show")) return false;
  panel.classList.remove("show");
  const btn = document.querySelector<HTMLButtonElement>(".snd-btn");
  btn?.setAttribute("aria-expanded", "false");
  const active = document.activeElement;
  if (active instanceof HTMLElement && panel.contains(active)) active.blur();
  return true;
}

/** Add a checkbox row to the settings panel (after Mute). */
export function addSettingToggle(label: string, get: () => boolean, set: (on: boolean) => void): void {
  const box = document.querySelector(".snd-panel .extra");
  if (!box) return;
  const l = document.createElement("label");
  l.textContent = label;
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = get();
  cb.addEventListener("input", () => set(cb.checked));
  l.append(cb);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => (cb.checked = get())); // re-sync on open
}

/** (notif) Add a choice row (a select) to the settings panel. */
export function addSettingSelect(label: string, opts: [string, string][], get: () => string, set: (v: string) => void): void {
  const box = document.querySelector(".snd-panel .extra");
  if (!box) return;
  const l = document.createElement("label");
  l.textContent = label;
  const sel = document.createElement("select");
  for (const [v, t] of opts) sel.append(new Option(t, v));
  sel.value = get();
  sel.addEventListener("change", () => set(sel.value));
  sel.addEventListener("keydown", (e) => e.stopPropagation()); // arrow keys pick, they don't walk
  l.append(sel);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => (sel.value = get())); // re-sync on open
}

/** Add a slider row to the settings panel. */
export function addSettingSlider(
  label: string,
  min: number,
  max: number,
  step: number,
  get: () => number,
  set: (v: number) => void,
  fmt: (v: number) => string = String,
): void {
  const box = document.querySelector(".snd-panel .extra");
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
  document.querySelector(".snd-btn")?.addEventListener("click", () => ((r.value = String(get())), show())); // re-sync on open
}

/** Mount once (idempotent). Returns the root elements. */
export function mountAudioSettings(parent: HTMLElement = document.body): void {
  if (document.querySelector(".snd-btn")) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const btn = document.createElement("button");
  btn.className = "snd-btn";
  btn.type = "button";
  btn.title = "Sound & settings";
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = SETTINGS_ICON;
  const panel = document.createElement("div");
  panel.className = "snd-panel";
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
    `<h4>Sound & settings</h4>` +
    rows.map(([k, l]) => `<label>${l}<input type="range" min="0" max="100" step="1" data-k="${k}"></label>`).join("") +
    `<label>Mute<input type="checkbox" data-k="muted"></label><div class="extra"></div>`;
  const releaseVersion = import.meta.env.VITE_RELEASE_VERSION?.trim();
  const version = document.createElement("div");
  version.className = "snd-version";
  version.textContent = releaseVersion ? `Version ${releaseVersion}` : "Unreleased build";
  panel.querySelector("h4")?.after(version);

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
  // keep clicks on the sound UI away from the game (pointer lock, intro skip)
  for (const el of [btn, panel]) {
    el.addEventListener("click", (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => e.stopPropagation());
  }
  // A control changed with the mouse gives the keyboard back, or W A S D and H would stop at the panel while it
  // stays open. One changed from the keyboard keeps focus so the arrow keys go on adjusting it (Esc then leaves).
  let byPointer = false;
  panel.addEventListener("pointerdown", () => (byPointer = true), true);
  panel.addEventListener("keydown", () => (byPointer = false), true);
  panel.addEventListener("change", (e) => {
    if (byPointer && e.target instanceof HTMLElement) e.target.blur();
  });
  btn.addEventListener("click", () => {
    audio.start();
    const opening = !panel.classList.contains("show");
    if (opening) panel.classList.add("show");
    else closeAudioSettings();
    btn.setAttribute("aria-expanded", String(opening));
    audio.play("click", null, { bus: "ui" });
    // A focused settings button keeps every key from the game (see above), and Space would toggle the panel again.
    btn.blur();
  });
  const shown = () => panel.classList.contains("show") && panel.style.visibility !== "hidden";
  // Esc closes the panel before anything else takes it, as Help promises; capture runs ahead of the panel's own stopPropagation
  addEventListener(
    "keydown",
    (e) => {
      if (e.code !== "Escape" || !shown()) return;
      e.stopImmediatePropagation();
      closeAudioSettings();
    },
    true,
  );
  // touch closes it with its own × and Options buttons, which a tap outside would race
  if (!TOUCH)
    addEventListener(
      "mousedown",
      (e) => {
        const t = e.target as Node;
        // the mic chip beside the speaker button belongs to the sound controls: using it leaves the panel open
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
    flash.textContent = muted ? "Sound off (N)" : "Sound on (N)";
    flash.classList.add("show");
    clearTimeout(flashT);
    flashT = window.setTimeout(() => flash.classList.remove("show"), 1200);
  });
}
