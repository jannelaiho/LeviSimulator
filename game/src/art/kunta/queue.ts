import * as THREE from "three";
import type { ArtFrame, ArtVillage } from "../hooks";
import { LOD } from "../../npc/common";
import { INKS } from "./inks";

const WAITING = [
  ["pensioner", INKS.corridor],
  ["teenager", INKS.brick],
  ["dogWalker", INKS.workBlue],
] as const;
/** The Finnish distance, in metres. */
const APART_M = 1.35;
const BODY_M = 0.28,
  TALL_M = 1.7;
const SEEN_M = 140;

let line: THREE.Group | null = null;
let whole: THREE.Group | null = null;
let light: THREE.Group | null = null;
const middle = new THREE.Vector3();

/** Runs every frame. */
export function minding({ focus }: ArtFrame): void {
  if (!line) return;
  const d2 = (middle.x - focus.x) ** 2 + (middle.z - focus.z) ** 2;
  line.visible = d2 < SEEN_M * SEEN_M;
  if (!whole || !light) return;
  whole.visible = d2 < LOD.full * LOD.full;
  light.visible = !whole.visible;
}

async function call(out: THREE.Group, village: ArtVillage, spots: [number, number][], facing: number): Promise<void> {
  // these modules ask for the style as they load, so they must not load before it is in place
  const [{ CharacterBatch, FEAT, newPose }, { makeLook }, { castLook }, { idlePose }, { Rng }] = await Promise.all([
    import("../../npc/rig"),
    import("../../npc/look"),
    import("../../npc/body/cast"),
    import("../../npc/anim"),
    import("../../npc/rng"),
  ]);
  const near = new CharacterBatch(WAITING.length, "kunta-queue");
  const far = new CharacterBatch(WAITING.length, "kunta-queue-light");
  far.liteR2 = -1;
  const rng = new Rng(5);
  near.begin();
  far.begin();
  for (const [i, [role, coat]] of WAITING.entries()) {
    const [x, z] = spots[i]!;
    const y = village.stand(x, z, facing, BODY_M, BODY_M, TALL_M);
    const pose = newPose();
    idlePose(pose, 2 + i, 5, i);
    const look = castLook(makeLook(rng, "street"), "street", role);
    look.jacket.set(coat);
    look.feat = (look.feat ?? 0) & ~FEAT.GAITER;
    if (look.cast) look.cast.jacketTint = look.jacket.r + look.jacket.g * 2 + look.jacket.b * 4;
    for (const batch of [near, far]) batch.add(x, y, z, facing - Math.PI / 2, pose, look, 0);
  }
  near.end();
  far.end();
  out.add(near.group, far.group);
  whole = near.group;
  light = far.group;
}

/** Three people wait at the edge of the square behind a sign that says where the queue ends. Nobody has asked what it is for. */
export function formQueue(
  village: ArtVillage,
  sign: (x: number, z: number, yaw: number) => boolean,
  hold: (x: number, z: number, r: number) => void,
): THREE.Group | null {
  const [tx, tz] = village.tree;
  for (let d = 16; d < 30; d += 1.5)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = tx + Math.sin(a) * d,
        z = tz + Math.cos(a) * d;
      const at = (i: number): [number, number] => [x + Math.cos(a) * APART_M * i, z - Math.sin(a) * APART_M * i];
      if (![1, 2, 3].every((i) => village.free(...at(i), BODY_M + 0.4)) || !sign(...at(0), a)) continue;
      const out = new THREE.Group();
      out.name = "kunta-queue";
      const spots = [1, 2, 3].map(at);
      for (const [px, pz] of spots) hold(px, pz, BODY_M);
      call(out, village, spots, a).catch((e) => console.warn("the queue did not turn up", e));
      middle.set(spots[1]![0], 0, spots[1]![1]);
      line = out;
      return out;
    }
  return null;
}
