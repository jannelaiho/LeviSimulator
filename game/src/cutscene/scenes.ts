/**
 * The cutscenes as data: the first meetings with Jonna and Pirjo, and the finales of their arcs. Ids are saved in the
 * character's seen list, so append new scenes and never rename one. The player stands a pace or two in front of the
 * giver when a scene starts (see script.ts for the frame the offsets are in).
 */
import type { CastSpot, Scene } from "./script";

const JUDGES: readonly CastSpot[] = [
  { key: "judge-a", outfit: "street", role: "local", at: "giver", off: [-1.7, 0.4], face: "giver" },
  { key: "judge-b", outfit: "street", role: "local", at: "giver", off: [1.8, 0.2], face: "giver" },
  { key: "judge-c", outfit: "street", role: "local", at: "giver", off: [-0.9, -1.5], face: "player" },
];

const PUPILS: readonly CastSpot[] = [
  { key: "pupil-a", outfit: "ski", role: "tourist", at: "giver", off: [-1.6, -0.8], face: "player" },
  { key: "pupil-b", outfit: "ski", role: "tourist", at: "giver", off: [-2.6, -1.4], face: "player" },
  { key: "pupil-c", outfit: "ski", role: "tourist", at: "giver", off: [1.7, -0.9], face: "player" },
  { key: "pupil-d", outfit: "ski", role: "tourist", at: "giver", off: [2.7, -1.5], face: "player" },
];

export const SCENES: readonly Scene[] = [
  {
    id: "bartender_meet",
    giver: "bartender",
    kind: "meet",
    shots: [
      {
        s: 3.2,
        from: { at: "giver", eye: [3.6, 1.6, 1.6], look: [0, 1.45, 1.1] },
        to: { at: "giver", eye: [3.0, 1.6, 1.3], look: [0, 1.45, 1.0] },
        say: { who: "giver", text: "A new face. Finally, someone who hasn't heard my stories." },
        act: "wave",
      },
      {
        s: 3.2,
        from: { at: "player", eye: [0.85, 1.9, 1.7], look: [0, 1.55, -2.2], fov: 45 },
        to: { at: "player", eye: [0.8, 1.88, 1.4], look: [0, 1.55, -2.2], fov: 42 },
        say: { who: "giver", text: "I'm Jonna. Best bar in Sirkka, whatever the club next door says." },
        act: "idle",
      },
      {
        s: 2.4,
        from: { at: "giver", eye: [-2.4, 2.0, 4.2], look: [0, 1.3, 0.8] },
        to: { at: "giver", eye: [-2.9, 2.3, 4.9], look: [0, 1.3, 0.8] },
        say: { who: "giver", text: "Don't get me started on that club." },
        act: "point",
      },
    ],
  },
  {
    id: "instructor_meet",
    giver: "instructor",
    kind: "meet",
    shots: [
      {
        s: 3.2,
        from: { at: "giver", eye: [1.3, 0.55, 2.0], look: [0, 1.7, 0], fov: 55 },
        to: { at: "giver", eye: [1.1, 0.6, 1.7], look: [0, 1.7, 0], fov: 55 },
        say: { who: "giver", text: "Weight forward, knees soft. Oh. You're not one of mine." },
        act: "point",
      },
      {
        s: 3.0,
        from: { at: "player", eye: [-0.85, 1.9, 1.7], look: [0, 1.55, -2.2], fov: 45 },
        to: { at: "player", eye: [-0.8, 1.88, 1.4], look: [0, 1.55, -2.2], fov: 42 },
        say: { who: "giver", text: "Pirjo. Ski school. The proper kind, without a DJ booth." },
        act: "idle",
      },
      {
        s: 2.2,
        from: { at: "giver", eye: [3.0, 2.4, 4.0], look: [0, 1.2, 0.9] },
        to: { at: "giver", eye: [3.4, 2.9, 4.8], look: [0, 1.2, 0.9] },
        say: { who: "giver", text: "Stick around. You'll see what I mean." },
        act: "wave",
      },
    ],
  },
  {
    id: "bartender_finale",
    giver: "bartender",
    kind: "finale",
    cast: JUDGES,
    shots: [
      {
        s: 3.6,
        from: { at: "giver", eye: [5.5, 3.6, 5.0], look: [0, 1.2, 0.6] },
        to: { at: "giver", eye: [4.6, 3.0, 4.4], look: [0, 1.2, 0.6] },
        say: { who: "Judge", text: "The judges have reached a decision. Mostly." },
        act: "idle",
        castAct: "idle",
      },
      {
        s: 3.6,
        from: { at: "giver", eye: [0.6, 1.6, 1.6], look: [-1.7, 1.55, 0.4], fov: 45 },
        to: { at: "giver", eye: [0.4, 1.6, 1.4], look: [-1.7, 1.55, 0.4], fov: 42 },
        say: { who: "Judge", text: "This year's Golden Lonkero goes to... Jonna's." },
        castAct: "point",
      },
      {
        s: 3.4,
        from: { at: "player", eye: [0.85, 1.9, 1.5], look: [0, 1.6, -2.2], fov: 42 },
        to: { at: "player", eye: [0.8, 1.88, 1.2], look: [0, 1.6, -2.2], fov: 40 },
        say: { who: "giver", text: "Ha! Somebody go and tell the club. Loudly." },
        act: "cheer",
        castAct: "cheer",
      },
      {
        s: 3.6,
        from: { at: "giver", eye: [-4.5, 2.2, 3.0], look: [0, 1.3, 0.2] },
        to: { at: "giver", eye: [-3.2, 2.0, 4.6], look: [0, 1.3, 0.2] },
        say: { who: "Judge", text: "We'll have to taste it all again next year. For accuracy." },
        castAct: "cheer",
      },
      {
        s: 3.4,
        from: { at: "giver", eye: [-0.85, 1.9, -1.5], look: [0, 1.5, 2.2], fov: 45 },
        to: { at: "giver", eye: [-0.8, 1.88, -1.2], look: [0, 1.5, 2.2], fov: 42 },
        say: { who: "giver", text: "And you. Staff prices, from now on. Don't make me regret it." },
        act: "point",
        castAct: "idle",
      },
    ],
  },
  {
    id: "instructor_finale",
    giver: "instructor",
    kind: "finale",
    cast: PUPILS,
    shots: [
      {
        s: 3.6,
        from: { at: "giver", eye: [0, 2.6, 6.5], look: [0, 1.2, -0.8] },
        to: { at: "giver", eye: [0, 2.2, 5.2], look: [0, 1.2, -0.8] },
        say: { who: "Tourist", text: "We'd like to sign up. All of us. Today." },
        act: "idle",
        castAct: "wave",
      },
      {
        s: 3.6,
        from: { at: "player", eye: [-0.85, 1.9, 1.5], look: [0, 1.6, -2.2], fov: 42 },
        to: { at: "player", eye: [-0.8, 1.88, 1.2], look: [0, 1.6, -2.2], fov: 40 },
        say: { who: "giver", text: "Twelve new pupils! The DJ school has three, and one of them is the DJ." },
        act: "cheer",
        castAct: "idle",
      },
      {
        s: 3.4,
        from: { at: "giver", eye: [4.2, 1.5, 1.2], look: [0, 1.4, -1.1] },
        to: { at: "giver", eye: [3.4, 1.5, 2.4], look: [0, 1.4, -1.1] },
        say: { who: "Tourist", text: "Is the one who skied the demo teaching too?" },
        castAct: "point",
      },
      {
        s: 3.4,
        from: { at: "giver", eye: [0.85, 1.9, -1.5], look: [0, 1.5, 2.2], fov: 45 },
        to: { at: "giver", eye: [0.8, 1.88, -1.2], look: [0, 1.5, 2.2], fov: 42 },
        say: { who: "giver", text: "Not yet. But wear this, so they know where to look." },
        act: "point",
        castAct: "idle",
      },
      {
        s: 3.0,
        from: { at: "giver", eye: [-3.0, 2.4, 4.0], look: [0, 1.2, -0.4] },
        to: { at: "giver", eye: [-4.0, 3.6, 5.6], look: [0, 1.2, -0.4] },
        say: { who: "giver", text: "Right, everyone. Skis on. We start with falling over." },
        act: "wave",
        castAct: "cheer",
      },
    ],
  },
];

export const SCENE_BY_ID: ReadonlyMap<string, Scene> = new Map(SCENES.map((s) => [s.id, s]));
