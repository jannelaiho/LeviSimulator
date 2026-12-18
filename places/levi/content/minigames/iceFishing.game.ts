import { IceFishing } from "./iceFishing";
import { defineMinigame } from "../../../../game/src/minigames/registry";

export default defineMinigame("ice", (c) => new IceFishing(c));
