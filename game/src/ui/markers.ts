/**
 * Relevance rules for quest / event / activity markers (minimal HUD).
 *
 * - world icons (event beacons' floating icons, quest-giver "!" / "?" sprites) only near, fading with distance
 * - light pillars (src/events/beacons.ts) only for live / starting-soon things within ~600 m, at most MAX_BEAMS
 * - the edge arrow + distance (src/events/ui.ts) only for the one tracked target, gone beyond ~800 m
 * - nothing at all while markerCtx.hide (menus, phone / selfie photo mode, minigames, karaoke) or indoors
 *
 * Setting "Markers: all / nearby / off" in the settings panel (default nearby). "all" = the old behaviour.
 * The minimap / trail map (events/markers.ts) are unchanged: they are cropped to their own view anyway.
 */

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
  /** the webcam picture is up: a clean view with no markers (main.ts folds it into hide each frame) */
  tv: false,
};

/** Distances in metres (from the camera for world markers, from the player for the arrow). */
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
  const t = (d - near) / (far - near);
  return 1 - t * t * (3 - 2 * t);
}

/** Add the "Markers" row to the settings panel (src/ui/audioSettings.ts must be mounted first). */
export function mountMarkerSetting(): void {
  const box = document.querySelector(".snd-panel .extra");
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
