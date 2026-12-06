/**
 * Ordering rules for features and their hooks, as pure functions so a unit test can run them in Node.
 * Nothing here knows about the game; it only orders named nodes that say what they must come after.
 */

export interface OrderNode {
  readonly id: string;
  /** ids this node must come after */
  readonly after: readonly string[];
}

/**
 * Stable topological order: every node comes after the nodes it names that are in the list; nodes with no
 * constraint between them keep their input order. Names that are not in the list are ignored (they order
 * nothing here). Throws on a cycle, naming it.
 */
export function topoOrder<T extends OrderNode>(nodes: readonly T[]): T[] {
  const ids = new Set(nodes.map((n) => n.id));
  const done = new Set<string>();
  const out: T[] = [];
  while (out.length < nodes.length) {
    const next = nodes.find((n) => !done.has(n.id) && n.after.every((a) => done.has(a) || !ids.has(a)));
    if (!next) throw new Error(`feature order: ${describeCycle(nodes.filter((n) => !done.has(n.id)))}`);
    done.add(next.id);
    out.push(next);
  }
  return out;
}

/**
 * The first node, in input order, that is not yet mounted and whose every `after` id is settled (published,
 * mounted, or a feature that is switched off). Mounting one node can settle others, so callers pick one at a
 * time until this returns null.
 */
export function nextReady<T extends OrderNode>(nodes: readonly T[], mounted: ReadonlySet<string>, settled: (id: string) => boolean): T | null {
  for (const n of nodes) if (!mounted.has(n.id) && n.after.every(settled)) return n;
  return null;
}

/**
 * Why these nodes could never be placed: the ids they wait for that nothing provides, or the cycle among them.
 * `known` is every id that will ever be settled (feature ids and published names).
 */
export function diagnose(stuck: readonly OrderNode[], known: ReadonlySet<string>): string {
  const missing: string[] = [];
  for (const n of stuck) for (const a of n.after) if (!known.has(a)) missing.push(`"${n.id}" needs "${a}", which no feature or main.ts provides`);
  if (missing.length) return missing.join("; ");
  return describeCycle(stuck);
}

/** A cycle among nodes that wait on each other, as "a → b → a"; falls back to listing them. */
function describeCycle(stuck: readonly OrderNode[]): string {
  const byId = new Map(stuck.map((n) => [n.id, n]));
  for (const start of stuck) {
    const path: string[] = [];
    const seen = new Set<string>();
    let cur: OrderNode | undefined = start;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.push(cur.id);
      cur = cur.after.map((a) => byId.get(a)).find((x) => x !== undefined);
    }
    if (cur) return `cycle ${[...path.slice(path.indexOf(cur.id)), cur.id].join(" → ")}`;
  }
  return `cannot order ${stuck.map((n) => `"${n.id}"`).join(", ")}`;
}
