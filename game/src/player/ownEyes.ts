import * as THREE from "three";
import { calmMotion } from "../comfort/motion";
import { isHeliPassenger } from "../heli/seats";
import type { HappState } from "../events/rules";
import type { FeatureHost } from "../features/host";
import type { SimState } from "../sim";
import type { ChoiceWheel } from "../ui/choiceWheel";
import type { Avatar } from "./avatar";
import { CLOSEST, type CameraRig } from "./cameraRig";
import type { Phone } from "./phone";

/** seconds the wheel has to rest at the closest zoom, so that a long scroll in stops behind the player */
const REST = 0.2;
const NEAR = 0.1;
const NEAR_OUTSIDE = 0.3;
/** the camera's pitch behind the player at which the eyes look level */
const LEVEL_PITCH = 0.3;
const LOOK = 1.3;
/** metres: a neck that bends down carries the eyes forward, past the coat */
const NECK_REACH = 0.22;
/** radians: a skier looks down the hill, at the snow the tips are coming to */
const SKI_GAZE = 0.18;
const ALONG_SLOPE = 0.6;
const GAZE_RATE = 1.5;
const NECK = 1;
const TURN_RATE = 8;
/** a second: a running head bobs 17 cm, and a view from it only a quarter of that */
const HEAD_RATE = 5;
const HEAD_RATE_CALM = 1.5;
const FAR_JUMP = 1.5;

const eye = new THREE.Vector3();
const turn = new THREE.Euler();

export function cameraTaken(scene: boolean, phone: Pick<Phone, "selfie">, host: Pick<FeatureHost, "get">, choice: Pick<ChoiceWheel, "isOpen">): boolean {
  return (
    scene ||
    phone.selfie ||
    !!host.get("ride").riding ||
    host.get("tours").riding ||
    !!host.get("heliFly").flight ||
    !!host.get("join").busy ||
    !!host.get("minigames").current ||
    choice.isOpen ||
    host.get("events").karaoke.active
  );
}

/** Falls, tricks, fights and whatever else has taken the camera are seen from outside. */
export function eyesFit(s: SimState & { happenings?: HappState }, rig: Pick<CameraRig, "aim" | "focus" | "autoFollow">, busy: boolean): boolean {
  const p = s.player;
  if (busy || s.interior || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "lift")) return false;
  if (rig.aim > 0 || rig.focus || !rig.autoFollow) return false;
  if (isHeliPassenger(s) || s.happenings?.sled || s.ice?.swim) return false;
  if (p.butt || p.fall || p.trip || p.pee || p.clm) return false;
  if (p.trick && Math.abs(p.trick.flip) + Math.abs(p.trick.spin) > 0.3) return false;
  return !s.brawl || (s.brawl.heat <= 0 && s.brawl.downT <= 0);
}

export class OwnEyes {
  chosen = false;
  on = false;
  private fits = false;
  private rest = 0;
  private readonly head = new THREE.Vector3();
  private fresh = true;
  private gaze = 0;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly rig: CameraRig,
  ) {}

  zoom(mouse: { wheel: number }, dt: number): void {
    const rested = this.rest >= REST;
    this.rest = mouse.wheel === 0 ? this.rest + dt : 0;
    if (!this.fits || mouse.wheel === 0) return;
    if (this.chosen) {
      this.chosen = mouse.wheel < 0;
      mouse.wheel = 0;
    } else if (mouse.wheel < 0 && rested && this.rig.dist <= CLOSEST + 0.01) this.chosen = true;
  }

  step(fits: boolean): void {
    this.fits = fits;
    this.rig.free = fits;
    const on = this.chosen && fits;
    if (on && !this.on) this.fresh = true;
    this.on = on;
    this.rig.ownEyes = on;
  }

  /** Standing still, the body turns after a look over the shoulder. */
  turnBody(s: SimState, dt: number): void {
    const p = s.player;
    if (!this.on || p.mode !== "walk" || p.bench || p.speed > 0.3) return;
    const d = Math.atan2(Math.sin(this.rig.yaw - p.yaw), Math.cos(this.rig.yaw - p.yaw));
    const over = Math.abs(d) - NECK;
    if (over > 0) p.yaw += Math.sign(d) * over * (1 - Math.exp(-TURN_RATE * dt));
  }

  /** `slope` is the angle of the snow ahead of a skier, uphill positive, and null for anybody else. */
  look(avatar: Avatar, slope: number | null, dt: number): void {
    if (!this.on) return;
    avatar.root.updateMatrixWorld();
    avatar.eyesAt(eye).sub(avatar.root.position);
    if (this.fresh || eye.distanceToSquared(this.head) > FAR_JUMP * FAR_JUMP) this.head.copy(eye);
    else this.head.lerp(eye, 1 - Math.exp(-(calmMotion() ? HEAD_RATE_CALM : HEAD_RATE) * dt));
    const gaze = slope === null ? 0 : SKI_GAZE - slope * ALONG_SLOPE;
    this.gaze += (gaze - this.gaze) * (this.fresh ? 1 : 1 - Math.exp(-GAZE_RATE * dt));
    this.fresh = false;
    const cam = this.camera;
    cam.position.copy(avatar.root.position).add(this.head);
    const down = (this.rig.pitch - this.rig.lookUp - LEVEL_PITCH) * LOOK + this.gaze;
    const bend = Math.max(0, Math.sin(down)) * NECK_REACH;
    cam.position.x -= Math.sin(this.rig.yaw) * bend;
    cam.position.z -= Math.cos(this.rig.yaw) * bend;
    cam.quaternion.setFromEuler(turn.set(-down, this.rig.yaw, this.rig.tipsy, "YXZ"));
  }
}

/** Your own arms are nearer than anything else the camera has to show. */
export function setNear(cam: THREE.PerspectiveCamera, fromEyes: boolean): void {
  const near = fromEyes ? NEAR : NEAR_OUTSIDE;
  if (cam.near === near) return;
  cam.near = near;
  cam.updateProjectionMatrix();
}
