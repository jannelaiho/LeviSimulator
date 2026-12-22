import { activeStyle, styleName, styleOptions, switchStyle } from "../art/styles";
import { leaveBehindLoading, styleMessage } from "../ui/screens";
import { addSettingSelect, addSettingSlider, addSettingToggle } from "../ui/audioSettings";
import { PHONE } from "../ui/device";
import { onPrefs, prefs, setPrefs } from "../ui/prefs";
import { mountMarkerSetting } from "../ui/markers";
import { finePrint } from "../ui/screens";
import type { Game } from "./game";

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
  const sel = addSettingSelect("Art style", options, activeStyle, () => typing || apply());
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
  document.querySelector(".snd-panel")?.append(el);
};

export const mountPlaySettings = ({ rig, camera }: Pick<Game, "rig" | "camera">): void => {
  addSettingToggle(
    "Invert mouse Y",
    () => prefs.invertY,
    (on) => setPrefs({ invertY: on }),
  );
  addSettingToggle(
    "Invert mouse X",
    () => prefs.invertX,
    (on) => setPrefs({ invertX: on }),
  );
  addSettingSlider(
    "Mouse sensitivity",
    0.3,
    2.5,
    0.05,
    () => prefs.sens,
    (v) => setPrefs({ sens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Field of view",
    50,
    90,
    1,
    () => prefs.fov,
    (v) => setPrefs({ fov: v }),
    (v) => `${v}°`,
  );
  addSettingToggle(
    "Drunk camera sway",
    () => prefs.shake,
    (on) => setPrefs({ shake: on }),
  );
  addSettingSlider(
    "Aim sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.aimSens,
    (v) => setPrefs({ aimSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Scope sensitivity",
    0.3,
    2,
    0.05,
    () => prefs.scopeSens,
    (v) => setPrefs({ scopeSens: v }),
    (v) => `${v.toFixed(2)}×`,
  );
  addSettingSlider(
    "Aim: hold / toggle",
    0,
    1,
    1,
    () => (prefs.aimToggle ? 1 : 0),
    (v) => setPrefs({ aimToggle: v >= 0.5 }),
    (v) => (v >= 0.5 ? "toggle" : "hold"),
  );
  addSettingSlider(
    "Key holds: hold / toggle",
    0,
    1,
    1,
    () => (prefs.holdToggle ? 1 : 0),
    (v) => setPrefs({ holdToggle: v >= 0.5 }),
    (v) => (v >= 0.5 ? "toggle" : "hold"),
  );
  mountMarkerSetting();
  const applyFov = () => {
    if (rig.aim > 0.001) return;
    camera.fov = prefs.fov;
    camera.updateProjectionMatrix();
  };
  applyFov();
  onPrefs(applyFov);
};
