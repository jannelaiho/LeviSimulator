import { TREE_QID, validTree } from "../../src/fallentree/proto";
import { checkQuest } from "./registry";

checkQuest(TREE_QID, (q) => validTree(q.op, q.data, q.sinceJoinMs));
