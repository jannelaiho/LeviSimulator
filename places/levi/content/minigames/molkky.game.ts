import { Molkky } from "./molkky";
import { defineMinigame } from "../../../../game/src/minigames/registry";

export default defineMinigame("molkky", (c) => new Molkky(c));
