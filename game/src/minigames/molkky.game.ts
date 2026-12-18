import { Molkky } from "./molkky";
import { defineMinigame } from "./registry";

export default defineMinigame("molkky", (c) => new Molkky(c));
