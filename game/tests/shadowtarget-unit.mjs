import assert from "node:assert/strict";
import * as THREE from "three";
import { shadowTarget } from "../src/render/shadowTarget.ts";

const screen = { name: "the target that was set" };
const calls = [];
const renderer = {
  target: screen,
  getRenderTarget: () => renderer.target,
  setRenderTarget: (t) => (renderer.target = t),
  clear: () => calls.push(renderer.target),
};
const map = shadowTarget(renderer, 2048);
assert.deepEqual([calls.length, calls[0] === map, renderer.target === screen], [1, true, true], "it starts cleared, and drawing goes on where it was");
assert.deepEqual([map.width, map.height, map.depthTexture.image.width, map.depthTexture.image.height], [2048, 2048, 2048, 2048]);
assert.equal(map.texture.format, THREE.RedFormat, "the colour picture nobody reads takes one byte a pixel");
assert.equal(map.depthTexture.compareFunction, THREE.LessEqualCompare, "soft shadows read a depth picture that compares");
assert.deepEqual([map.depthTexture.minFilter, map.depthTexture.magFilter], [THREE.LinearFilter, THREE.LinearFilter], "and blend its neighbours");
console.log("shadow target ok");
