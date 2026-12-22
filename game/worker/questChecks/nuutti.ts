import { NUUTTI_QID, mayNuutti } from "../../src/nuutti/wire";
import { checkQuest } from "./registry";

checkQuest(NUUTTI_QID, (q) => mayNuutti(q.op, q.data, q.state));
