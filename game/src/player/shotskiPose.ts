/**
 * (shotski) Shot ski poses (shared by the local avatar, remote players outdoors / indoors and the NPC
 * guests) and a tiny registry so the remote-player renderers can ask "is this player on a ski right now?"
 * without importing the whole glue (src/player/shotski.ts fills it every frame). No three.js.
 */
import { idlePose } from "../npc/anim";
import type { Pose } from "../npc/rig";
import { GO_T, SKI_AFTER, SKI_BEAT, SKI_READY, SKI_TIP_END } from "../sim/shotski";

/** Where a participant is in the round: phase + seconds in it, own outcome and press offset (s from "now"). */
export interface SkiPoseState {
  phase: "gather" | "count" | "after";
  t: number;
  /** 0 pending, 1 clean, 2 early, 3 late */
  out: number;
  /** when this participant tipped their head (s from "now"; early < 0, late > 0) */
  off: number;
  seed: number;
}

const sm = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** How far the ski itself is raised / tipped (0..1) at this point of the round (the group tips together). */
export function skiTip(phase: SkiPoseState["phase"], t: number): number {
  if (phase === "gather") return 0;
  if (phase === "after") return 0;
  return sm(GO_T - 0.25, GO_T + 0.12, t) * (1 - sm(SKI_TIP_END - 0.55, SKI_TIP_END, t));
}

/**
 * Both hands on the ski at chest height; at "now" the arms lift it to the mouth and the head goes back.
 * An early tipper throws the head back before the ski comes up, a late one after it has already tipped.
 */
export function shotSkiPose(p: Pose, s: SkiPoseState, time: number): Pose {
  idlePose(p, time, 0, s.seed);
  const grip = s.phase === "after" ? 1 - sm(0.6, 1.4, s.t) : 1;
  const lift = skiTip(s.phase, s.t);
  // grip: upper arms forward, forearms bent up so the hands meet the ski in front of the chest
  const sh = 0.62 + 0.75 * lift;
  const el = 1.25 + 0.5 * lift;
  p.shL = p.shL + (sh - p.shL) * grip;
  p.shR = p.shR + (sh - p.shR) * grip;
  p.elbowL = p.elbowL + (el - p.elbowL) * grip;
  p.elbowR = p.elbowR + (el - p.elbowR) * grip;
  p.armOutL = p.armOutL + (0.02 - p.armOutL) * grip;
  p.armOutR = p.armOutR + (0.02 - p.armOutR) * grip;
  p.twistL = 0.25 * grip;
  p.twistR = 0.25 * grip;
  p.cup = false;
  p.headPitch = 0.18 * grip; // eyes on the glass
  p.headYaw *= 0.3;
  if (s.phase === "count") {
    // own head tip: at "now" + offset (clean ≈ with the ski)
    const at = GO_T + (s.out === 1 ? 0 : s.off);
    const head = sm(at - 0.15, at + 0.15, s.t) * (1 - sm(at + 0.75, at + 1.1, s.t));
    p.headPitch = p.headPitch * (1 - head) - 0.7 * head;
    p.torsoPitch = -0.14 * head;
    p.crouch = Math.max(p.crouch, 0.02);
    if (s.t > SKI_READY && s.t < GO_T - 0.2) p.crouch += 0.015 * Math.max(0, Math.sin(((s.t - SKI_READY) * Math.PI * 2) / SKI_BEAT)); // nodding along to the count
  } else if (s.phase === "after") {
    const k = 1 - sm(SKI_AFTER - 0.8, SKI_AFTER, s.t);
    if (s.out === 1) {
      p.expr = 2;
      p.headPitch = -0.1 * k;
    } else if (s.out === 2) {
      p.expr = 1;
      p.torsoYaw = 0.25 * Math.sin(s.seed * 7) * k; // turns to the soaked neighbour
    } else if (s.out === 3) {
      p.expr = 1;
      p.headPitch = 0.35 * k; // looks down at the wet jacket
      p.torsoPitch = 0.12 * k;
    }
  }
  return p;
}

// ------------------------------------------------------------------ remote players (filled by the glue)

/** remote player id -> pose state, for this frame */
export const remoteSki = new Map<number, SkiPoseState>();

/** Called by src/net/remotes.ts and src/interiors/index.ts for remote players: true when posed. */
export function remoteSkiPose(id: number, p: Pose, time: number): boolean {
  const s = remoteSki.get(id);
  if (!s) return false;
  const skis = p.skis;
  shotSkiPose(p, s, time);
  p.skis = skis === 1 ? 1 : 0; // skis stay on the feet, poles go (both hands are on the ski)
  return true;
}
