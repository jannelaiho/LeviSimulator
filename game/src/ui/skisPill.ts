export function skisPillShown(mode: string, label: string, sameAsE: boolean): boolean {
  if (!label || sameAsE) return false;
  if (mode === "ski") return true;
  return mode === "walk" && /\bon$/i.test(label);
}
