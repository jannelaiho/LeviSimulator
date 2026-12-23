import { apiAddress } from "../net/serverAddress";
import { packBody, unpackBody, type CharMeta, type CharStore, type CloudLink, type Packed } from "../profiles/store";
import { cleanCloudKey, CLOUD_MAX_DATA, keepSent, newCloudKey, OLD_CODES_KEEP, type CloudHead, type GetReply, type PutReply } from "./proto";

const PUSH_EVERY_MS = 4 * 60_000;
const PUSH_HIDDEN_MS = 10_000;
const RETRY_MS = 2 * 60_000;
const RETRY_MAX_MS = 8 * 60_000;
// browsers cap a keepalive body near 64 kB
const KEEPALIVE_MAX = 60_000;
const HEAD_TIMEOUT_MS = 3_000;
const GET_TIMEOUT_MS = 10_000;
const PUT_TIMEOUT_MS = 15_000;

export interface SyncHost {
  readonly store: CharStore;
  extra(id: string): Record<string, unknown>;
  adopt(id: string, extra: Record<string, unknown>): void;
  noted?(): void;
}

type Fetched<T> = { ok: true; v: T } | { ok: false; status: number };

async function digest(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

export class CloudSync {
  private base = apiAddress("/api/save");
  private busy = new Set<string>();
  private again = new Set<string>();
  private last = new Map<string, number>();
  private retryAt = new Map<string, number>();
  private retryMs = new Map<string, number>();
  private tooBig = new Set<string>();
  readonly works = typeof crypto !== "undefined" && !!crypto.subtle && typeof CompressionStream !== "undefined";

  constructor(private host: SyncHost) {}

  ensureLink(c: CharMeta): CloudLink {
    if (c.cloud) return c.cloud;
    const link = this.newLink();
    this.host.store.update(c.id, { cloud: link });
    return link;
  }

  private newLink(): CloudLink {
    return { key: newCloudKey(crypto.getRandomValues(new Uint8Array(20))), rev: 0, at: 0, sum: "", sent: [], full: "" };
  }

  isBusy(c: CharMeta): boolean {
    return this.busy.has(c.id);
  }
  tooLarge(c: CharMeta): boolean {
    return this.tooBig.has(c.id);
  }

  private async payload(id: string): Promise<{ json: string; sum: string; full: string } | null> {
    const own = this.host.store.packJson(id, {});
    if (own === null) return null;
    const json = this.host.store.packJson(id, this.host.extra(id)) ?? own;
    return { json, sum: await digest(own), full: await digest(json) };
  }

  private mine(link: CloudLink, head: CloudHead, now: string): boolean {
    return !!head.sum && (link.sent.includes(head.sum) || head.sum === now);
  }

  private adoptHead(c: CharMeta, link: CloudLink, head: CloudHead): void {
    // writes on the older base can no longer land, and the next write is remembered again before it goes
    this.host.store.update(c.id, { cloud: { ...link, rev: head.rev, at: head.at, sum: head.sum ?? "", sent: [], full: "" } });
  }

  private async call<T>(method: "GET" | "PUT", key: string, ms: number, query = "", body?: string, keepalive = false): Promise<Fetched<T>> {
    try {
      const res = await fetch(this.base + query, {
        method,
        headers: body ? { "x-save-key": key, "content-type": "application/json" } : { "x-save-key": key },
        body,
        keepalive,
        cache: "no-store",
        signal: AbortSignal.timeout(ms),
      });
      // a refusal that is not the backup server's own (a page from in front of it) says nothing about the code or the save
      if (res.status !== 200) return { ok: false, status: res.headers.get("content-type")?.includes("json") ? res.status : 0 };
      return { ok: true, v: (await res.json()) as T };
    } catch {
      return { ok: false, status: 0 };
    }
  }

  saved(c: CharMeta, hidden: boolean): void {
    if (!this.works || this.tooBig.has(c.id)) return;
    const now = Date.now();
    if (now < (this.retryAt.get(c.id) ?? 0)) return;
    const gap = now - (this.last.get(c.id) ?? 0);
    if (c.cloud?.rev && gap < (hidden ? PUSH_HIDDEN_MS : PUSH_EVERY_MS)) return;
    void this.push(c, hidden);
  }

  /** The player is done with this character for now: the next device must not find an older trip. */
  leave(c: CharMeta): void {
    if (!this.works || this.tooBig.has(c.id)) return;
    if (this.busy.has(c.id)) this.again.add(c.id);
    else void this.push(c, true);
  }

  /** Waits, for a moment at most, until no backup is on its way: closing the page would cut a large one off. */
  async settled(ms: number): Promise<void> {
    for (const end = Date.now() + ms; (this.busy.size || this.again.size) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
  }

  async push(c: CharMeta, keepalive = false): Promise<boolean> {
    if (!this.works || this.busy.has(c.id)) return false;
    this.busy.add(c.id);
    try {
      for (let tries = 0; tries < 3; tries++) {
        this.host.store.refresh(); // another tab may have backed up since
        const link = this.ensureLink(c);
        const p = await this.payload(c.id);
        if (!p) return false;
        if (link.rev > 0 && p.sum === link.sum && p.full === link.full) return true;
        const data = await packBody(p.json);
        if (data.length > CLOUD_MAX_DATA) {
          this.tooBig.add(c.id);
          console.warn("[cloudsave] this character's save is too large to back up");
          return false;
        }
        // remembered before sending: if the reply never arrives, the server's checksum still says the write was ours
        const sent = keepSent(link.sent, p.sum);
        this.host.store.update(c.id, { cloud: { ...link, untold: c.cloud?.untold, sent } });
        this.last.set(c.id, Date.now());
        const r = await this.call<PutReply>(
          "PUT",
          link.key,
          PUT_TIMEOUT_MS,
          "",
          JSON.stringify({ base: link.rev, data, sum: p.sum }),
          keepalive && data.length < KEEPALIVE_MAX,
        );
        // the code may have been replaced while the request was out (a restore); that write is the newer one
        this.host.store.refresh();
        // so may another tab that took over have written since: this older reply says nothing about its backup
        if (c.cloud?.key !== link.key || c.cloud.rev !== link.rev || this.host.store.taken) return false;
        if (!r.ok) {
          const wait = this.retryMs.get(c.id) ?? RETRY_MS;
          this.retryAt.set(c.id, Date.now() + wait);
          this.retryMs.set(c.id, Math.min(RETRY_MAX_MS, wait * 2));
          return false;
        }
        if (!r.v.stale) {
          this.host.store.update(c.id, { cloud: { ...c.cloud, rev: r.v.rev, at: r.v.at, sum: p.sum, sent: [], full: p.full } });
          this.retryAt.delete(c.id);
          this.retryMs.delete(c.id);
          if (c.cloud?.untold) this.host.noted?.();
          return true;
        }
        // an earlier write of this device's landed though its reply was lost: write again on top of it
        if (this.mine(link, r.v, p.sum)) this.adoptHead(c, c.cloud, r.v);
        // another device wrote under this code since this one last saw it: keep both, this one under a new code
        else this.fork(c);
      }
      return false;
    } finally {
      this.busy.delete(c.id);
      if (this.again.delete(c.id)) void this.push(c, true);
    }
  }

  private fork(c: CharMeta): void {
    const old = c.cloud ? [...(c.cloud.old ?? []), c.cloud.key].slice(-OLD_CODES_KEEP) : [];
    this.host.store.update(c.id, { cloud: { ...this.newLink(), untold: true, old } });
  }

  /** The codes of the other trips after a split, without those that are characters here already. */
  otherTrips(c: CharMeta): string[] {
    return (c.cloud?.old ?? []).filter((key) => !this.host.store.list.some((x) => x.cloud?.key === key));
  }

  /** Characters whose new code the player has not heard of, and can use: a backup is stored under it. */
  untold(): CharMeta[] {
    return this.host.store.list.filter((c) => c.cloud?.untold && c.cloud.rev > 0);
  }

  told(ids: readonly string[]): void {
    for (const c of this.untold()) if (c.cloud && ids.includes(c.id)) this.host.store.update(c.id, { cloud: { ...c.cloud, untold: undefined } });
  }

  async beforePlay(c: CharMeta): Promise<void> {
    if (!this.works || !c.cloud || this.busy.has(c.id)) return;
    const link = c.cloud;
    const head = await this.call<GetReply>("GET", link.key, HEAD_TIMEOUT_MS, "?head=1");
    if (!head.ok || head.v.rev === link.rev || c.cloud?.key !== link.key) return;
    if (head.v.rev === 0) {
      // nothing stored any more (unused for over a year): the next save writes it again from scratch
      this.host.store.update(c.id, { cloud: { ...link, rev: 0, sum: "", full: "" } });
      return;
    }
    const was = this.host.store.readSave(c.id);
    const now = await this.payload(c.id);
    if (!now) return;
    if (this.mine(link, head.v, now.sum)) return this.adoptHead(c, link, head.v);
    if (now.sum !== link.sum) return this.fork(c);
    const full = await this.call<GetReply>("GET", link.key, GET_TIMEOUT_MS);
    if (!full.ok || !full.v.data || c.cloud?.key !== link.key) return;
    try {
      const d = await unpackBody(full.v.data);
      if (await this.host.store.isPlayed(c.id)) return this.fork(c);
      if (!this.untouched(c, link, was)) return;
      await this.apply(c, link.key, full.v, d);
    } catch (e) {
      console.warn("[cloudsave] the backup could not be read", e);
    }
  }

  /** Another tab may have saved, backed up or split this character while this one waited. */
  private untouched(c: CharMeta, link: CloudLink, save: string | null): boolean {
    this.host.store.refresh();
    return c.cloud?.key === link.key && c.cloud.rev === link.rev && this.host.store.readSave(c.id) === save;
  }

  private async apply(c: CharMeta, key: string, head: GetReply, d: Packed): Promise<void> {
    this.host.store.replace(c.id, d);
    this.host.adopt(c.id, d.extra);
    const p = await this.payload(c.id);
    const sum = p?.sum ?? "";
    this.host.store.update(c.id, { cloud: { ...c.cloud, key, rev: head.rev, at: head.at, sum, sent: [], full: p?.full ?? "" } });
  }

  async restore(input: string): Promise<CharMeta> {
    if (!this.works) throw new Error("This browser can't reach backups (it needs a secure https page).");
    const key = cleanCloudKey(input);
    if (!key) throw new Error("That isn't a recovery code. It looks like LEVI-XXXXX-XXXXX-XXXXX-XXXXX.");
    const r = await this.call<GetReply>("GET", key, GET_TIMEOUT_MS);
    if (!r.ok) {
      if (r.status === 429) throw new Error("Too many tries. Wait a minute and try again.");
      throw new Error("Couldn't reach the backup server. Check the connection and try again.");
    }
    if (!r.v.rev || !r.v.data) throw new Error("No backup is stored under that code any more, or it has a typo.");
    const d = await unpackBody(r.v.data);
    const store = this.host.store;
    store.refresh();
    const have = store.list.find((c) => c.cloud?.key === key);
    if (have && this.busy.has(have.id)) throw new Error(`${have.name} is still being backed up. Try again in a moment.`);
    let played = false;
    if (have?.cloud) {
      if (have.cloud.rev > r.v.rev) {
        // another tab backed up while the reply was on its way
        store.setActive(have.id);
        return have;
      }
      const link = have.cloud;
      const was = store.readSave(have.id);
      const now = await this.payload(have.id);
      if (have.cloud.rev === r.v.rev || (now && this.mine(have.cloud, r.v, now.sum))) {
        if (have.cloud.rev !== r.v.rev) this.adoptHead(have, have.cloud, r.v);
        store.setActive(have.id);
        return have;
      }
      // a trip that is being played would save itself over the newer one
      played = await store.isPlayed(have.id);
      if (now && now.sum === have.cloud.sum && !played) {
        if (!this.untouched(have, link, was)) throw new Error(`${have.name} was just saved in another tab. Try again in a moment.`);
        await this.apply(have, key, r.v, d);
        store.setActive(have.id);
        return have;
      }
    }
    if (store.full)
      throw new Error(
        played
          ? `${have?.name} is being played in another tab, so this trip needs a slot of its own, and all are taken.`
          : "All character slots are taken. Delete one first.",
      );
    if (have) {
      this.fork(have);
      void this.push(have);
    }
    const c = store.add(d);
    this.host.adopt(c.id, d.extra);
    const p = await this.payload(c.id);
    const sum = p?.sum ?? "";
    store.update(c.id, { cloud: { key, rev: r.v.rev, at: r.v.at, sum, sent: [], full: p?.full ?? "" } });
    return c;
  }
}
