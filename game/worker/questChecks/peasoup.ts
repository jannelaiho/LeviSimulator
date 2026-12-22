import { SOUP_QID, validSoup } from "../../src/net/soupProto";
import { checkQuest } from "./registry";

checkQuest(SOUP_QID, (q) => validSoup(q.op, q.data, q.state));
