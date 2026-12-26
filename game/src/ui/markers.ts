import { smooth } from "../math.ts";
import { settingGroup } from "./settingToggle";

export type MarkerMode = "all" | "nearby" | "off";

const KEY = "levi.markers";

function load(): MarkerMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "all" || v === "off" ? v : "nearby";
  } catch {
    return "nearby";
  }
}

let mode: MarkerMode = load();

export function markerMode(): MarkerMode {
  return mode;
}

export function setMarkerMode(m: MarkerMode): void {
  mode = m;
  try {
    localStorage.setItem(KEY, m);
  } catch {}
}

export const markerCtx = {
  hide: false,
  tv: false,
};

export const MARK = {
  iconNear: 75,
  iconFar: 115,
  giverNear: 60,
  giverFar: 95,
  beamNear: 450,
  beamFar: 600,
  soonNear: 200,
  soonFar: 300,
  trackNear: 650,
  trackFar: 800,
  maxBeams: 2,
};

export function fadeBand(d: number, near: number, far: number): number {
  if (d <= near) return 1;
  if (d >= far) return 0;
  return 1 - smooth((d - near) / (far - near));
}

export function mountMarkerSetting(): void {
  const box = settingGroup("picture");
  if (!box || box.querySelector("[data-k=markers]")) return;
  const l = document.createElement("label");
  l.textContent = "Quest & event markers";
  const sel = document.createElement("select");
  sel.dataset.k = "markers";
  for (const [v, t] of [
    ["nearby", "Nearby"],
    ["all", "All"],
    ["off", "Off"],
  ] as const) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = t;
    sel.append(o);
  }
  sel.value = mode;
  sel.addEventListener("input", () => setMarkerMode(sel.value as MarkerMode));
  sel.addEventListener("change", () => setMarkerMode(sel.value as MarkerMode));
  l.append(sel);
  box.append(l);
  document.querySelector(".snd-btn")?.addEventListener("click", () => (sel.value = mode));
}
