/**
 * The phone notifications' banner queue as plain data (src/ui/notif.ts draws it): arrivals with one key merge into
 * one waiting line, and the next banner is the highest priority, then the oldest, once gathered and past its key's
 * cooldown. No DOM and no clock of its own, so a unit test can drive it.
 */

/** An encounter: shown as a headline alert instead of a plain line. x/z (metres) give the direction and distance. */
export interface NotifAlert {
  title: string;
  x?: number;
  z?: number;
}

export interface NotifItem {
  id: number;
  app: string;
  key: string;
  text: string;
  many?: (n: number) => string;
  n: number;
  item?: number | string;
  icon?: string;
  prio: number;
  drops?: string;
  alert?: NotifAlert;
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
  alert?: NotifAlert;
}

export function enqueue(queue: Map<string, NotifItem>, n: NotifArrival, now: number, id: number): NotifItem {
  const q = queue.get(n.key);
  if (q) {
    q.n++;
    q.t = now;
    q.item = n.item ?? q.item;
    q.text = q.many ? q.many(q.n) : n.text;
    q.prio = Math.max(q.prio, n.prio ?? 0);
    q.alert = n.alert ?? q.alert;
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
    alert: n.alert,
    t0: now,
    t: now,
  };
  queue.set(n.key, it);
  return it;
}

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

export function takeBanner(queue: Map<string, NotifItem>, it: NotifItem): void {
  queue.delete(it.key);
  if (it.drops) queue.delete(it.drops);
}
