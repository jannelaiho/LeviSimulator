import * as THREE from "three";

/** What a room's windows show of the world outside. The sky fills it whenever it changes, also while the player is indoors; an art style may paint over it. */
export const OUTSIDE = {
  zenith: new THREE.Color("#050a1c"),
  horizon: new THREE.Color("#2a3f6a"),
  snow: new THREE.Color("#5a6c8c"),
  fell: new THREE.Color("#2c3c5c"),
  spruce: new THREE.Color("#0c1626"),
  /** 0 at night, 1 by day; a shader reads it as it stands here. */
  day: { value: 0 },
  /** How strongly the stars (x), the northern lights (y) and the lamps of the village (z) show, and how much the air hides the fell (w), 0 to 1. */
  air: new THREE.Vector4(),
};
