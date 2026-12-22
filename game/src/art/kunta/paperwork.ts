import * as THREE from "three";
import type { ArtSpots } from "../hooks";
import { INKS } from "./inks";

const FONT = '"Liberation Sans Narrow", "Arial Narrow", Arial, sans-serif';
const paint = (ink: string) => new THREE.MeshLambertMaterial({ color: ink });
const box = (w: number, h: number, d: number, ink: string, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(ink));
  m.position.set(x, y, z);
  return m;
};

/** A municipal plate: white, a thin border, capitals, and a file number nobody will ever look up. */
function plate(w: number, h: number, head: string, small: string): THREE.Mesh {
  const px = 420;
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * px);
  cv.height = Math.round(h * px);
  const x = cv.getContext("2d")!;
  x.fillStyle = INKS.paper;
  x.fillRect(0, 0, cv.width, cv.height);
  x.strokeStyle = INKS.line;
  x.lineWidth = 5;
  x.strokeRect(16, 16, cv.width - 32, cv.height - 32);
  x.fillStyle = INKS.line;
  x.textAlign = "center";
  x.textBaseline = "middle";
  const lines = [...head.split("\n").map((t) => [t, 1] as const), ...(small ? [[small, 0.52] as const] : [])];
  const total = lines.reduce((s, [, k]) => s + k * 1.16, 0);
  let size = (cv.height - 56) / total;
  for (const [t, k] of lines) {
    x.font = `bold ${size * k}px ${FONT}`;
    const over = x.measureText(t).width / (cv.width - 64);
    if (over > 1) size /= over;
  }
  let y = cv.height / 2 - (size * total) / 2;
  for (const [t, k] of lines) {
    x.font = `bold ${size * k}px ${FONT}`;
    y += size * k * 0.58;
    x.fillText(t, cv.width / 2, y);
    y += size * k * 0.58;
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const face = new THREE.MeshLambertMaterial({ map });
  face.defines = { KUNTA_RAW: "" };
  const edge = paint(INKS.concrete);
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), [edge, edge, edge, edge, face, face]);
}

function onPost(w: number, h: number, high: number, head: string, small: string): THREE.Group {
  const g = new THREE.Group();
  const p = plate(w, h, head, small);
  p.position.set(0, high, 0.045);
  g.add(p, box(0.05, high + h / 2 + 0.06, 0.05, INKS.concrete, 0, (high + h / 2) / 2, 0));
  return g;
}

/** Three people waiting at the Finnish distance for a sign that says the queue ends there. Same three at night. */
async function queue(out: THREE.Group, s: ArtSpots, eye: [number, number]): Promise<void> {
  // imported once the game is up: at the top of the file it would be built before the style is in place
  const [{ CharacterBatch, FEAT, newPose }, { makeLook }, { castLook }, { idlePose }, { Rng }] = await Promise.all([
    import("../../npc/rig"),
    import("../../npc/look"),
    import("../../npc/body/cast"),
    import("../../npc/anim"),
    import("../../npc/rng"),
  ]);
  const at = (deep: number, across: number): [number, number] => [eye[0] + deep * 0.344 + across * 0.939, eye[1] - deep * 0.939 + across * 0.344];
  const [px, pz] = at(7.6, 1.45);
  const post = onPost(1.05, 0.95, 1.5, "JONO\nPÄÄTTYY\nTÄHÄN", "");
  post.position.set(px, s.heightAt(px, pz), pz);
  post.rotation.y = Math.atan2(eye[0] - px, eye[1] - pz);
  out.add(post);
  const batch = new CharacterBatch(3, "kunta-queue");
  const rng = new Rng(5);
  batch.begin();
  const waiting = [
    ["pensioner", INKS.corridor],
    ["teenager", INKS.brick],
    ["dogWalker", INKS.workBlue],
  ] as const;
  for (const [i, [role, coat]] of waiting.entries()) {
    const [x, z] = at(7.6, 2.75 + i * 1.35);
    const pose = newPose();
    idlePose(pose, 2 + i, 5, i);
    const look = castLook(makeLook(rng, "street"), "street", role);
    look.jacket.set(coat);
    look.feat = (look.feat ?? 0) & ~FEAT.GAITER;
    if (look.cast) look.cast.jacketTint = look.jacket.r + look.jacket.g * 2 + look.jacket.b * 4;
    batch.add(x, s.heightAt(x, z), z, 1.22, pose, look, 0);
  }
  batch.end();
  out.add(batch.group);
}

/** The square has been inventoried. */
export function squareExtras(s: ArtSpots): THREE.Group {
  const out = new THREE.Group();
  const [tx, , tz] = s.tree;
  const stand = (g: THREE.Group, x: number, z: number, faceX: number, faceZ: number) => {
    g.position.set(x, s.heightAt(x, z), z);
    g.rotation.y = Math.atan2(faceX - x, faceZ - z);
    out.add(g);
  };
  const beside = (at: [number, number, number], d: number, turn = 0): [number, number] => {
    const a = Math.atan2(tx - at[0], tz - at[2]) + turn;
    return [at[0] + Math.sin(a) * d, at[2] + Math.cos(a) * d];
  };
  const LOOK: [number, number] = [-1338.7, -1654];
  const front = Math.atan2(LOOK[0] - tx, LOOK[1] - tz);
  stand(onPost(1.7, 0.95, 1.75, "KUUSI", "1 KPL"), tx + Math.sin(front) * 3.1, tz + Math.cos(front) * 3.1, ...LOOK);
  s.fires.forEach((f) => {
    const [x, z] = [f[0] - 0.939 * 1.05, f[2] - 0.344 * 1.05];
    stand(onPost(0.92, 0.6, 1.3, "TULI", "LÄHTEE KLO 22"), x, z, ...LOOK);
  });
  s.benches.forEach((b, i) => {
    const [x, z] = beside(b, 0.75, 1.9);
    if (i === 1) stand(onPost(1.05, 0.5, 1.35, "ISTUNTO", "JATKUU"), x, z, ...LOOK);
  });
  if (s.sculpture) {
    const [x, z] = beside(s.sculpture, 6.2, 0.35);
    stand(onPost(1.7, 0.9, 2.35, "PATSAS ON\nPAIKALLAAN", ""), x, z, ...LOOK);
  }
  for (const m of s.snowmen) {
    const [x, z] = beside(m, 1.25, 1.75);
    stand(onPost(1.05, 0.56, 0.95, "LUMIUKKO", "MÄÄRÄAIKAINEN"), x, z, ...LOOK);
  }
  void queue(out, s, LOOK);
  const run = onPost(1.7, 1.0, 1.7, "LASKU", "ERÄPÄIVÄ TÄNÄÄN");
  run.position.set(-1377, s.heightAt(-1377, -1559.2), -1559.2);
  run.rotation.y = Math.atan2(-1373.1 + 1377, -1550.5 + 1559.2);
  out.add(run);
  return out;
}

/** The staff that measures snow, and what hangs on the coat: a tie, a pass on a lanyard, pens, and a clipboard under the arm. */
export function playerCarries(): { back: THREE.Object3D; hand: THREE.Object3D } {
  const hand = new THREE.Group();
  const bands = 11,
    band = 0.2,
    foot = -1.28;
  for (let i = 0; i < bands; i++) hand.add(box(0.062, band, 0.062, i % 2 ? INKS.paper : INKS.brick, 0, foot + band * (i + 0.5), -0.1));
  hand.add(box(0.13, 0.03, 0.13, INKS.line, 0, foot + 0.015, -0.1));
  const back = new THREE.Group();
  back.userData.always = true;
  back.add(box(0.062, 0.27, 0.014, INKS.wine, 0, 0.245, -0.168));
  back.add(box(0.05, 0.04, 0.02, INKS.wine, 0, 0.395, -0.158));
  const pass = new THREE.Group();
  pass.position.set(-0.075, 0.12, -0.182);
  pass.add(
    box(0.085, 0.115, 0.008, INKS.paper),
    box(0.04, 0.05, 0.004, INKS.workBlue, 0, 0.018, -0.006),
    box(0.055, 0.008, 0.004, INKS.line, 0, -0.03, -0.006),
  );
  back.add(pass);
  for (const [i, ink] of [INKS.brick, INKS.navy, INKS.line].entries()) back.add(box(0.012, 0.075, 0.012, ink, 0.075 + i * 0.02, 0.29, -0.165));
  const board = new THREE.Group();
  board.add(box(0.235, 0.32, 0.012, INKS.bark), box(0.2, 0.27, 0.006, INKS.paper, 0, -0.012, -0.009), box(0.08, 0.03, 0.02, INKS.concrete, 0, 0.145, -0.01));
  for (let i = 0; i < 5; i++) board.add(box(0.15 - (i % 2) * 0.03, 0.007, 0.004, INKS.line, 0, 0.07 - i * 0.04, -0.013));
  board.position.set(0.17, 0.08, -0.27);
  board.rotation.set(-0.9, 0.15, 0);
  back.add(board);
  return { back, hand };
}
