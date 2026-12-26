import "./telemetry/errorsEarly";
import "./ui/keyBinds";
import { loadArtStyle } from "./art/styles";
import { TOUCH } from "./ui/device";

// main.ts pulls in modules that build shaders and colours as they load, so the art style must be in place first.
void loadArtStyle(TOUCH)
  .then((ready) => ready && import("./main"))
  .catch((e) => {
    window.firstLoadFailed?.();
    throw e;
  });

declare global {
  interface Window {
    firstLoadFailed?: (why?: string) => void;
  }
}
