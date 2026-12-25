import type { Leaf } from "../../../../game/src/coffeecard/types";
import * as stamps from "./stamps";

/** The first leaf is a walk in the centre, the second needs a taxi or skis. Clubs shut in the morning, so none is here. */
export const LEAVES: readonly Leaf[] = [
  [
    { venue: "v10", name: "Sokkelo", pad: "hotel", stamp: stamps.maze },
    { venue: "v24", name: "Kahvet", pad: "cafe", stamp: stamps.mugs },
    { venue: "v28", name: "Old Pals", pad: "bar", stamp: stamps.kalevi },
    { venue: "v25", name: "Cafe Nolla", pad: "cafe", stamp: stamps.zero },
    { venue: "v26", name: "Bar", pad: "bar", stamp: stamps.secondPrize },
    { venue: "v33", name: "Hölmöländ", pad: "bar", stamp: stamps.sackOfLight },
    { venue: "v32", name: "Pannukakkutalli", pad: "cafe", stamp: stamps.horse },
    { venue: "v0", name: "W'inkkari", pad: "bar", stamp: stamps.skiFence },
    { venue: "v12", name: "Panimö", pad: "bar", stamp: stamps.kettle },
  ],
  [
    { venue: "v35", name: "Sirkan Tähdet", pad: "hotel", stamp: stamps.floorStar },
    { venue: "v14", name: "Sirkkatähti", pad: "hotel", stamp: stamps.cricket },
    { venue: "v2", name: "Hullu Porsas", pad: "hotel", stamp: stamps.savingsPig },
    { venue: "v15", name: "K6", pad: "hotel", stamp: stamps.sixClocks },
    { venue: "v42", name: "Lost in Lappi", pad: "hotel", stamp: stamps.lostMitten },
    { venue: "v37", name: "Panodraama", pad: "hotel", stamp: stamps.viewStage },
    { venue: "v38", name: "Chalettes 1", pad: "hotel", stamp: stamps.cuckooClock },
    { venue: "v21", name: "Porsaan Bensis", pad: "cafe", stamp: stamps.coffeePump },
    { venue: "v4", name: "Kahvivartija", pad: "cafe", stamp: stamps.guardedPot },
  ],
];
