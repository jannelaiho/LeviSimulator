export const FLAT_MAX = 10;
export const RING_MAX = 9;

export function slotKey(i: number, letters = ""): string {
  if (i < 0) return "";
  if (i < 9) return String(i + 1);
  if (i === 9) return "0";
  return letters[i - 10] ?? "";
}

export function keyIndex(code: string, letters = ""): number {
  const d = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (d) return (Number(d[1]) + 9) % 10;
  const k = /^Key([A-Z])$/.exec(code);
  if (k && letters) {
    const j = letters.indexOf(k[1]);
    if (j >= 0) return 10 + j;
  }
  return -1;
}

export function stepDir(code: string): 1 | -1 | 0 {
  switch (code) {
    case "ArrowRight":
    case "ArrowDown":
    case "KeyD":
    case "KeyS":
      return 1;
    case "ArrowLeft":
    case "ArrowUp":
    case "KeyA":
    case "KeyW":
      return -1;
  }
  return 0;
}

export function stepSlot(disabled: readonly boolean[], from: number, d: 1 | -1): number {
  const n = disabled.length;
  if (!n) return -1;
  let i = from < 0 || from >= n ? (d > 0 ? -1 : n) : from;
  for (let k = 0; k < n; k++) {
    i = (i + d + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}

export function confirmsHighlight(code: string, o: { highlighted: boolean; keyHighlighted: boolean }): boolean {
  if (code === "Enter" || code === "NumpadEnter") return o.highlighted;
  return code === "KeyE" && o.keyHighlighted;
}

export const TEN_KEYS = "1–9 · 0";

export function keysHint(n: number): string {
  return n <= 0 ? "" : n === 1 ? "1" : n <= 9 ? `1–${n}` : TEN_KEYS;
}

export function namedKeys(names: string[], reserved = ""): string[] {
  const used = new Set(reserved.toUpperCase());
  return names.map((n, i) => {
    if (i < 10) return slotKey(i);
    for (const c of n.toUpperCase().replace(/[^A-Z]/g, "") + "ABCDFGJKLNPQRUVX") {
      if (!used.has(c)) {
        used.add(c);
        return c;
      }
    }
    return "";
  });
}

export interface WheelGroup {
  id: string;
  label: string;
  icon: string;
}

export type WheelNode = { kind: "item"; item: number } | { kind: "group"; id: string; label: string; icon: string; items: number[] };

export function layoutWheel(entries: readonly { group?: string }[], groups: readonly WheelGroup[], fallback: WheelGroup): WheelNode[] | null {
  if (entries.length <= FLAT_MAX) return null;
  const order = [...groups.filter((g) => g.id !== fallback.id), fallback];
  const known = new Set(order.map((g) => g.id));
  const buckets = new Map<string, number[]>(order.map((g) => [g.id, []]));
  entries.forEach((e, i) => buckets.get(e.group && known.has(e.group) ? e.group : fallback.id)!.push(i));
  const out: WheelNode[] = [];
  for (const g of order) {
    const items = buckets.get(g.id)!;
    if (!items.length) continue;
    if (items.length === 1) {
      out.push({ kind: "item", item: items[0] });
      continue;
    }
    const parts = Math.ceil(items.length / RING_MAX);
    for (let p = 0; p < parts; p++) {
      const chunk = items.slice(p * RING_MAX, (p + 1) * RING_MAX);
      out.push({
        kind: "group",
        id: parts > 1 ? `${g.id}#${p}` : g.id,
        label: parts > 1 ? `${g.label} ${p + 1}/${parts}` : g.label,
        icon: g.icon,
        items: chunk,
      });
    }
  }
  return out;
}
