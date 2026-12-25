import { artMaterial } from "../art/hooks";
import * as THREE from "three";
import { boardGeometry, paintLines } from "../world/signFace";
import { meshSolidToWalkers } from "../world/walkerSolids";

export class JobBoards {
  readonly signs: THREE.Group[] = [];
  private readonly faces = new Map<string, THREE.MeshLambertMaterial>();
  private readonly post = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
  private readonly postMat = new THREE.MeshLambertMaterial({ color: "#3a2a1c" });
  private readonly face = boardGeometry(1.1, 0.48, 0.12);

  constructor(private readonly scene: THREE.Object3D) {}

  add(title: string, small: string, x: number, y: number, z: number, yaw: number): void {
    const group = new THREE.Group();
    const p = new THREE.Mesh(this.post, this.postMat);
    p.position.y = 0.7;
    const b = new THREE.Mesh(this.face, this.painted(title, small));
    b.position.y = 1.25;
    group.add(p, b);
    group.name = "job-board";
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    meshSolidToWalkers(group, () => y);
    this.signs.push(group);
  }

  private painted(title: string, small: string): THREE.MeshLambertMaterial {
    const key = `${title}\n${small}`;
    const had = this.faces.get(key);
    if (had) return had;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 224;
    const g = canvas.getContext("2d");
    if (g) {
      g.fillStyle = "#f3d23c";
      g.fillRect(0, 0, 512, 224);
      g.strokeStyle = "#1d1a14";
      g.lineWidth = 10;
      g.strokeRect(10, 10, 492, 204);
      const ink = "#1d1a14";
      paintLines(
        g,
        { x: 28, y: 22, w: 456, h: 180 },
        [
          { text: title, px: 50, color: ink, bold: true },
          { text: small, px: 36, color: ink },
        ],
        "system-ui, sans-serif",
      );
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = artMaterial("signs", new THREE.MeshLambertMaterial({ map: tex }));
    this.faces.set(key, mat);
    return mat;
  }

  dispose(): void {
    for (const s of this.signs) s.removeFromParent();
    for (const m of this.faces.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.post.dispose();
    this.postMat.dispose();
    this.face.dispose();
  }
}
