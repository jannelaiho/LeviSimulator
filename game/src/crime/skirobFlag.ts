import type { Look } from "../npc/rig";

/** (skirob) Taking skis from NPCs (src/crime/skirob.ts). false = none of it exists: nothing registers, nothing is drawn differently. */
export const SKIROB_ENABLED: boolean = false;

/**
 * (skirob) Looks of NPCs whose skis / board were taken: the character batch (src/npc/rig.ts add) draws them without
 * skis, poles or board whatever pose their owner sets. NPC respawns get a fresh Look, so a reused body never inherits it.
 */
export const skiless = new WeakSet<Look>();
