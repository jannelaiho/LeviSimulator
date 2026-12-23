import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import type { Look, Pose } from "../npc/rig";
import { hash01 } from "../npc/rng";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";
import { WITCHES } from "./rules";

const SCARVES = ["#b5342c", "#d9a23a", "#3f6f8f", "#7f4a78"].map((c) => new THREE.Color(c));
const SKIRTS = ["#4a4f6a", "#7a3b34", "#5c6b3f", "#8a6a3c"].map((c) => new THREE.Color(c));
const FEATHERS = ["#e86a9a", "#f2c230", "#6fb36a", "#f07f3c", "#f4efe4"];
const BROOM_BEARER = 1;
const POT_BEARER = 2;

function dyed(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

/** Tied under the chin, with the corner hanging down the back. The cheeks are lipstick, the freckles eyebrow pencil. */
function headscarf(): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(0.182, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.6).scale(1, 1.02, 1.08).rotateX(0.55).translate(0, 0.21, 0.012);
  const jaw = new THREE.TorusGeometry(0.152, 0.024, 5, 14, Math.PI).rotateZ(Math.PI).scale(1, 1.02, 1.6).rotateX(-0.12).translate(0, 0.2, -0.035);
  const corner = new THREE.ConeGeometry(0.17, 0.3, 4).rotateX(Math.PI).scale(1, 1, 0.3).translate(0, 0.03, 0.165);
  const knot = [-1, 1].map((k) => new THREE.ConeGeometry(0.03, 0.11, 4).rotateZ(k * 0.7).translate(k * 0.03, 0.015, -0.115));
  return mergeGeometries([cap, jaw, corner, ...knot].map((g) => dyed(g, "#ffffff")));
}

function facePaint(): THREE.BufferGeometry {
  const onFace = (g: THREE.BufferGeometry, x: number, y: number) => g.rotateY(Math.PI - x * 6).translate(x, y, -0.146 + Math.abs(x) * 0.3);
  const parts = [-1, 1].map((k) => dyed(onFace(new THREE.CircleGeometry(0.024, 9), k * 0.078, 0.118), "#d8483f"));
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1;
    parts.push(dyed(onFace(new THREE.CircleGeometry(0.005, 5), side * (0.032 + 0.03 * hash01(i, 1, 3)), 0.132 + 0.02 * hash01(i, 2, 3)), "#6b3a22"));
  }
  return mergeGeometries(parts);
}

function skirt(): THREE.BufferGeometry {
  const cut = [
    [0.17, 0.1],
    [0.25, -0.12],
    [0.31, -0.36],
    [0.33, -0.52],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const cloth = new THREE.LatheGeometry(cut.reverse(), 14);
  const p = cloth.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const fold = 1 + 0.06 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 7) * Math.min(1, Math.max(0, 0.1 - p.getY(i)) * 2);
    p.setX(i, p.getX(i) * fold);
    p.setZ(i, p.getZ(i) * fold);
  }
  cloth.computeVertexNormals();
  return dyed(cloth, "#ffffff");
}

const apron = () => dyed(new THREE.CylinderGeometry(0.268, 0.335, 0.34, 6, 1, true, Math.PI - 0.55, 1.1).translate(0, -0.27, 0), "#efe6d2");

/** Willow in bud, with the feathers and crepe paper every child has too much of. Held at the origin, pointing up. */
function twigs(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const long = 0.62 + 0.16 * hash01(i, 1, 5);
    const lean = 0.1 + 0.2 * hash01(i, 2, 5);
    const turn = (i / 6) * Math.PI * 2;
    const place = (g: THREE.BufferGeometry) => g.rotateX(lean).rotateY(turn);
    parts.push(dyed(place(new THREE.CylinderGeometry(0.006, 0.011, long, 4).translate(0, long / 2 - 0.1, 0)), "#7a5233"));
    for (let k = 0; k < 3; k++) {
      const up = long * (0.45 + 0.16 * k) - 0.02;
      const side = k % 2 ? 0.02 : -0.02;
      parts.push(dyed(place(new THREE.SphereGeometry(0.019, 5, 4).scale(1, 1.6, 1).translate(side, up, 0)), "#dcd8cc"));
    }
    const plume = new THREE.ConeGeometry(0.045, 0.17, 5).scale(1, 1, 0.35).translate(0, long - 0.09, 0);
    parts.push(dyed(place(plume), FEATHERS[i % FEATHERS.length]));
  }
  parts.push(dyed(new THREE.CylinderGeometry(0.035, 0.03, 0.05, 7).translate(0, 0.05, 0), "#e86a9a"));
  return mergeGeometries(parts);
}

/** Longer than its owner. It stands on the ground: `y` runs up from there. */
function broom(): THREE.BufferGeometry {
  return mergeGeometries([
    dyed(new THREE.CylinderGeometry(0.014, 0.016, 1.5, 6).translate(0, 0.95, 0), "#8b6a44"),
    dyed(new THREE.ConeGeometry(0.13, 0.42, 9).translate(0, 0.21, 0), "#6a4a2c"),
    dyed(new THREE.CylinderGeometry(0.045, 0.06, 0.05, 8).translate(0, 0.4, 0), "#b5342c"),
  ]);
}

/** The copper pot every Finnish grandmother keeps for show. Hung by the handle from the origin. */
function pot(): THREE.BufferGeometry {
  const copper = "#b8683a";
  return mergeGeometries([
    dyed(new THREE.TorusGeometry(0.075, 0.009, 4, 10, Math.PI).translate(0, -0.085, 0), "#3a2a20"),
    dyed(new THREE.CylinderGeometry(0.062, 0.1, 0.15, 10).translate(0, -0.17, 0), copper),
    dyed(new THREE.ConeGeometry(0.065, 0.045, 10).translate(0, -0.075, 0), "#c98050"),
    dyed(new THREE.CylinderGeometry(0.012, 0.024, 0.12, 6).rotateZ(-0.8).translate(0.115, -0.14, 0), copper),
  ]);
}

const BODY = newBodyFrame();
const ARM = newArmFrame();
const _m = new THREE.Matrix4();
const _at = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** What the children wear and carry, laid over figures that something else has drawn. */
export class WitchGear {
  readonly group = new THREE.Group();
  readonly glow = { value: 0 };
  private readonly mat: THREE.MeshLambertMaterial;
  private readonly scarf;
  private readonly paint;
  private readonly skirt;
  private readonly apron;
  private readonly twigs;
  private readonly broom;
  private readonly pot;
  private readonly all: THREE.InstancedMesh[] = [];

  constructor() {
    this.group.name = "easter-witches";
    const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    cloth.onBeforeCompile = (sh) => {
      sh.uniforms.uWitchGlow = this.glow;
      sh.fragmentShader = `uniform float uWitchGlow;\n${sh.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uWitchGlow;",
      )}`;
    };
    this.mat = artMaterial("things", cloth);
    this.scarf = this.mesh(headscarf(), WITCHES);
    this.paint = this.mesh(facePaint(), WITCHES);
    this.skirt = this.mesh(skirt(), WITCHES);
    this.apron = this.mesh(apron(), WITCHES);
    this.twigs = this.mesh(twigs(), WITCHES);
    this.broom = this.mesh(broom(), 1);
    this.pot = this.mesh(pot(), 1);
  }

  private mesh(geo: THREE.BufferGeometry, cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, this.mat, cap);
    m.count = 0;
    m.visible = false;
    m.castShadow = true;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(m);
    this.all.push(m);
    return m;
  }

  begin(): void {
    for (const m of this.all) m.count = 0;
  }

  put(i: number, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    const motion = placeFigure(BODY, x, y, z, yaw, pose, look);
    this.add(this.scarf, BODY.head, SCARVES[i]);
    this.add(this.paint, BODY.head);
    this.add(this.skirt, BODY.pelvis, SKIRTS[i]);
    this.add(this.apron, BODY.pelvis);
    placeArm(ARM, BODY.torso, motion.pose, false, look.bulk, motion);
    this.hold(this.twigs, yaw + i, look.scale * 1.15);
    if (i === BROOM_BEARER || i === POT_BEARER) {
      placeArm(ARM, BODY.torso, motion.pose, true, look.bulk, motion);
      if (i === POT_BEARER) this.hold(this.pot, yaw, look.scale * 1.25);
      else {
        _at
          .set(0, -FARM - 0.03, 0)
          .applyMatrix4(ARM.fore)
          .setY(y);
        this.add(this.broom, _m.compose(_at, _turn.setFromAxisAngle(UP, yaw), _size.setScalar(1)));
      }
    }
  }

  private hold(mesh: THREE.InstancedMesh, yaw: number, scale: number): void {
    _at.set(0, -FARM - 0.03, 0).applyMatrix4(ARM.fore);
    this.add(mesh, _m.compose(_at, _turn.setFromAxisAngle(UP, yaw), _size.setScalar(scale)));
  }

  private add(mesh: THREE.InstancedMesh, at: THREE.Matrix4, tint: THREE.Color | null = null): void {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    if (tint) mesh.setColorAt(mesh.count, tint);
    mesh.setMatrixAt(mesh.count++, at);
  }

  end(): void {
    for (const m of this.all) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of this.all) {
      m.geometry.dispose();
      m.dispose();
    }
    this.mat.dispose();
    this.group.removeFromParent();
  }
}
