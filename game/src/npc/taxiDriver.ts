import { carRidePose } from "../player/ridePose";
import { leanWith, type Seated, seatAt } from "../player/vehicleSeat";
import { makeLook } from "./look";
import { type CharacterBatch, type Look, newPose } from "./rig";
import { Rng } from "./rng";

const SEED = 41;
const AT = { x: 0, y: 0, z: 0 };
const POSE = newPose();
let look: Look | null = null;

/** The one who has not said a word and never will. */
export function drawTaxiDriver(batch: CharacterBatch, cab: Seated, time: number, lod = 0): void {
  look ??= makeLook(new Rng(SEED), "local");
  carRidePose(POSE, time, look.seed ?? 0, 0, look.scale, "taxi", look.bulk);
  leanWith(cab, POSE);
  seatAt(cab, 0, AT);
  batch.add(AT.x, AT.y, AT.z, cab.yaw, POSE, look, lod);
}
