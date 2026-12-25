import * as THREE from "three";
import { artOnSky, artScreen } from "../art/hooks";
import { STYLE_L } from "../render/style";
import { Heavens } from "../world/heavens";

export function lightStill(scene: THREE.Scene, sunZ: number): THREE.DirectionalLight {
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6a6f88, 1.5));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.set(-3, 4, sunZ);
  scene.add(sun);
  return sun;
}

export function addSnow(scene: THREE.Scene): void {
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#f4f6f8" })));
}

/** One picture through the art style's own screen pass, or plainly without one. */
export function renderStill(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  sun: THREE.DirectionalLight,
  { width, height, night = 0, hour = 12, outdoor = true }: { width: number; height: number; night?: number; hour?: number; outdoor?: boolean },
): void {
  const screen = artScreen();
  if (!screen) return renderer.render(scene, camera);
  const day = {
    twilight: 0,
    sunDeg: 20,
    sun: 1 - night,
    sunClear: 1,
    cloud: 0,
    snow: 0,
    aurora: 0,
    wind: 0,
    blizzard: 0,
    haze: new Float32Array(4),
    uniforms: {},
    stars: {},
    heavens: new Heavens(),
    hemi: new THREE.HemisphereLight(),
    light: sun,
    fog: new THREE.Fog(0),
    group: new THREE.Group(),
  };
  artOnSky()?.({ hours: hour, ...day });
  camera.updateMatrixWorld();
  screen.setSize(width, height, 4);
  const none = new Float32Array(4);
  screen.render(renderer, {
    scene,
    camera,
    outdoor,
    night,
    time: 1,
    dt: 0,
    focus: new THREE.Vector3(),
    lightSteps: STYLE_L,
    rim: none,
    bloom: null,
    picture: null,
  });
}
