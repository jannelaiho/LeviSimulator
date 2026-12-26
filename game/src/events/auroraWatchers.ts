import * as THREE from "three";
import { hash01 } from "../npc/rng";
import type { Happening } from "./schedule";
import type { Stage } from "./stage";

/** People who stand on the roads near the player and look up, and who appear only where nobody looks. */
export class AuroraWatchers {
  private auroraCells = new Map<string, number[]>();
  private auroraLive = new Set<string>();
  private popFr = new THREE.Frustum();
  private popM = new THREE.Matrix4();
  private popS = new THREE.Sphere();

  constructor(private readonly stage: Stage) {}

  show(h: Happening, px: number, pz: number, camera: THREE.Camera): void {
    const w = this.stage.world,
      C = 60;
    camera.updateMatrixWorld();
    this.popM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.popFr.setFromProjectionMatrix(this.popM);
    const cp = this.stage.camPos;
    const hidden = (x: number, z: number): boolean => {
      if (Math.hypot(x - cp.x, z - cp.z) > 390) return true;
      this.popS.center.set(x, w.heightAt(x, z) + 1, z);
      this.popS.radius = 4;
      return !this.popFr.intersectsSphere(this.popS);
    };
    const spotsOf = (ci: number, cj: number): number[] => {
      const key = `${ci}:${cj}`;
      let sp = this.auroraCells.get(key);
      if (!sp) {
        if (this.auroraCells.size > 400) this.auroraCells.clear();
        sp = [];
        const cx = ci * C,
          cz = cj * C,
          a0 = hash01(ci, cj, 17) * 6.28;
        for (let k = 0; k < 30 && sp.length < 8; k++) {
          const a = a0 + k * 2.4,
            r = 4 + (k % 6) * 4.5;
          const x = cx + Math.cos(a) * r,
            z = cz + Math.sin(a) * r;
          if (w.isOnRoad(x, z)) sp.push(x, z);
        }
        this.auroraCells.set(key, sp);
      }
      return sp;
    };
    const ci0 = Math.round(px / C),
      cj0 = Math.round(pz / C);
    for (const key of this.auroraLive) {
      const [ci, cj] = key.split(":").map(Number);
      if (Math.hypot(ci * C - px, cj * C - pz) > 170) this.auroraLive.delete(key);
    }
    let chantAt: number[] | null = null,
      chantD = Infinity,
      chantKey = "";
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++) {
        const ci = ci0 + di,
          cj = cj0 + dj,
          key = `${ci}:${cj}`;
        const d = Math.hypot(ci * C - px, cj * C - pz);
        const sp = spotsOf(ci, cj);
        if (!sp.length) continue;
        if (!this.auroraLive.has(key)) {
          if (d > 110) continue;
          let ok = true;
          for (let i = 0; i < sp.length && ok; i += 2) ok = hidden(sp[i], sp[i + 1]);
          if (!ok) continue;
          this.auroraLive.add(key);
        }
        if (d < chantD) (chantD = d), (chantAt = sp), (chantKey = key);
      }
    for (const key of this.auroraLive) {
      const [ci, cj] = key.split(":").map(Number);
      const sp = spotsOf(ci, cj);
      for (let i = 0; i < sp.length; i += 2) {
        const x = sp[i],
          z = sp[i + 1];
        const a = this.stage.actors.get(`${h.id}:w${key}:${i}`, i % 6 ? "street" : "local", "tourist");
        this.stage.actors.set(a, x, w.heightAt(x, z), z, 0 + Math.sin(a.seed) * 0.5, i % 4 ? "point" : "phone");
      }
    }
    if (chantAt)
      this.stage.chant(
        `${h.id}:${chantKey}`,
        ["Revontulet!!", "Look, it's dancing!", "My phone can't see it", "Don't whistle at them, they'll take you!", "Wow…"],
        chantAt[0],
        w.heightAt(chantAt[0], chantAt[1]) + 2.2,
        chantAt[1],
        6,
      );
  }
}
