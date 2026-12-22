import * as THREE from "three";
import type { Animal, AnimalKind } from "../npc/forestLife";
import type { Coat } from "../npc/beast/coats";
import type { ForestBeast } from "../npc/beast/forest";
import { newBeastPose } from "../npc/beast/pose";
import type { BeastShow } from "./beastShow";

type Moment = (at: number) => Partial<Animal>;
export const stride =
  (v: number): Moment =>
  (at) => ({ v, phase: at * Math.PI * 2 });

/** Shows a forest animal through the same pose and placing as the forest does. */
export function forestShow(kind: AnimalKind, beast: ForestBeast, coats: readonly Coat[], moments: Record<string, Moment>): BeastShow {
  const animal = (act: string, at: number): Animal =>
    ({ kind, state: "", v: 0, alt: 0, vy: 0, phase: 0, st: 1, pitch: 0, roll: 0, sink: 0, seed: 0.3, scale: 1, yaw: 0, ...moments[act](at) }) as Animal;
  const act = (name: string) => (at: number) => {
    const p = newBeastPose();
    beast.pose(p, animal(name, at), at * 10);
    return p;
  };
  return {
    coats,
    acts: Object.fromEntries(Object.keys(moments).map((name) => [name, act(name)])),
    solve: beast.solve,
    stand(name, at) {
      const a = animal(name, at);
      const where = new THREE.Vector3(0, a.alt - a.sink, 0);
      const lean = new THREE.Euler(a.pitch, 0, a.roll, "YXZ");
      beast.place?.(a, where, lean);
      return new THREE.Matrix4().makeRotationFromEuler(lean).setPosition(where);
    },
  };
}
