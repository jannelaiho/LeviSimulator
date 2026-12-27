import type { AnimatedPose, BlendPose, Pose } from "./rig";

/** Moves every number of `a` the share `w` of the way to `b`. Written out field by field for the same reason as `copyPose`. */
export function mixPose(a: Pose, b: Readonly<Pose>, w: number): Pose {
  const to = a as BlendPose;
  const from = b as Readonly<BlendPose>;
  to.rootPitch += (from.rootPitch - to.rootPitch) * w;
  to.rootRoll += (from.rootRoll - to.rootRoll) * w;
  to.rootY += (from.rootY - to.rootY) * w;
  to.rootYaw += (from.rootYaw - to.rootYaw) * w;
  to.rootX += (from.rootX - to.rootX) * w;
  to.rootZ += (from.rootZ - to.rootZ) * w;
  to.crouch += (from.crouch - to.crouch) * w;
  to.pelvisYaw += (from.pelvisYaw - to.pelvisYaw) * w;
  to.torsoPitch += (from.torsoPitch - to.torsoPitch) * w;
  to.torsoRoll += (from.torsoRoll - to.torsoRoll) * w;
  to.torsoYaw += (from.torsoYaw - to.torsoYaw) * w;
  to.headPitch += (from.headPitch - to.headPitch) * w;
  to.headYaw += (from.headYaw - to.headYaw) * w;
  to.hipL += (from.hipL - to.hipL) * w;
  to.hipR += (from.hipR - to.hipR) * w;
  to.legOutL += (from.legOutL - to.legOutL) * w;
  to.legOutR += (from.legOutR - to.legOutR) * w;
  to.kneeL += (from.kneeL - to.kneeL) * w;
  to.kneeR += (from.kneeR - to.kneeR) * w;
  to.footPitch += (from.footPitch - to.footPitch) * w;
  to.footRoll += (from.footRoll - to.footRoll) * w;
  to.edge += (from.edge - to.edge) * w;
  to.stand += (from.stand - to.stand) * w;
  to.footL += (from.footL - to.footL) * w;
  to.footR += (from.footR - to.footR) * w;
  to.swingL += (from.swingL - to.swingL) * w;
  to.swingR += (from.swingR - to.swingR) * w;
  to.plantL += (from.plantL - to.plantL) * w;
  to.plantR += (from.plantR - to.plantR) * w;
  to.shL += (from.shL - to.shL) * w;
  to.shR += (from.shR - to.shR) * w;
  to.armOutL += (from.armOutL - to.armOutL) * w;
  to.armOutR += (from.armOutR - to.armOutR) * w;
  to.elbowL += (from.elbowL - to.elbowL) * w;
  to.elbowR += (from.elbowR - to.elbowR) * w;
  to.twistL += (from.twistL - to.twistL) * w;
  to.twistR += (from.twistR - to.twistR) * w;
  to.fistL += (from.fistL - to.fistL) * w;
  to.fistR += (from.fistR - to.fistR) * w;
  to.poleL += (from.poleL - to.poleL) * w;
  to.poleR += (from.poleR - to.poleR) * w;
  to.skiYawL += (from.skiYawL - to.skiYawL) * w;
  to.skiYawR += (from.skiYawR - to.skiYawR) * w;
  to.skis += (from.skis - to.skis) * w;
  to.expr += (from.expr - to.expr) * w;
  to.xcSkiL += (from.xcSkiL - to.xcSkiL) * w;
  to.xcSkiR += (from.xcSkiR - to.xcSkiR) * w;
  to.xcStand += (from.xcStand - to.xcStand) * w;
  to.underRoof += (from.underRoof - to.underRoof) * w;
  if (to.cig !== undefined && from.cig !== undefined) to.cig += (from.cig - to.cig) * w;
  if (to.cigPuff !== undefined && from.cigPuff !== undefined) to.cigPuff += (from.cigPuff - to.cigPuff) * w;
  if (to.held !== undefined && from.held !== undefined) to.held += (from.held - to.held) * w;
  if (to.heldTilt !== undefined && from.heldTilt !== undefined) to.heldTilt += (from.heldTilt - to.heldTilt) * w;
  if (to.steady !== undefined && from.steady !== undefined) to.steady += (from.steady - to.steady) * w;
  if (to.rest !== undefined && from.rest !== undefined) to.rest += (from.rest - to.rest) * w;
  if (to.restArms !== undefined && from.restArms !== undefined) to.restArms += (from.restArms - to.restArms) * w;
  return a;
}

const TURN = Math.PI * 2;
/** Cosine of half the turn, about 74 degrees, under which an arm counts as hardly moved. */
const HARDLY_MOVED = 0.8;

/**
 * Where an arm was asked to be last frame. `armOut` and `twist` of an arm that points straight ahead can leap by up to a
 * full turn while the arm hardly moves; `follow` gives how far the drawn angles must leap with them to go on the short way.
 */
class ArmTrack {
  private sh = Number.NaN;
  private out = Number.NaN;
  private twist = Number.NaN;
  leapOut = 0;
  leapTwist = 0;

  follow(sh: number, out: number, twist: number): void {
    const dOut = out - this.out;
    const dTwist = twist - this.twist;
    this.leapOut = this.leapTwist = 0;
    if (Math.abs(dOut) + Math.abs(dTwist) > Math.PI) this.leap(sh, dOut, dTwist);
    this.sh = sh;
    this.out = out;
    this.twist = twist;
  }

  private leap(sh: number, dOut: number, dTwist: number): void {
    if (Math.abs(this.halfTurn(sh, dOut, dTwist)) < HARDLY_MOVED) return;
    const out = Math.round(dOut / TURN) * TURN;
    let twist = Math.round(dTwist / TURN) * TURN;
    if (this.halfTurn(sh, dOut - out, dTwist - twist) < 0) twist += dTwist > twist ? TURN : -TURN;
    this.leapOut = out;
    this.leapTwist = twist;
  }

  /** Cosine of half the turn between the arm before and now; below 0 the angles go the long way round. */
  private halfTurn(sh: number, dOut: number, dTwist: number): number {
    return Math.cos(dOut / 2) * Math.cos((sh - this.sh) / 2) * Math.cos(dTwist / 2) - Math.sin(dOut / 2) * Math.sin((sh + this.sh) / 2) * Math.sin(dTwist / 2);
  }
}

/** What `easeBody` remembers of a body's target between frames, one for each body. */
export class ArmTracks {
  readonly left = new ArmTrack();
  readonly right = new ArmTrack();
}

/** Eases a player's drawn body the share `w` of the way to `target`; where a foot is in its step goes over as it is, and a cigarette is left alone. */
export function easeBody(body: Pose, target: Readonly<Pose>, w: number, { left, right }: ArmTracks): void {
  left.follow(target.shL, target.armOutL, target.twistL);
  right.follow(target.shR, target.armOutR, target.twistR);
  body.armOutL += left.leapOut;
  body.twistL += left.leapTwist;
  body.armOutR += right.leapOut;
  body.twistR += right.leapTwist;
  const drawn: AnimatedPose = body;
  const { cig, cigPuff } = drawn;
  mixPose(body, target, w);
  drawn.cig = cig;
  drawn.cigPuff = cigPuff;
  body.swingL = target.swingL;
  body.swingR = target.swingR;
  body.plantL = target.plantL;
  body.plantR = target.plantR;
}
