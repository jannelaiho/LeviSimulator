import type * as THREE from "three";
import { closePine } from "./closePine";
import { closeSpruce } from "./spruce";

/** What the forest is made of within a few metres of the player. A birch is drawn twig by twig already. */
export const closeTree = (type: number): THREE.BufferGeometry | null => (type === 0 || type === 1 ? closeSpruce(type) : type === 2 ? closePine() : null);
