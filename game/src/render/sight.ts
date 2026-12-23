import * as THREE from "three";

/** In thinner weather than this the sky is not yet one flat colour, and a fogged house would still show against it. */
const PLAIN_SKY_M = 400;
/** Shaders bend trees and flags a little past their spheres. */
const SLACK_M = 2;
const NEAR_PLANE = 5;

let metres = Number.POSITIVE_INFINITY;
let shade: THREE.Frustum | null = null;
const _sphere = new THREE.Sphere();

/** How far the next picture shows anything, measured along the view, until `endSight`. The sun's shadows are drawn whole. */
export function limitSight(to: number): void {
  metres = to < PLAIN_SKY_M ? to + SLACK_M : Number.POSITIVE_INFINITY;
}

export function shadeWhole(sun: THREE.DirectionalLight): void {
  shade = sun.shadow.getFrustum();
}

/** Metres along the view that are worth drawing in this material. */
export const sightIn = (m: THREE.Material): number => (takesFog(m) ? metres : Number.POSITIVE_INFINITY);

export function endSight(): void {
  metres = Number.POSITIVE_INFINITY;
}

type Drawn = THREE.Mesh | THREE.Points | THREE.Line;

/** Only what takes the colour of the fog is lost in it: a marker or a rocket shines through. */
const takesFog = (m: THREE.Material): boolean => (m as THREE.MeshBasicMaterial).fog === true && (!m.transparent || m.blending === THREE.NormalBlending);

export function lostInFog(o: Drawn, view: THREE.Frustum, sight: number): boolean {
  const m = o.material;
  if (Array.isArray(m) ? !m.every(takesFog) : !takesFog(m)) return false;
  const own = (o as THREE.InstancedMesh).boundingSphere ?? o.geometry.boundingSphere;
  if (!own) return false;
  _sphere.copy(own).applyMatrix4(o.matrixWorld);
  return view.planes[NEAR_PLANE].distanceToSphere(_sphere) > sight;
}

/** Has three leave out of the picture what the fog has closed over, as it does with what stands outside the view. */
export function installSight(): void {
  for (const kind of [THREE.Mesh, THREE.Points, THREE.Line]) {
    const inView = kind.prototype.intersectsFrustum;
    kind.prototype.intersectsFrustum = function (this: Drawn, frustum) {
      if (!inView.call(this, frustum)) return false;
      return metres === Number.POSITIVE_INFINITY || frustum === shade || !lostInFog(this, frustum as THREE.Frustum, metres);
    };
  }
}
