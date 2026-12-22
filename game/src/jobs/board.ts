import * as THREE from "three";

export class JobBoards {
  readonly signs: THREE.Group[] = [];
  private readonly post = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
  private readonly postMat = new THREE.MeshLambertMaterial({ color: "#3a2a1c" });
  private readonly face = new THREE.PlaneGeometry(1.1, 0.48);

  constructor(private readonly scene: THREE.Object3D) {}

  add(title: string, small: string, x: number, y: number, z: number, yaw: number): void {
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
      g.fillStyle = "#1d1a14";
      g.textAlign = "center";
      g.font = "700 44px system-ui, sans-serif";
      g.fillText(title, 256, 96, 470);
      g.font = "34px system-ui, sans-serif";
      g.fillText(small, 256, 160, 470);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const group = new THREE.Group();
    const p = new THREE.Mesh(this.post, this.postMat);
    p.position.y = 0.7;
    const b = new THREE.Mesh(this.face, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    b.position.set(0, 1.25, 0.07);
    group.add(p, b);
    group.name = "job-board";
    group.position.set(x, y, z);
    group.rotation.y = yaw;
    this.scene.add(group);
    this.signs.push(group);
  }

  dispose(): void {
    for (const s of this.signs) {
      s.removeFromParent();
      for (const c of s.children)
        if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshLambertMaterial && c.material.map) {
          c.material.map.dispose();
          c.material.dispose();
        }
    }
    this.post.dispose();
    this.postMat.dispose();
    this.face.dispose();
  }
}
