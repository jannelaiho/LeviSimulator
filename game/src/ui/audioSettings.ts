/**
 * Settings: a small speaker button (bottom-left, above the speed panel) with volume sliders + mute, and extra
 * toggles other modules add with addSettingToggle() (e.g. the minimap). N still mutes (unlisted alias).
 */
import { audio, type AudioSettings } from "../audio";

const CSS = `
.snd-btn{position:fixed;left:14px;bottom:122px;z-index:60;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.25);
  background:rgba(12,20,34,.72);color:#e8f1ff;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;backdrop-filter:blur(4px)}
.snd-btn{opacity:.3;transition:opacity .2s}
.snd-btn:hover{background:rgba(30,46,72,.9);opacity:1}
.snd-btn svg{width:20px;height:20px}
.snd-panel{position:fixed;left:14px;bottom:168px;z-index:60;min-width:230px;padding:12px 14px;border-radius:10px;background:rgba(12,20,34,.9);
  color:#e8f1ff;font:13px/1.3 system-ui,sans-serif;border:1px solid rgba(255,255,255,.18);display:none;backdrop-filter:blur(6px)}
.snd-panel.show{display:block}
.snd-panel h4{margin:0 0 8px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;opacity:.8}
.snd-panel label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0}
.snd-panel input[type=range]{width:120px;accent-color:#7cc4ff}
.snd-panel .hint{margin-top:8px;opacity:.65;font-size:12px}
.snd-flash{position:fixed;left:60px;bottom:128px;z-index:60;color:#e8f1ff;font:600 13px system-ui,sans-serif;background:rgba(12,20,34,.8);
  padding:5px 10px;border-radius:6px;opacity:0;transition:opacity .25s;pointer-events:none}
.snd-flash.show{opacity:1}
`;

const ICON_ON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>`;
const ICON_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>`;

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

/** Mount once (idempotent). Returns the root elements. */
export function mountAudioSettings(parent: HTMLElement = document.body): void {
  if (document.querySelector(".snd-btn")) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);

  const btn = document.createElement("button");
  btn.className = "snd-btn";
  btn.title = "Sound & settings";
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

  const sync = (s: AudioSettings) => {
    for (const [k] of rows) (panel.querySelector(`[data-k=${k}]`) as HTMLInputElement).value = String(Math.round((s[k] as number) * 100));
    (panel.querySelector("[data-k=muted]") as HTMLInputElement).checked = s.muted;
    btn.innerHTML = s.muted ? ICON_OFF : ICON_ON;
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
  btn.addEventListener("click", () => {
    audio.start();
    panel.classList.toggle("show");
    audio.play("click", null, { bus: "ui" });
  });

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
