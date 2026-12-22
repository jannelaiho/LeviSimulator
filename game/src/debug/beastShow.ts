import * as THREE from "three";
import { BeastBatch } from "../npc/beast/batch";
import type { Coat } from "../npc/beast/coats";
import { loadBeasts } from "../npc/beast/data";
import type { BeastKind } from "../npc/beast/list";
import type { BeastPose, solveBeast } from "../npc/beast/pose";

/** What the gallery can show of an animal: `debug/beasts/<species>.ts`. An act gets a position 0..1. */
export interface BeastShow {
  coats: readonly Coat[];
  /** Optional parts worn unless the address says otherwise. */
  wears?: number;
  acts: Record<string, (at: number) => BeastPose>;
  solve?: typeof solveBeast;
  /** How the whole body stands or leans in an act. */
  stand?(act: string, at: number): THREE.Matrix4;
  /** Acts whose animal the game tips over sideways, and how far. */
  rolls?: Record<string, number>;
}

const shows = import.meta.glob<BeastShow>("./beasts/*.ts", { eager: true, import: "default" });

/** /gallery.html?set=beasts&kind=reindeer&act=stand,walk,gallop&at=0.1,0.4&coat=0,1&wears=3&yaw=1.2&lod=1&gap=2.6 */
export async function showBeasts(scene: THREE.Object3D, q: URLSearchParams): Promise<void> {
  await loadBeasts();
  const pick = (k: string, i: number) => {
    const all = q.get(k)?.split(",");
    return all?.[i % all.length];
  };
  const acts = (q.get("act") ?? "stand").split(",");
  const batches = new Map<string, BeastBatch>();
  acts.forEach((act, i) => {
    const kind = pick("kind", i) ?? "reindeer";
    const show = shows[`./beasts/${kind}.ts`];
    let batch = batches.get(kind);
    if (!batch) {
      batch = new BeastBatch(kind as BeastKind, acts.length, `gallery-${kind}`, show.solve);
      batch.begin();
      scene.add(batch.group);
      batches.set(kind, batch);
    }
    const world = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(0, Number(pick("yaw", i) ?? 1.2), show.rolls?.[act] ?? 0, "YXZ"))
      .setPosition((i - (acts.length - 1) / 2) * (Number(q.get("gap")) || 2.6), 0, 0);
    const at = Number(pick("at", i)) || 0;
    if (show.stand) world.multiply(show.stand(act, at));
    batch.add(world, show.acts[act](at), show.coats[Number(pick("coat", i)) || 0], Number(pick("wears", i) ?? show.wears ?? 0), Number(pick("lod", i)) || 0);
  });
  for (const batch of batches.values()) batch.end();
}
