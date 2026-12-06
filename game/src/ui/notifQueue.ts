/**
 * The phone notifications' banner queue as plain data (src/ui/notif.ts draws it): arrivals with one key merge into
 * one waiting line, and the next banner is the highest priority, then the oldest, once gathered and past its key's
 * cooldown. No DOM and no clock of its own, so a unit test can drive it.
 */

/** One waiting banner (or one line of the phone's list). */
export interface NotifItem {
  id: number;
  app: string;
  key: string;
  text: string;
  /** the line for n merged arrivals */
  many?: (n: number) => string;
  n: number;
  item?: number | string;
  icon?: string;
  /** higher shows first (default 0) */
  prio: number;
  /** a waiting banner with this key is dropped when this one shows (it says the same thing less well) */
  drops?: string;
  /** first / last arrival (ms) */
  t0: number;
  t: number;
}

export interface NotifArrival {
  app: string;
  key: string;
  text: string;
  many?: (n: number) => string;
  item?: number | string;
  icon?: string;
  prio?: number;
  drops?: string;
}

/** Add an arrival: merged into the waiting banner of its key (the newest item wins), or a new one with this id. */
export function enqueue(queue: Map<string, NotifItem>, n: NotifArrival, now: number, id: number): NotifItem {
  const q = queue.get(n.key);
  if (q) {
    q.n++;
    q.t = now;
    q.item = n.item ?? q.item;
    q.text = q.many ? q.many(q.n) : n.text;
    q.prio = Math.max(q.prio, n.prio ?? 0);
    return q;
  }
  const it: NotifItem = {
    id,
    app: n.app,
    key: n.key,
    text: n.text,
    many: n.many,
    n: 1,
    item: n.item,
    icon: n.icon,
    prio: n.prio ?? 0,
    drops: n.drops,
    t0: now,
    t: now,
  };
  queue.set(n.key, it);
  return it;
}

/**
 * The banner to show now, or null: gathered (no arrival of its key for gatherMs, or waiting 3 × gatherMs already),
 * past its key's cooldown since that key last showed; the highest prio wins, then the oldest.
 */
export function pickBanner(
  queue: ReadonlyMap<string, NotifItem>,
  now: number,
  lastShown: ReadonlyMap<string, number>,
  cooldown: (key: string) => number,
  gatherMs: number,
): NotifItem | null {
  let pick: NotifItem | null = null;
  for (const q of queue.values()) {
    if (now - q.t < gatherMs && now - q.t0 < 3 * gatherMs) continue;
    if (now - (lastShown.get(q.key) ?? -1e9) < cooldown(q.key)) continue;
    if (!pick || q.prio > pick.prio || (q.prio === pick.prio && q.t0 < pick.t0)) pick = q;
  }
  return pick;
}

/** The banner shows: it leaves the queue, and so does the waiting one it makes redundant. */
export function takeBanner(queue: Map<string, NotifItem>, it: NotifItem): void {
  queue.delete(it.key);
  if (it.drops) queue.delete(it.drops);
}
