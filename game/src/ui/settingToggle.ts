// Adds a checkbox row to the sound panel; kept apart so render/quality.ts need not import audioSettings.ts, which
// imports the audio engine. audioSettings.ts re-exports it.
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
  document.querySelector(".snd-btn")?.addEventListener("click", () => (cb.checked = get()));
}
