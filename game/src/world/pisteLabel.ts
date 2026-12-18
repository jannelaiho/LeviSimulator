import type { PisteData } from "../types";

export const pisteMapLabel = (p: PisteData): string => (p.ref ?? "").split(";")[0].trim();
export const pisteTitle = (p: PisteData): string => pisteMapLabel(p) || p.name || "Piste";
