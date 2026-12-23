import * as THREE from "three";
import { artMaterial } from "../art/hooks";

const CAP = 96;
const MARGIN = 0.5;
const LIFT = 0.05;

function shadeMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    fog: true,
    vertexShader: `varying vec2 vP;
varying vec2 vHalf;
varying float vA;
uniform float fogNear;
uniform float fogFar;
void main() {
  vHalf = vec2( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );
  vP = position.xz * vHalf;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  vA = smoothstep( 90.0, 50.0, -mv.z ) * ( 1.0 - smoothstep( fogNear, fogFar, -mv.z ) );
  mv.xyz += normalize( -mv.xyz ) * 0.1;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `varying vec2 vP;
varying vec2 vHalf;
varying float vA;
void main() {
  vec2 q = max( abs( vP ) - vHalf + 0.8, 0.0 );
  float a = 1.0 - smoothstep( 0.0, 0.8, length( q ) );
  gl_FragColor = vec4( 0.01, 0.015, 0.03, a * vA * 0.8 );
}`,
    transparent: true,
    depthWrite: false,
  });
  artMaterial("footShadows", m);
  return m;
}

const GEOMETRY = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const MATERIAL = shadeMaterial();
const LOCAL = new THREE.Matrix4();
const PLACED = new THREE.Matrix4();

/** The dark under a vehicle: without it cars hang over the road whenever the sun throws no shadow, which is most of the winter. */
export class GroundShade {
  readonly mesh = new THREE.InstancedMesh(GEOMETRY, MATERIAL, CAP);
  private n = 0;
  constructor() {
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    this.mesh.name = "groundShade";
  }
  /** `up` is how far the ground lies above the vehicle's own floor level, for one that has sunk into snow. */
  add(at: THREE.Matrix4, length: number, width: number, up = 0): void {
    if (this.n >= CAP) return;
    LOCAL.makeScale(width / 2 + MARGIN, 1, length / 2 + MARGIN).setPosition(0, LIFT + up, 0);
    this.mesh.setMatrixAt(this.n++, PLACED.multiplyMatrices(at, LOCAL));
  }
  show(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  restart(): void {
    this.n = 0;
  }
  flush(): void {
    this.show();
    this.restart();
  }
}
export const groundShade = new GroundShade();
