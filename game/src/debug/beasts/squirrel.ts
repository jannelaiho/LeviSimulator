import { SQUIRREL, SQUIRREL_COATS } from "../../npc/beast/squirrel";
import { forestShow, stride } from "../forestShow";

export default forestShow("squirrel", SQUIRREL, SQUIRREL_COATS, {
  stand: () => ({}),
  hop: stride(2.4),
  situp: () => ({ state: "situp", pitch: 0.9 }),
  climb: (at) => ({ state: "climb", pitch: 1.45, alt: at * 0.32 }),
  dead: () => ({ state: "dead", roll: 1.45 }),
});
