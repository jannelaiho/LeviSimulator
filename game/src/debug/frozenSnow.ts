import * as THREE from "three";
import type { AppContext } from "../features/context";
import { CarPuffs } from "../drive/puffs";
import { Roost } from "../fx/roost";
import { SkiSpray } from "../fx/skiSpray";
import { VehicleAir } from "../fx/vehicleAir";
import type { VehicleState } from "../sim/driveTypes";

const SNOW_STEPS = 45;
const SNOW_DT = 1 / 60;

/** A car at speed with spinning wheels, stopped in time: nothing moves these copies of the game's effects afterwards. */
export function frozenSnow(ctx: AppContext, x: number, z: number, yaw: number): THREE.Group {
  const group = new THREE.Group();
  const scene = new THREE.Scene();
  group.add(scene);
  const world = ctx.simWorld;
  const y = world.heightAt(x, z);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const speed = 9;
  const car = { kind: "car", name: "", color: "#b02a2a", x, y, z, yaw, vx: fx * speed, vz: fz * speed, speed, wspin: 4, drift: 0, sink: 0 } as VehicleState;
  const roost = new Roost(group);
  const puffs = new CarPuffs(group);
  const spray = new SkiSpray(scene, (px, pz) => world.heightAt(px, pz));
  const air = new VehicleAir();
  air.spray = spray;
  air.mount(scene);
  const wheel = new THREE.Vector3();
  // smoke is of a wreck at rest, so it stays over the hood
  const hood = new THREE.Vector3(x + fx * 1.6, y + 1.2, z + fz * 1.6);
  const height = ctx.renderer.domElement.height;
  const step = () => {
    spray.update(SNOW_DT, ctx.state(), ctx.camera, height);
    air.update(SNOW_DT, ctx.camera, height, false);
  };
  step();
  for (let i = 0; i < SNOW_STEPS; i++) {
    // the car drives up to where it stands, so what it threw lies behind it
    const back = speed * (SNOW_STEPS - 1 - i) * SNOW_DT;
    car.x = x - fx * back;
    car.z = z - fz * back;
    wheel.set(car.x - fx * 1.4, y + 0.3, car.z - fz * 1.4);
    roost.emit(car, SNOW_DT, world, false, false);
    if (i % 6 === 0) puffs.blownOff(wheel, car.vx, car.vz);
    if (i % 15 === 0) puffs.smoke(hood, 0x2a2b2e);
    air.run("car", car.x, y, car.z, yaw, 1, false, SNOW_DT);
    air.run("snowmobile", car.x, y, car.z, yaw, speed, true, SNOW_DT);
    air.run("bus", car.x, y, car.z, yaw, speed, false, SNOW_DT);
    roost.update(SNOW_DT);
    puffs.update(SNOW_DT);
    step();
  }
  return group;
}
