import { PARTY_QID, partyAllowed } from "../../src/player/huntPartyWire";
import { checkQuest } from "./registry";

checkQuest(PARTY_QID, (q) => partyAllowed(q.op, q.data, q.sender, q.state));
