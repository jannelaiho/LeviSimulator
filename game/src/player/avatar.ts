/** Player model from primitives + pose animation. */
import * as THREE from "three";
import type { PlayerState, Stats } from "../sim";

function box(w: number, h: number, d: number, mat: THREE.Material, y = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.y = y;
  return m;
}

export class Avatar {
  readonly root = new THREE.Group();
  private rig = new THREE.Group(); // body, leans and bobs
  private torso: THREE.Mesh;
  private upper = new THREE.Group(); // torso + head + arms (tucks forward)
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private skis = new THREE.Group();
  private skiL: THREE.Mesh;
  private skiR: THREE.Mesh;
  private poleL: THREE.Mesh;
  private poleR: THREE.Mesh;
  private lean = 0;
  private tuckAmt = 0;

  constructor() {
    const jacket = new THREE.MeshStandardMaterial({ color: 0xff5a1f, emissive: 0x5a1a00, roughness: 0.7 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x23324f, emissive: 0x0a0f1a, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xf0c8a8, emissive: 0x3a2a20 });
    const beanie = new THREE.MeshStandardMaterial({ color: 0x1fd1c1, emissive: 0x06403a });
    const skiMat = new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0x4a3c00 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xdddddd });

    // Legs pivot at hips
    for (const [leg, x] of [[this.legL, -0.11], [this.legR, 0.11]] as const) {
      leg.position.set(x, 0.85, 0);
      const m = box(0.17, 0.85, 0.2, pants, -0.425);
      leg.add(m);
      const boot = box(0.2, 0.18, 0.32, skiMat, -0.82);
      boot.position.z = -0.04;
      leg.add(boot);
      this.rig.add(leg);
    }

    this.upper.position.y = 0.85;
    this.torso = box(0.46, 0.62, 0.3, jacket, 0.33);
    this.upper.add(this.torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), skin);
    head.position.y = 0.8;
    this.upper.add(head);
    const hat = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), beanie);
    hat.position.y = 0.83;
    hat.scale.y = 1.2;
    this.upper.add(hat);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x444444 }));
    pom.position.y = 1.02;
    this.upper.add(pom);
    const goggles = box(0.24, 0.07, 0.05, new THREE.MeshStandardMaterial({ color: 0xff2fae, emissive: 0x501030 }), 0.8);
    goggles.position.z = -0.13;
    this.upper.add(goggles);

    for (const [arm, x] of [[this.armL, -0.3], [this.armR, 0.3]] as const) {
      arm.position.set(x, 0.6, 0);
      arm.add(box(0.13, 0.6, 0.15, jacket, -0.28));
      this.upper.add(arm);
    }
    this.poleL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 5), poleMat);
    this.poleR = this.poleL.clone();
    this.poleL.position.set(0, -0.9, -0.1);
    this.poleR.position.set(0, -0.9, -0.1);
    this.armL.add(this.poleL);
    this.armR.add(this.poleR);
    this.rig.add(this.upper);

    this.skiL = box(0.09, 0.03, 1.7, skiMat);
    this.skiR = box(0.09, 0.03, 1.7, skiMat);
    this.skis.add(this.skiL, this.skiR);
    this.root.add(this.rig, this.skis);
  }

  /**
   * @param slopePitch pitch of the terrain along the facing direction (radians, + = uphill)
   */
  update(p: PlayerState, st: Stats, dt: number, slopePitch: number, time: number): void {
    const mode = p.mode;
    this.root.visible = mode !== "inside";
    this.root.rotation.y = p.yaw;
    const skiing = mode === "ski" || mode === "crashed" || (mode === "lift" && st.hasSkis);
    this.skis.visible = skiing;
    this.poleL.visible = this.poleR.visible = skiing;

    const drunk = st.intox / 100;
    const k = 1 - Math.exp(-8 * dt);
    const targetLean = mode === "ski" ? -p.steer * Math.min(1, p.speed / 12) * 0.55 : 0;
    this.lean += (targetLean - this.lean) * k;
    this.tuckAmt += ((mode === "ski" && p.tuck ? 1 : 0) - this.tuckAmt) * k;

    // defaults
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.upper.rotation.set(0, 0, 0);
    this.legL.rotation.set(0, 0, 0);
    this.legR.rotation.set(0, 0, 0);
    this.armL.rotation.set(0, 0, 0.12);
    this.armR.rotation.set(0, 0, -0.12);
    this.skiL.position.set(-0.13, 0.02, -0.1);
    this.skiR.position.set(0.13, 0.02, -0.1);
    this.skiL.rotation.set(0, 0, 0);
    this.skiR.rotation.set(0, 0, 0);
    this.skis.rotation.set(slopePitch, 0, 0);

    if (mode === "walk") {
      const s = Math.sin(p.walkPhase);
      const amp = Math.min(1, p.speed / 3) * 0.6;
      this.legL.rotation.x = s * amp;
      this.legR.rotation.x = -s * amp;
      this.armL.rotation.x = -s * amp * 0.8;
      this.armR.rotation.x = s * amp * 0.8;
      this.rig.position.y = Math.abs(Math.cos(p.walkPhase)) * 0.06 * amp;
      this.rig.rotation.z = drunk > 0.3 ? Math.sin(time * 1.3) * (drunk - 0.3) * 0.35 : 0;
    } else if (mode === "ski") {
      const crouch = 0.15 + this.tuckAmt * 0.3;
      this.rig.position.y = -crouch;
      this.legL.rotation.x = this.legR.rotation.x = 0.35 + this.tuckAmt * 0.4;
      this.upper.rotation.x = -0.25 - this.tuckAmt * 0.6;
      this.rig.rotation.z = this.lean;
      this.armL.rotation.x = this.armR.rotation.x = 0.5 + this.tuckAmt * 0.6;
      if (p.plough) {
        this.skiL.rotation.y = -0.28;
        this.skiR.rotation.y = 0.28;
        this.skiL.position.x = -0.3;
        this.skiR.position.x = 0.3;
      }
      if (!p.grounded) this.rig.rotation.x = Math.sin(time * 6) * 0.1; // flailing in the air
    } else if (mode === "crashed") {
      this.rig.rotation.x = -Math.PI / 2;
      this.rig.position.y = 0.2;
      this.armL.rotation.z = 1.4;
      this.armR.rotation.z = -1.4;
      // yard sale: skis scattered around
      this.skis.rotation.set(0, 0, 0);
      this.skiL.position.set(-1.6, 0.05, 1.2);
      this.skiL.rotation.set(0, 1.1, 0.3);
      this.skiR.position.set(1.3, 0.05, -2.1);
      this.skiR.rotation.set(0, -0.6, -0.2);
    } else if (mode === "lift") {
      // sitting on the chair
      this.legL.rotation.x = this.legR.rotation.x = 1.4;
      this.rig.position.y = 0.3;
      this.skis.position.set(0, 0.45, -0.8);
      return;
    }
    this.skis.position.set(0, 0, 0);
  }
}
