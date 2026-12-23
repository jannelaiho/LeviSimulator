import * as THREE from "three";

/** What the next picture and its shadow map can show. Take it when the camera and the sun stand where they will be drawn from. */
export class DrawnViews {
  readonly picture = new THREE.Frustum();
  readonly eye = new THREE.Vector3();
  readonly pictureMatrix = new THREE.Matrix4();
  /** What the shadow map holds or is about to. Null without shadows. */
  shade: THREE.Frustum | null = null;
  readonly shadeMatrix = new THREE.Matrix4();

  take(camera: THREE.Camera, sun: THREE.DirectionalLight): this {
    camera.updateMatrixWorld();
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.pictureMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.picture.setFromProjectionMatrix(this.pictureMatrix);
    const { shadow } = sun;
    if (!sun.castShadow) this.shade = null;
    // moved without being drawn again, the shadow would lie beside its map
    if (!sun.castShadow || !(shadow.autoUpdate || shadow.needsUpdate)) return this;
    sun.updateMatrixWorld();
    shadow.updateMatrices(sun);
    this.shade = shadow.getFrustum();
    this.shadeMatrix.copy(shadow.matrix);
    return this;
  }
}
