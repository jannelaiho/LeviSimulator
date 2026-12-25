import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { World } from "../types";
import { meshSolidToWalkers } from "../world/walkerSolids";
import { box, merged, rod, tinted } from "./geo";
import { SLED_PRICE } from "./rules";
import type { SledSpot } from "./spot";

const HIDE_M = 90;
const BOUGHS = 20;
const TWIGS = 8;

/** One cut spruce branch lying flat: twigs in pairs off a stem along -z, shorter towards the tip. */
function bough(len: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < TWIGS; i++) {
    const t = i / TWIGS;
    const z = -len * t * 0.86,
      reach = 0.27 * (1 - t * 0.75) * (i % 2 ? 0.86 : 1);
    for (const s of [-1, 1]) {
      const root = [0, 0.045, z + 0.05],
        tip = [s * reach, 0, z - reach * 0.75],
        back = [0, 0.045, z - 0.11];
      pos.push(...root, ...(s > 0 ? [...tip, ...back] : [...back, ...tip]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Birch poles over spruce boughs, so the track does not freeze to the ground overnight. */
function bedGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < BOUGHS; i++) {
    const side = i % 2 ? 1 : -1;
    const g = bough(0.95 + ((i * 3) % 4) * 0.09);
    g.rotateY(side * (Math.PI / 2 + ((i * 5) % 7) * 0.13 - 0.4)).translate(side * -0.12, 0.03 + (i % 3) * 0.012, -1.4 + (i >> 1) * 0.31);
    parts.push(tinted(g, ["#27432e", "#355a35", "#1f3828"][i % 3]));
  }
  for (const z of [-1.0, -0.1, 0.85]) {
    parts.push(tinted(rod([-0.78, 0.1, z], [0.8, 0.1, z + 0.05], 0.055, 0.045, 7), "#d6d2c6"));
    for (const [x, w] of [
      [-0.45, 0.05],
      [0.1, 0.035],
      [0.52, 0.045],
    ])
      parts.push(tinted(rod([x, 0.1, z + 0.02], [x + w, 0.1, z + 0.022], 0.058, 0.057, 7), "#3b3733"));
  }
  return merged(parts);
}

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 320;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#b98f5e";
    g.fillRect(0, 0, 512, 320);
    g.strokeStyle = "rgba(90,58,28,0.35)";
    for (let i = 0; i < 9; i++) {
      g.lineWidth = 1 + (i % 3);
      g.beginPath();
      g.moveTo(0, 18 + i * 36);
      g.bezierCurveTo(150, 4 + i * 38, 330, 40 + i * 34, 512, 14 + i * 37);
      g.stroke();
    }
    g.fillStyle = "#2a1a10";
    g.textAlign = "center";
    g.font = "700 66px system-ui, sans-serif";
    g.fillText("KELKAN PAIKKA", 256, 100, 470);
    g.font = "44px system-ui, sans-serif";
    g.fillText("your sled here", 256, 172, 470);
    g.font = "700 78px system-ui, sans-serif";
    g.fillText(`€${SLED_PRICE}`, 256, 268, 470);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SledBed {
  private readonly root = new THREE.Group();
  private readonly geo = bedGeometry();
  private readonly mat = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true }));
  private readonly sign = new THREE.Group();
  private readonly signGeo = merged([
    tinted(rod([-0.2, -0.3, 0], [-0.2, 0.95, 0], 0.03, 0.028), "#8a7f70"),
    tinted(rod([0.2, -0.3, 0], [0.2, 0.95, 0], 0.03, 0.028), "#8a7f70"),
    tinted(box(0.78, 0.5, 0.025, 0, 0.8, 0.04), "#9a7448"),
  ]);
  private readonly board = new THREE.PlaneGeometry(0.76, 0.475).translate(0, 0.8, 0.055);
  private readonly boardMat = new THREE.MeshLambertMaterial({ map: signTexture() });

  constructor(
    scene: THREE.Scene,
    private readonly at: SledSpot,
    world: World,
  ) {
    const y = world.heightAt(at.x, at.z);
    const fx = -Math.sin(at.yaw),
      fz = -Math.cos(at.yaw);
    this.root.name = "sled-bed";
    this.root.position.set(at.x, y, at.z);
    const bed = new THREE.Mesh(this.geo, this.mat);
    bed.rotation.set(Math.atan2(world.heightAt(at.x + fx, at.z + fz) - world.heightAt(at.x - fx, at.z - fz), 2), at.yaw, 0, "YXZ");
    this.sign.add(new THREE.Mesh(this.signGeo, this.mat), new THREE.Mesh(this.board, this.boardMat));
    this.sign.rotation.y = at.yaw + Math.PI;
    this.sign.position.set(-fx * 1.2, world.heightAt(at.x - fx * 1.2, at.z - fz * 1.2) - y, -fz * 1.2);
    this.root.add(bed, this.sign);
    scene.add(this.root);
    meshSolidToWalkers(this.sign, (x, z) => world.heightAt(x, z));
    this.root.visible = false;
  }

  show(mine: boolean, forSale: boolean, px: number, pz: number): void {
    this.root.visible = mine && Math.hypot(px - this.at.x, pz - this.at.z) < HIDE_M;
    this.sign.visible = forSale;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of [this.geo, this.signGeo, this.board]) g.dispose();
    this.mat.dispose();
    this.boardMat.map?.dispose();
    this.boardMat.dispose();
  }
}
