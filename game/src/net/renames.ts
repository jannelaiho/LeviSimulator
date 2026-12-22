type Named = { id: number; nick: string };

/** Who renamed while I was offline. The room reuses ids, so a known id with another nick can also be another player. */
export function missedRenames(roster: readonly Named[], known: ReadonlyMap<number, { nick: string }>): [from: string, to: string][] {
  const here = new Set(roster.map((p) => p.nick));
  const before = new Set([...known.values()].map((p) => p.nick));
  const out: [string, string][] = [];
  for (const { id, nick } of roster) {
    const was = known.get(id)?.nick;
    if (was !== undefined && was !== nick && !here.has(was) && !before.has(nick)) out.push([was, nick]);
  }
  return out;
}
