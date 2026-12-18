import { IceFishing } from "./iceFishing";
import { defineMinigame } from "./registry";

export default defineMinigame("ice", (c) => new IceFishing(c));
