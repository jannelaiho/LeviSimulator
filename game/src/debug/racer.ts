import { makeLook } from "../npc/look";
import { castLook } from "../npc/body/cast";
import { loadPictured } from "../npc/body/mesh";
import { FEAT, type Look } from "../npc/rigTypes";
import { Rng } from "../npc/rng";
import { activeStyle } from "../art/styles";

/** One villager, a retired downhill racer with her gloves off, drawn by today's code or as made in Blender. */
export function racer(pictured: boolean): Look {
  const rng = new Rng(5);
  const looks = (["street", "local", "ski", "street", "local"] as const).map((o) => makeLook(rng, o));
  const look = castLook(looks[4], "street", "oldRacer");
  return { ...look, glove: look.skin.clone(), feat: (look.feat ?? 0) & ~FEAT.MITTEN, pictured };
}
export const loadRacer = (): Promise<void> => loadPictured(activeStyle() === "kunta");
