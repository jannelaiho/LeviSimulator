import type { ArtPerson } from "../../art/hooks";

export interface CastRemote {
  readonly group: { readonly visible: boolean };
  readonly cur: { readonly mode: string } | null;
  readonly held: { readonly x: number; readonly y: number; readonly z: number };
  readonly look: { readonly scale?: number };
}

export interface CastSources {
  hittables(out: ArtPerson[]): unknown;
  remotes(): readonly CastRemote[] | undefined;
  eachCopy(fn: (r: CastRemote) => void): void;
}

type Writable = { -readonly [K in keyof ArtPerson]: ArtPerson[K] };

/** Everyone drawn outdoors besides the player; the same list and objects are filled again on every call. */
export function castPeople(from: CastSources): () => readonly ArtPerson[] {
  const list: ArtPerson[] = [];
  const pool: Writable[] = [];
  let used = 0;
  const add = (r: CastRemote): void => {
    if (!r.group.visible || (r.cur?.mode !== "walk" && r.cur?.mode !== "ski")) return;
    if (used === pool.length) pool.push({ x: 0, y: 0, z: 0, h: 0, r: 0.34, role: null });
    const p = pool[used++];
    p.x = r.held.x;
    p.y = r.held.y;
    p.z = r.held.z;
    p.h = 1.75 * (r.look.scale ?? 1);
    list.push(p);
  };
  return () => {
    used = 0;
    from.hittables(list);
    const others = from.remotes();
    if (others) for (let i = 0; i < others.length; i++) add(others[i]);
    from.eachCopy(add);
    return list;
  };
}
