import type * as THREE from "three";
import { carAt } from "../drive/carSeat";
import { makeVehicleModel, setModelSnow } from "../drive/models";
import { idlePose } from "../npc/anim";
import { castLook, type RoleName } from "../npc/body/cast";
import { playerLook } from "../npc/look";
import { CharacterBatch, type Look, newPose } from "../npc/rig";
import { ClimbIn } from "../player/climbIn";
import { ridePose } from "../player/ridePose";
import { onTilted } from "../player/vehicleSeat";
import { CLEAR_OF_DOOR, RIDE_SEATS, VEHICLE_SPECS } from "../sim/vehicle";
import type { VehicleKind } from "../sim/driveTypes";

const STEP_S = 1 / 60;

/** Somebody on the way through a car's door, one car for each moment: `/gallery.html?set=climb&kind=car&color=%23b02a2a&at=0.1,0.3,0.45,0.6,0.8&way=in&seat=0&yaw=1.2`. */
export function showClimb(scene: THREE.Scene, q: URLSearchParams): void {
  const kind = (q.get("kind") ?? "car") as VehicleKind;
  const color = q.get("color") ?? "#b02a2a";
  const times = (q.get("at") ?? "0.1,0.3,0.45,0.6,0.8").split(",").map(Number);
  const leaving = q.get("way") === "out";
  const seat = Number(q.get("seat")) || 0;
  const yaw = Number(q.get("yaw")) || 1.2;
  const gap = Number(q.get("gap")) || 5;
  const who = q.get("who") ?? "me";
  const look: Look = { ...(who === "me" ? playerLook() : castLook(playerLook(), "street", who as RoleName)), scale: Number(q.get("scale")) || 1, seed: 0.61 };
  const batch = new CharacterBatch(times.length + 1, "gallery-climb");
  batch.begin();
  times.forEach((until, i) => {
    const x = (i - (times.length - 1) / 2) * gap;
    const model = makeVehicleModel(kind, color);
    if (model.beam) model.beam.visible = false;
    setModelSnow(model, 0, 0, false);
    model.root.position.x = x;
    model.root.rotation.y = yaw;
    scene.add(model.root);
    const car = carAt(kind, color, { x, y: 0, z: 0, yaw });
    const right = Number(q.get("side")) || (seat % 2 ? 1 : -1);
    const ground = { ...car, y: 0 };
    const { wid } = VEHICLE_SPECS[kind];
    const seatZ = -RIDE_SEATS[kind][seat][1];
    const back = car.doors?.length && !car.doors[0].steps ? CLEAR_OF_DOOR : 0;
    const stand = {
      ...onTilted(ground, right * (wid / 2 + (leaving ? 0.7 : 1.2)), 0, leaving ? seatZ + back : seatZ + 0.8, { x: 0, y: 0, z: 0 }),
      yaw: leaving ? yaw : yaw - right * -1.2,
    };
    const climb = new ClimbIn();
    climb.start(car, car.doors, seat, stand, leaving, () => false);
    for (let t = 0; t < until - 1e-6; t += STEP_S) climb.step(STEP_S, car, 0, leaving ? stand : null);
    const pose = idlePose(newPose(), 1, 5, 0) ?? newPose();
    const sat = ridePose(newPose(), kind, seat, 1, 0.9, look.scale, look.bulk);
    let at = { ...stand };
    if (climb.active) model.doors?.swing(climb.door, climb.open);
    if (climb.moving) {
      climb.pose(pose, sat, look.scale);
      at = climb.place(car, leaving ? stand : null);
    } else if (!leaving) {
      Object.assign(pose, sat);
      climb.k = 1;
      climb.seat = seat;
      at = climb.place(car, null);
    }
    model.doors?.update(model.body, model.paint);
    batch.add(at.x, at.y, at.z, at.yaw, pose, look, 0);
  });
  batch.end();
  scene.add(batch.group);
}
