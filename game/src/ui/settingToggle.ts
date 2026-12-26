export type SettingGroup = "sound" | "picture" | "controls" | "online";

export const SETTING_GROUPS: readonly [SettingGroup, string][] = [
  ["sound", "Sound"],
  ["picture", "Picture"],
  ["controls", "Controls"],
  ["online", "Online"],
];

export const settingGroup = (group: SettingGroup): HTMLElement | null => document.querySelector(`.snd-panel [data-group=${group}]`);

// Separate from audioSettings.ts, which imports the audio engine, to avoid an import cycle with render/quality.ts.
export function addSettingToggle(group: SettingGroup, label: string, get: () => boolean, set: (on: boolean) => void): Text | null {
  const box = settingGroup(group);
  if (!box) return null;
  const l = document.createElement("label");
  const text = document.createTextNode(label);
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = get();
  cb.addEventListener("input", () => set(cb.checked));
  l.append(text, cb);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => (cb.checked = get()));
  return text;
}
