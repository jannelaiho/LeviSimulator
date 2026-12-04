/** Random outfits for NPCs. Winter-resort palette: bright ski jackets, dark parkas, black pants. */
import * as THREE from "three";
import type { Look } from "./rig";
import type { Rng } from "./rng";

const C = (h: string) => new THREE.Color(h);
const SKI_JACKETS = ["#e8412c", "#ff7a1a", "#ffd23a", "#2fb3e8", "#1d5fd6", "#3ac46a", "#c42a7a", "#7a3ad6", "#f2f2f2", "#16a6a0", "#ff4f8b", "#9bd93a"].map(C);
const PARKAS = ["#1b1e24", "#2b3340", "#3b4a3a", "#4a3a2c", "#6b6f78", "#7a1f2a", "#1f3550", "#c9c2b2", "#5a4b8a", "#24302a"].map(C);
const PANTS = ["#15171c", "#20242c", "#2c3444", "#3a3f4a", "#1d2a40", "#4a4f58", "#e9e9e9", "#3b2a1e"].map(C);
const HATS = ["#d62828", "#f0f0f0", "#1d3557", "#2a9d8f", "#e9c46a", "#f4a261", "#6d597a", "#111111", "#ff006e", "#8ac926", "#3a86ff", "#7f5539"].map(C);
const HELMETS = ["#f5f5f5", "#151515", "#d62828", "#2a6fdb", "#3a3a3a", "#ff8c1a", "#a0a0a0"].map(C);
const FURS = ["#5b4636", "#3a2e26", "#7a6a58", "#2a2a2a", "#9a8a78"].map(C);
const GLOVES = ["#111111", "#222222", "#3a2a1a", "#d62828", "#1d3557", "#555555"].map(C);
const BOOTS = ["#1a1a1a", "#3a2a1a", "#55402a", "#2a2a2a", "#6b5030"].map(C);
const SKI_BOOTS = ["#111111", "#f0f0f0", "#d62828", "#2a6fdb", "#ff8c1a"].map(C);
const SCARVES = ["#c1121f", "#f0f0f0", "#023e8a", "#ffb703", "#2d6a4f", "#9d4edd", "#333333"].map(C);
const SKINS = ["#f3d2bd", "#eac0a2", "#dca587", "#c68863", "#a8704c", "#7d4f33", "#f6dccb"].map(C);
const GEAR = ["#f2f2f2", "#111111", "#e63946", "#ffd166", "#06d6a0", "#118ab2", "#ff7b00", "#8338ec"].map(C);
const SLEDS = ["#e63946", "#1d4ed8", "#16a34a", "#f59e0b"].map(C);

export type Outfit = "ski" | "street" | "local" | "kid";

/** Make a look. Colors are shared Color objects (never mutate them). */
export function makeLook(r: Rng, outfit: Outfit): Look {
  const kid = outfit === "kid";
  const ski = outfit === "ski" || (kid && r.chance(0.5));
  const local = outfit === "local";
  const jacket = ski || kid ? r.pick(SKI_JACKETS) : local ? r.pick(PARKAS) : r.chance(0.55) ? r.pick(PARKAS) : r.pick(SKI_JACKETS);
  let hatType: 0 | 1 | 2 = 0;
  if (ski) hatType = r.chance(kid ? 0.95 : 0.8) ? 1 : 0;
  else if (local) hatType = r.chance(0.3) ? 2 : 0;
  else hatType = r.chance(0.08) ? 2 : 0;
  return {
    jacket,
    pants: ski && r.chance(0.35) ? r.pick(SKI_JACKETS) : r.pick(PANTS),
    hat: hatType === 1 ? r.pick(HELMETS) : hatType === 2 ? r.pick(FURS) : r.pick(HATS),
    glove: r.pick(GLOVES),
    boot: ski ? r.pick(SKI_BOOTS) : r.pick(BOOTS),
    scarf: r.chance(0.5) ? jacket : r.pick(SCARVES),
    skin: r.pick(SKINS),
    gear: kid && !ski ? r.pick(SLEDS) : r.pick(GEAR),
    hatType,
    scale: kid ? r.range(0.55, 0.72) : r.range(0.9, 1.06),
    bulk: r.range(0.95, 1.12) * (local ? 1.04 : 1),
  };
}

/** The player's signature outfit (orange jacket, teal beanie, as before). */
export function playerLook(): Look {
  return {
    jacket: C("#ff5a1f"),
    pants: C("#23324f"),
    hat: C("#1fd1c1"),
    glove: C("#1a1a1a"),
    boot: C("#ffe14a"),
    scarf: C("#ff2fae"),
    skin: C("#f0c8a8"),
    gear: C("#ffe14a"),
    hatType: 0,
    scale: 1,
    bulk: 1.05,
  };
}
