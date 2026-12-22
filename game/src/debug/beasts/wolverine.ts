import { WOLVERINE, WOLVERINE_COAT } from "../../npc/beast/wolverine";
import { forestShow, stride } from "../forestShow";

export default forestShow("wolverine", WOLVERINE, [WOLVERINE_COAT], {
  stand: () => ({}),
  walk: stride(1.2),
  lope: stride(6.5),
  dead: () => ({ state: "dead", roll: 1.45 }),
});
