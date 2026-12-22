import "./telemetry/errorsEarly";
import { loadArtStyle } from "./art/styles";

// main.ts pulls in modules that build shaders and colours as they load, so the art style must be in place first.
void loadArtStyle().then(() => import("./main"));
