export interface NotifAlert {
  title: string;
  x?: number;
  z?: number;
  /** about the player's own errand: held back only during a race */
  own?: boolean;
  /** whether an alert that was held back is still true */
  still: () => boolean;
  /** whether it has ended, when that is not simply the opposite of `still` */
  over?: () => boolean;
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
