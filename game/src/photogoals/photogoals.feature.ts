/**
 * Photo goals: the phone camera notes what a snap caught (the northern lights, a blizzard, a bluebird day, a bear, a friend
 * in frame) for the Frostagram achievements and daily challenges. Reads the camera at the moment of the shot only.
 */
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { weather } from "../render/weather";
import { momentsOf, type Moment } from "./rules";

const FRUSTUM = new THREE.Frustum();
const PM = new THREE.Matrix4();
const SPH = new THREE.Sphere();
const NEAR: number[] = [];
const OUT: Moment[] = [];
const BEARS: number[] = [];

export default defineFeature("photogoals", {
  after: ["net", "phone"],
  mount(ctx) {
    const net = ctx.get("net");
    const phone = ctx.get("phone");
    const cam = ctx.camera;
    phone.momentsInFrame = () => {
      cam.updateMatrixWorld();
      PM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      FRUSTUM.setFromProjectionMatrix(PM);
      NEAR.length = 0;
      if (net.client.isOnline)
        for (const r of net.remotes.map.values()) {
          if (!r.visible) continue;
          SPH.center.copy(r.head);
          SPH.center.y -= 0.7;
          SPH.radius = 0.9;
          if (FRUSTUM.intersectsSphere(SPH)) NEAR.push(r.head.distanceTo(cam.position));
        }
      BEARS.length = 0;
      const bears = ctx.npcs.bears;
      for (const list of [bears.list, bears.mirrors])
        for (const b of list) {
          if (!b.active || b.state === "killed" || b.state === "down") continue;
          SPH.center.set(b.x, b.y + 1, b.z);
          SPH.radius = 1.4;
          if (FRUSTUM.intersectsSphere(SPH)) BEARS.push(SPH.center.distanceTo(cam.position));
        }
      return momentsOf(
        { indoors: !!ctx.state().interior, aurora: weather.aurora, wxKind: weather.wxKind, wxK: weather.wxK, matesInFrame: NEAR, bearsInFrame: BEARS },
        OUT,
      ).slice();
    };
    ctx.onDispose(() => {
      phone.momentsInFrame = undefined;
    });
    ctx.debug("photogoals", { moments: () => phone.momentsInFrame?.() ?? [] });
  },
});
