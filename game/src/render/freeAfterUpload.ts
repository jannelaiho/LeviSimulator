import type * as THREE from "three";

/** For a big picture that never changes and that no code reads: once the graphics card has it, the page's own copy goes. Never set `needsUpdate` on it again. */
export function freeAfterUpload(t: THREE.Texture): void {
  t.onUpdate = () => {
    t.onUpdate = null;
    const picture = t.image as { width: number; height: number };
    const { width, height } = picture;
    t.image = { width, height, data: null };
    t.source.dataReady = false;
    if (typeof HTMLCanvasElement !== "undefined" && picture instanceof HTMLCanvasElement) picture.width = picture.height = 1;
  };
}
