import { NUUTTI_QID, validNuutti } from "../../src/nuutti/wire";
import { checkQuest } from "./registry";

checkQuest(NUUTTI_QID, (q) => validNuutti(q.op, q.data));
