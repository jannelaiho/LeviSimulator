/**
 * Live band at the arena ("… Areena"): gig schedule, setlist, stage banter and the "Live tonight"
 * poster by the door. Gigs run 21:00–01:00 game time; which song is playing comes from the real
 * clock, so everyone in the hall (multiplayer) hears and sees the same song at the same moment.
 */
import * as THREE from "three";
import type { World } from "../types";

export const BAND_NAME = "Pertti Pontikka & the Lumihanki Express";
export const BAND_ROLES = new Set(["band singer", "guitarist", "bassist", "drummer", "keyboardist"]);

/** Parody setlist; style = procedural style id in interiors/audio.ts. */
export const SETLIST: { name: string; style: string }[] = [
  { name: "Levi Levi Levi", style: "bandrock" },
  { name: "Sauna on kuuma (The Sauna Is Hot)", style: "humppa" },
  { name: "Poro-boogie", style: "boogie" },
  { name: "Tunturin tango", style: "tango" },
  { name: "Hullu Porsas (Oink Oink Oink)", style: "schlager" },
  { name: "Lumihanki Metal", style: "metal" },
  { name: "Kossu Kiss Me Goodnight", style: "bandrock" },
];
const SONG_S = 150;
const BREAK_S = 22;

export const BANTER = [
  "Kiitos Levi! Thank you!",
  "Are you ready, Sirkka?!",
  "Is anyone here still wearing ski boots? ...EVERYONE? Respect.",
  "This next one is about our drummer's snowmobile. It's a sad song.",
  "Make some noise for the bartenders!",
  "Who skied the black run today? Liars. All of you.",
  "We'll be selling T-shirts after the show. They're all size XL. Like our hearts.",
  "Hands up if you can't feel your toes!",
];

/** Gig hours (game time): 21:00–01:00. */
export function gigOn(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 21 || h < 1;
}

export interface BandNow {
  idx: number;
  playing: boolean;
  /** seconds into the current song (or break) */
  t: number;
  song: { name: string; style: string };
  next: { name: string; style: string };
}

/** What the band is doing right now (synced by wall clock). */
export function bandNow(nowMs = Date.now()): BandNow {
  const sec = nowMs / 1000;
  const cyc = SONG_S + BREAK_S;
  const n = Math.floor(sec / cyc);
  const t = sec - n * cyc;
  const idx = ((n % SETLIST.length) + SETLIST.length) % SETLIST.length;
  const playing = t < SONG_S;
  return { idx, playing, t: playing ? t : t - SONG_S, song: SETLIST[idx], next: SETLIST[(idx + 1) % SETLIST.length] };
}

/** "Live tonight" poster on a stand next to the arena door (outdoors). */
export function addBandPoster(world: World, outdoor: THREE.Scene): void {
  const v = world.features.venues.find((q) => /areena|arena/i.test(q.name));
  if (!v) return;
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 360;
  const g = cv.getContext("2d")!;
  const gr = g.createLinearGradient(0, 0, 0, 360);
  gr.addColorStop(0, "#2a0a3a");
  gr.addColorStop(1, "#d8204a");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 360);
  g.fillStyle = "#ffd23a";
  g.textAlign = "center";
  g.font = "bold 40px 'Trebuchet MS', sans-serif";
  g.fillText("LIVE", 128, 52);
  g.font = "bold 30px 'Trebuchet MS', sans-serif";
  g.fillText("TONIGHT 21–01", 128, 90);
  g.fillStyle = "#ffffff";
  g.font = "bold 26px 'Trebuchet MS', sans-serif";
  const words = ["PERTTI", "PONTIKKA", "& the", "LUMIHANKI", "EXPRESS"];
  words.forEach((w, i) => g.fillText(w, 128, 150 + i * 34));
  g.fillStyle = "#ffd23a";
  g.font = "italic 18px 'Trebuchet MS', sans-serif";
  g.fillText('"Levi Levi Levi" · "Poro-boogie"', 128, 340);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const grp = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.4), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  board.position.y = 1.5;
  const legMat = new THREE.MeshLambertMaterial({ color: "#222" });
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 0.05), legMat);
    leg.position.set(s * 0.45, 0.8, -0.05);
    grp.add(leg);
  }
  grp.add(board);
  // beside the door, facing away from the building
  const dx = v.door[0] - v.x,
    dz = v.door[1] - v.z;
  const l = Math.hypot(dx, dz) || 1;
  const ox = dx / l,
    oz = dz / l;
  const px = v.door[0] + ox * 1.6 - oz * 2.4,
    pz = v.door[1] + oz * 1.6 + ox * 2.4;
  grp.position.set(px, world.heightAt(px, pz), pz);
  grp.rotation.y = Math.atan2(ox, oz);
  grp.name = "band-poster";
  outdoor.add(grp);
}
