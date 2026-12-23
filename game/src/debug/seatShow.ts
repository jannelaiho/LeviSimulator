import * as THREE from "three";
import { makeVehicleModel, setModelSnow } from "../drive/models";
import { buildHelicopter } from "../heli/model";
import { FLOOR_M, SEATS } from "../heli/seats";
import { carSeat } from "../net/remotes";
import { isSled, leanWith, sledSeat } from "../player/sledSeat";
import { castLook, type RoleName } from "../npc/body/cast";
import { seatedPose } from "../npc/anim";
import { shirtLook } from "../npc/shirt";
import { playerLook } from "../npc/look";
import { CharacterBatch, type Look, newPose } from "../npc/rig";
import { carRidePose, kickSledPose, sledRidePose } from "../player/ridePose";
import { benchPose, cabinRidePose } from "../player/sit";
import { RIDE_SEATS } from "../sim/vehicle";
import type { VehicleKind } from "../sim/driveTypes";
import { VEHICLE_SPECS } from "../sim/vehicleBase";
import { seatedCabin } from "../world/liftShapes";

const XRAY = new THREE.MeshBasicMaterial({ color: "#3060a0", wireframe: true, transparent: true, opacity: 0.18 });

/** Every seat of a vehicle taken, as a friend sees it: `/gallery.html?set=seats&kinds=van,gondola&who=pensioner,me&xray=1`. */
export function showSeats(scene: THREE.Scene, q: URLSearchParams): void {
  const kinds = (q.get("kinds") ?? "gondola,snowcat,van,heli").split(",");
  const colors = (q.get("colors") ?? "").split(",");
  const who = (q.get("who") ?? "me,pensioner").split(",");
  const gap = Number(q.get("gap")) || 5;
  const yaw = Number(q.get("yaw")) || 0;
  const scale = Number(q.get("scale")) || 1;
  const pitch = Number(q.get("pitch")) || 0;
  const roll = Number(q.get("roll")) || 0;
  const batch = new CharacterBatch(kinds.length * 4, "gallery-seats");
  const at = { x: 0, y: 0, z: 0 };
  let n = 0;
  const next = (): Look => {
    const name = who[n++ % who.length];
    const look: Look = { ...playerLook(), scale, seed: 0.61 + n * 0.07 };
    if (name === "shirt") return shirtLook(look);
    if (name === "helmet") return { ...look, hatType: 1 };
    return name === "me" ? look : castLook(look, "street", name as RoleName);
  };
  batch.begin();
  kinds.forEach((kind, i) => {
    const x = (i - (kinds.length - 1) / 2) * gap;
    const pose = newPose();
    let root: THREE.Object3D;
    if (kind === "gondola") {
      root = seatedCabin();
      root.position.y = 1;
      const look = next();
      cabinRidePose(pose, 1, 0.9, look.scale);
      batch.add(x, 1, 0, yaw, pose, look, 0);
    } else if (kind === "heli") {
      root = buildHelicopter().group;
      for (const [sx, sz] of SEATS) {
        const look = next();
        benchPose(pose, 1, n, 0.45, look.scale);
        batch.add(x + sx * Math.cos(yaw) + sz * Math.sin(yaw), FLOOR_M, -sx * Math.sin(yaw) + sz * Math.cos(yaw), yaw, pose, look, 0);
      }
    } else {
      const model = makeVehicleModel(kind as VehicleKind, colors[i] || "#b02a2a");
      const k = kind as VehicleKind;
      if (model.beam) model.beam.visible = false;
      setModelSnow(model, 0, 0, false);
      root = model.root;
      const seatY = model.shape?.seatY;
      const car = {
        x,
        y: seatY === undefined ? 0 : seatY - 0.97,
        z: 0,
        yaw,
        pitch,
        roll,
        speed: 0,
        kind: k,
        seatZ: seatY === undefined ? undefined : model.shape?.seatZ,
      };
      RIDE_SEATS[k].forEach((_, seat) => {
        const look = next();
        if (k === "snowmobile") sledRidePose(pose, { role: seat, speed: 0, steer: 0, time: 1, scale: look.scale, bulk: look.bulk });
        else if (k === "kicksled" && seat === 0) kickSledPose(pose, 0, 1, look.scale, look.bulk);
        else if (k === "kicksled") {
          seatedPose(pose, 1, seat, false);
          pose.crouch = 0.5;
        } else carRidePose(pose, 1, seat, seat, look.scale, k, look.bulk);
        if (isSled(k)) {
          sledSeat(car, seat, at);
          leanWith(car, pose);
        } else {
          carSeat(car, seat, at);
          at.y += car.y + 0.25;
        }
        batch.add(at.x, at.y, at.z, yaw, pose, look, 0);
      });
      if (isSled(k)) root.rotation.set(pitch, 0, roll, "YXZ");
      root.userData.spec = VEHICLE_SPECS[k];
    }
    root.position.x = x;
    root.rotation.y = yaw;
    if (q.has("xray"))
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = XRAY;
      });
    scene.add(root);
  });
  batch.end();
  scene.add(batch.group);
}
