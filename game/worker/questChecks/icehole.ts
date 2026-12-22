import { ICEHOLE_QID, validIceHole } from "../../src/player/iceShareProto";
import { checkQuest } from "./registry";

checkQuest(ICEHOLE_QID, (q) => validIceHole(q.op, q.data));
