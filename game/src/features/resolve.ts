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
 * Stable topological order: every node comes after all the nodes carrying an id it names; nodes with no
 * constraint between them keep their input order. Several nodes may share an id (one feature's hooks in the
 * same phase): they keep their input order among themselves. Names that are not in the list, and a node's
 * own id, are ignored (they order nothing here). Throws on a cycle, naming it.
 */
export function topoOrder<T extends OrderNode>(nodes: readonly T[]): T[] {
  // nodes per id not placed yet: a name is satisfied once its count reaches zero
  const left = new Map<string, number>();
  for (const n of nodes) left.set(n.id, (left.get(n.id) ?? 0) + 1);
  const placed = new Array<boolean>(nodes.length).fill(false);
  const out: T[] = [];
  const waiting = new Set<string>();
  while (out.length < nodes.length) {
    let next = -1;
    waiting.clear();
    for (let i = 0; i < nodes.length && next < 0; i++) {
      if (placed[i]) continue;
      const n = nodes[i];
      // an earlier node with the same id still waits: this one cannot overtake it
      if (!waiting.has(n.id) && n.after.every((a) => a === n.id || !left.get(a))) next = i;
      else waiting.add(n.id);
    }
    if (next < 0) throw new Error(`feature order: ${describeCycle(nodes.filter((_, i) => !placed[i]))}`);
    const n = nodes[next];
    placed[next] = true;
    left.set(n.id, (left.get(n.id) ?? 1) - 1);
    out.push(n);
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
