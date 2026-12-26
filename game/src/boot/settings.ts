import { activeStyle, styleName, styleOptions, switchStyle } from "../art/styles";
import { finePrint, leaveBehindLoading, styleMessage } from "../ui/screens";
import { addSettingSelect, addSettingSlider, addSettingToggle } from "../ui/audioSettings";
import { PHONE, TOUCH } from "../ui/device";
import { onPrefs, prefs, setPrefs } from "../ui/prefs";
import { mountComfortSettings } from "../comfort/settings";
import { mountKeySettings } from "../ui/keySettings";
import { mountMarkerSetting } from "../ui/markers";
import type { Game } from "./game";

const LOOK = TOUCH ? "look" : "mouse";
const HOLD_OR_TOGGLE: [string, string][] = [
  ["hold", "Hold"],
  ["toggle", "Toggle"],
];

export const mountArtSetting = (playing: () => boolean, save: () => boolean): void => {
  const options = styleOptions(activeStyle());
  if (options.length < 2) return;
  let typing = false;
  const apply = () => {
    if (!sel || sel.value === activeStyle()) return;
    const id = sel.value;
    if (save()) return leaveBehindLoading(styleMessage(styleName(id)), () => switchStyle(id, playing()));
    sel.value = activeStyle();
    sel.labels[0].firstChild!.textContent = "Art style (your trip could not be saved)";
  };
  const sel = addSettingSelect("picture", "Art style", options, activeStyle, () => typing || apply());
  // Some browsers change the choice on every arrow key, and each change would reload the page.
  sel?.addEventListener("keydown", (e) => {
    typing = e.code !== "Enter" && e.code !== "Space";
    if (e.code === "Enter") apply();
  });
  sel?.addEventListener("pointerdown", () => (typing = false));
  sel?.addEventListener("blur", apply);
};

export const mountCredits = (attribution: string[]): void => {
  if (!PHONE) return;
  const el = document.createElement("div");
  el.className = "hint";
  el.innerHTML = finePrint(attribution);
  document.querySelector(".snd-body")?.append(el);
};

export const mountPlaySettings = ({ rig, camera }: Pick<Game, "rig" | "camera">): void => {
  addSettingToggle(
    "controls",
    `Invert ${LOOK} Y`,
    () => prefs.invertY,
    (on) => setPrefs({ invertY: on }),
  );
  addSettingToggle(
    "controls",
    `Invert ${LOOK} X`,
    () => prefs.invertX,
    (on) => setPrefs({ invertX: on }),
  );
  addSettingSlider(
    "controls",
    TOUCH ? "Look sensitivity" : "Mouse sensitivity",
    0.3,
    2.5,
    0.05,
    () => prefs.sens,
    (v) => setPrefs({ sens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "picture",
    "Field of view",
    50,
    90,
    1,
    () => prefs.fov,
    (v) => setPrefs({ fov: v }),
    (v) => `${v}°`,
  );
  addSettingToggle(
    "picture",
    "Drunk camera sway",
    () => prefs.shake,
    (on) => setPrefs({ shake: on }),
  );
  addSettingSlider(
    "controls",
    "Aim sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.aimSens,
    (v) => setPrefs({ aimSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "controls",
    "Scope sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.scopeSens,
    (v) => setPrefs({ scopeSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSelect(
    "controls",
    "Aim",
    HOLD_OR_TOGGLE,
    () => (prefs.aimToggle ? "toggle" : "hold"),
    (v) => setPrefs({ aimToggle: v === "toggle" }),
  );
  addSettingSelect(
    "controls",
    "Key holds",
    HOLD_OR_TOGGLE,
    () => (prefs.holdToggle ? "toggle" : "hold"),
    (v) => setPrefs({ holdToggle: v === "toggle" }),
  );
  mountMarkerSetting();
  mountComfortSettings();
  mountKeySettings();
  const applyFov = () => {
    if (rig.aim > 0.001) return;
    camera.fov = prefs.fov;
    camera.updateProjectionMatrix();
  };
  applyFov();
  onPrefs(applyFov);
};
