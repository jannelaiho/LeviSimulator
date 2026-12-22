import { SPITZ, SPITZ_COATS } from "../../npc/beast/spitz";
import { forestShow, stride } from "../forestShow";

export default forestShow("dog", SPITZ, SPITZ_COATS, {
  stand: () => ({}),
  walk: stride(0.8),
  trot: stride(2),
  gallop: stride(6),
  bay: () => ({ state: "bay", pitch: 0.35 }),
  visit: () => ({ state: "visit" }),
});
