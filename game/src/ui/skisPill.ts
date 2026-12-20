export function skisPillLabel(mode: string, label: string, lastOff: string): string {
  if (label) return label;
  return mode === "ski" ? lastOff || "Skis off" : "";
}

export function skisPillShown(mode: string, label: string, sameAsE: boolean): boolean {
  if (!label || sameAsE) return false;
  if (mode === "ski") return true;
  return mode === "walk" && /\bon$/i.test(label);
}
