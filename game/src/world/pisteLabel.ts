/** Piste names for lists and the map; no DOM or three.js so the worker can bundle it. */
import type { PisteData } from "../types";

/** The text the big map prints on a piste ("13", "7B"); the ghost list uses it too so both name a run alike. */
export const pisteMapLabel = (p: PisteData): string => (p.ref ?? "").split(";")[0].trim();
/** Map label if the piste has a ref, else its OSM name, else "Piste". */
export const pisteTitle = (p: PisteData): string => pisteMapLabel(p) || p.name || "Piste";
