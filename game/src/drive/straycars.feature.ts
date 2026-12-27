import * as THREE from "three";
import { defineFeature } from "../features/context";
import { unseen } from "../npc/sight";
import { driveOf } from "../sim/vehicleBase";
import { propsRegistry } from "../world/propsRegistry";
import { collideThin } from "../world/thinSolids";
import { inTree } from "../world/trunks";
import { friendMaySee, LEFT_CAR, type StrayEyes, strayToClear } from "./strayCars";

const CHECK_S = 2;
const SEEN_M = 600;

export default defineFeature("straycars", {
  after: ["net", "leftcars", "impacts"],
  mount(ctx) {
    const { map } = ctx.get("net").remotes;
    const left = ctx.get("leftcars").others;
    const sight = { cam: ctx.camera.position, frustum: new THREE.Frustum() };
    const view = new THREE.Matrix4();
    const probe = new THREE.Vector3();
    const leftAt: StrayEyes["leftAt"] = (x, z, m, but) => {
      for (const c of left.values()) if (Math.hypot(c.x - x, c.z - z) < m && !but(LEFT_CAR, c.x, c.z)) return true;
      return false;
    };
    const eyes: StrayEyes = {
      hidden: (x, z) => unseen(sight, x, ctx.world.heightAt(x, z), z, SEEN_M),
      friendMaySee: (x, z, shared) => friendMaySee(map, x, z, shared),
      heardAt: (x, z, m, but) => leftAt(x, z, m, but) || !!ctx.get("impacts").crash.parked?.heardAt(x, z, m, but),
      leftAt,
      unreported: (propId) => !!ctx.get("impacts").crash.parked?.unreported(propId),
      restsAt: (propId) => ctx.get("impacts").crash.parked?.restsAt(propId) ?? null,
      solidAt: (x, z, r) =>
        ctx.world.collide(probe.set(x, ctx.world.heightAt(x, z), z), r) ||
        collideThin(probe.set(x, 0, z), r, r) ||
        inTree(probe.set(x, 0, z), r) ||
        !!ctx.world.placement?.boulderNear(x, z, r),
    };
    let wait = CHECK_S;
    ctx.onFrame("late", (f) => {
      wait -= f.dt;
      if (wait > 0 || f.paused) return;
      wait = CHECK_S;
      const place = ctx.world.placement;
      const props = propsRegistry.current;
      const homes = props?.takeables();
      if (!place || !props || !homes || f.state.interior) return;
      sight.frustum.setFromProjectionMatrix(view.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse));
      const d = driveOf(f.state);
      const cmd = strayToClear(d, f.state.player, homes, place, eyes, props.spareBays);
      if (!cmd) return;
      const parked = ctx.get("impacts").crash.parked;
      const v = cmd.home && d.vehicles.find((o) => o.id === cmd.id);
      if (!v || !parked || parked.restate(v)) ctx.drive.queueDrive(cmd);
    });
  },
});
