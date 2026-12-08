/**
 * Other players for the maps: where each one is (at their building's door when inside) and their jacket colour
 * as a CSS string, cached per player so drawing ten times a second builds no strings.
 */
import type { RemotePlayer } from "../net/remotes";

export interface RemotesLike {
  readonly remotes: { readonly map: Map<number, RemotePlayer> };
}
export type DoorOf = (interiorId: string) => { x: number; z: number } | null;

export interface PlayerSpot {
  x: number;
  z: number;
  inside: boolean;
}

const colors = new WeakMap<RemotePlayer, { hex: number; css: string }>();

export function jacketCss(rp: RemotePlayer): string {
  const hex = rp.look.jacket.getHex();
  let c = colors.get(rp);
  if (!c) {
    c = { hex: -1, css: "" };
    colors.set(rp, c);
  }
  if (c.hex !== hex) {
    c.hex = hex;
    c.css = `#${hex.toString(16).padStart(6, "0")}`;
  }
  return c.css;
}

export function spotOf(rp: RemotePlayer, doorOf: DoorOf, out: PlayerSpot): boolean {
  const cur = rp.cur;
  if (!cur) return false;
  out.inside = !!cur.interior || cur.mode === "inside";
  if (cur.interior) {
    const d = doorOf(cur.interior) ?? doorOf(cur.interior.split(":")[0]);
    if (!d) return false;
    out.x = d.x;
    out.z = d.z;
    return true;
  }
  out.x = cur.x;
  out.z = cur.z;
  return true;
}

export function venueDoors(venues: readonly { id: string; door: [number, number] }[], inner: DoorOf): DoorOf {
  const byId = new Map<string, { x: number; z: number }>();
  for (const v of venues) byId.set(v.id, { x: v.door[0], z: v.door[1] });
  return (id) => byId.get(id) ?? inner(id);
}
