import { addSettingSelect, addSettingToggle } from "../ui/audioSettings";
import { TOUCH } from "../ui/device";
import { type CalmChoice, onPrefs, prefs, type SubtitleChoice, setPrefs } from "../ui/prefs";
import { mountBigText } from "./bigText";
import { markCalm } from "./motion";
import "./comfort.css";

export function mountComfortSettings(): void {
  addSettingSelect(
    "sound",
    "Subtitles",
    [
      ["speech", "Speech"],
      ["sounds", "Speech and sounds"],
      ["off", "Off"],
    ],
    () => prefs.subtitles,
    (v) => setPrefs({ subtitles: v as SubtitleChoice }),
  );
  addSettingSelect(
    "picture",
    "Calmer motion",
    [
      ["device", "As on this device"],
      ["on", "On"],
      ["off", "Off"],
    ],
    () => prefs.calm,
    (v) => setPrefs({ calm: v as CalmChoice }),
  );
  addSettingToggle(
    "picture",
    "Bigger text",
    () => prefs.bigText,
    (on) => setPrefs({ bigText: on }),
  );
  addSettingToggle(
    "picture",
    "Shapes beside colours",
    () => prefs.shapes,
    (on) => setPrefs({ shapes: on }),
  );
  addSettingToggle(
    "controls",
    "Relaxed timing, no shared records",
    () => prefs.relaxed,
    (on) => setPrefs({ relaxed: on }),
  );
  if (!TOUCH)
    addSettingToggle(
      "controls",
      "Go forward without holding",
      () => prefs.keepGoing,
      (on) => setPrefs({ keepGoing: on }),
    );
  mountBigText();
  markCalm();
  const markShapes = () => document.documentElement.classList.toggle("shapes", prefs.shapes);
  markShapes();
  onPrefs(markShapes);
}
