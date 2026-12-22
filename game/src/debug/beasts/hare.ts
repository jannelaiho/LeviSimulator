import { HARE, HARE_COATS } from "../../npc/beast/hare";
import { forestShow, stride } from "../forestShow";

export default forestShow("hare", HARE, HARE_COATS, {
  sit: () => ({ state: "sit", pitch: 0.05 }),
  freeze: () => ({ state: "freeze", pitch: 0.18 }),
  hop: stride(1.4),
  bolt: stride(10),
  dead: () => ({ state: "dead", roll: 1.45 }),
});
