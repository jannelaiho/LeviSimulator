import type * as THREE from "three";
import { closePine } from "./closePine";
import { closeSpruce } from "./spruce";

export const closeTree = (type: number): THREE.BufferGeometry | null => (type === 0 || type === 1 ? closeSpruce(type) : type === 2 ? closePine() : null);
