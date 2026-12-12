/**
 * Photo goals: the phone camera notes what a snap caught (the northern lights, a blizzard, a bluebird day, a friend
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
      return momentsOf({ indoors: !!ctx.state().interior, aurora: weather.aurora, wxKind: weather.wxKind, wxK: weather.wxK, matesInFrame: NEAR }, OUT).slice();
    };
    ctx.onDispose(() => {
      phone.momentsInFrame = undefined;
    });
    ctx.debug("photogoals", { moments: () => phone.momentsInFrame?.() ?? [] });
  },
});
