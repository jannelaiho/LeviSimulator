import * as THREE from "three";
import type { AppContext } from "../features/context";
import { BOARD_STANCE_YAW, boardPose, skiPose } from "../npc/anim";
import { CharacterBatch, newPose, resetPose } from "../npc/rig";
import { F_BOARD, F_PLOUGH, F_TUCK } from "./model";

const GHOST_OPACITY = 0.7;
const GHOST_TINT = "#2fb4e0";

// what the player's own avatar leans by (src/player/avatar.ts), so the ghost does not lean harder than the run did
export const leanOf = (p: { steer: number; speed: number }): number => p.steer * Math.min(1, p.speed / 12) * 0.6;

export const flagsOf = (board: boolean, p: { tuck: boolean; plough: boolean }): number =>
  (p.tuck ? F_TUCK : 0) | (p.plough ? F_PLOUGH : 0) | (board ? F_BOARD : 0);

export class GhostBodies {
  private readonly batch: CharacterBatch;
  private readonly root = new THREE.Group();
  private readonly pose = newPose();
  private readonly look: AppContext["avatar"]["look"];
  private n = 0;

  constructor(
    private readonly ctx: AppContext,
    max: number,
    name = "ghost",
  ) {
    this.batch = new CharacterBatch(max, "ghost");
    this.batch.group.visible = false;
    this.batch.group.userData.noShadow = true;
    this.root.name = name;
    this.root.add(this.batch.group);
    ctx.scene.add(this.root);
    this.batch.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      // only the body parts: the blob shadow keeps its own blending and draw order
      if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        m.transparent = true;
        m.opacity = GHOST_OPACITY;
        m.depthWrite = true;
      }
    });
    // frosted over, so the ghost reads at a distance whatever the player wears
    const ice = new THREE.Color(GHOST_TINT);
    this.look = { ...ctx.avatar.look, jacket: ice, pants: ice, hat: ice, glove: ice, boot: ice, scarf: ice, skin: ice, gear: ice, accent: ice, hair: ice };
  }

  show(on: boolean): void {
    this.batch.group.visible = on;
  }

  begin(): void {
    this.n = 0;
    this.batch.begin();
  }

  add(g: readonly number[], clock: number): void {
    const { world } = this.ctx;
    const { pose, root } = this;
    const y = world.heightAt(g[0], g[1]);
    if (!this.n++) root.position.set(g[0], y, g[1]);
    const bd = (g[4] & F_BOARD) !== 0;
    const sin = Math.sin(g[2]);
    const cos = Math.cos(g[2]);
    resetPose(pose);
    const pitch = Math.atan2(world.heightAt(g[0] - sin, g[1] - cos) - world.heightAt(g[0] + sin, g[1] + cos), 2);
    if (bd) boardPose(pose, g[5], pitch, clock, 0.3);
    else skiPose(pose, -g[5], (g[4] & F_TUCK) !== 0 ? 1 : 0, (g[4] & F_PLOUGH) !== 0 ? 1 : 0, pitch, clock, 0.3);
    this.batch.add(g[0] - root.position.x, y - root.position.y, g[1] - root.position.z, g[2] + (bd ? BOARD_STANCE_YAW : 0), pose, this.look, 0);
  }

  end(): void {
    this.batch.end();
    this.batch.group.visible = this.n > 0;
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
