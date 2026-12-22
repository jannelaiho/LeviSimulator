export const SKIS_OFF = /\boff$/i;

export function skisPillLabel(worn: boolean, label: string, lastOff: string): string {
  if (label) return label;
  return worn ? lastOff || "Skis off" : "";
}

export function skisPillShown(mode: string, label: string, sameAsE: boolean): boolean {
  if (!label || sameAsE) return false;
  if (mode === "ski") return true;
  if (mode === "drive") return !/\b(on|off)$/i.test(label);
  return mode === "walk" && /\bon$/i.test(label);
}
