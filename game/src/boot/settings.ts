import { activeStyle, styleOptions, switchStyle } from "../art/styles";
import { addSettingSelect, addSettingSlider, addSettingToggle } from "../ui/audioSettings";
import { onPrefs, prefs, setPrefs } from "../ui/prefs";
import { mountMarkerSetting } from "../ui/markers";
import type { Game } from "./game";

export const mountArtSetting = (playing: () => boolean, save: () => void): void => {
  const options = styleOptions(activeStyle());
  if (options.length < 2) return;
  addSettingSelect("Art style", options, activeStyle, (id) => {
    save();
    switchStyle(id, playing());
  });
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
