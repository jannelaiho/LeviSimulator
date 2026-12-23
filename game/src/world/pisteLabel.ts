import type { PisteData } from "../types";

const pisteMapLabel = (p: PisteData): string => (p.ref ?? "").split(";")[0].trim();

/** The number first, as on the map and in a race, then the name where a piste has one too. */
export const pisteNumberAndName = (p: PisteData): string => [pisteMapLabel(p), p.name].filter(Boolean).join(" ") || "Unnamed piste";
export const pisteTitle = (p: PisteData): string => pisteMapLabel(p) || p.name || "Piste";
