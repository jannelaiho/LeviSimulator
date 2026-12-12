/**
 * Keeps each character backed up on the server under its short recovery code (worker/saves.ts), and restores one.
 *
 * Writes go out on the game's regular autosave at most every PUSH_EVERY_MS, and sooner when the page is hidden. Every
 * write names the revision it was based on, so the server refuses one made without seeing another device's newer
 * progress. Before a trip starts the device asks for the latest revision: an unchanged device loads it; a device with
 * progress of its own keeps it under a fresh code, so both lines of progress survive. Offline, play goes on and the
 * backup catches up later. It never shows anything during play: a fork is explained on the title screen.
 */
import { packBody, unpackBody, type CharMeta, type CharStore, type CloudLink, type Packed } from "../profiles/store";
import { cleanCloudKey, CLOUD_MAX_DATA, newCloudKey, type CloudHead, type GetReply, type PutReply } from "./proto";

/** how often a playing character is backed up at most (ms) */
const PUSH_EVERY_MS = 4 * 60_000;
/** a hidden page backs up sooner, but not on every tab switch (ms) */
const PUSH_HIDDEN_MS = 30_000;
/** after a failed write, the next try waits this long (ms) */
const RETRY_MS = 2 * 60_000;
/** a keepalive request survives the page closing, but browsers cap its body near 64 kB */
const KEEPALIVE_MAX = 60_000;
const HEAD_TIMEOUT_MS = 3_000;
const GET_TIMEOUT_MS = 10_000;
const PUT_TIMEOUT_MS = 15_000;
/** unanswered writes remembered: more than a phone fails in a row between two answered ones */
const SENT_KEEP = 8;

export interface SyncHost {
  readonly store: CharStore;
  /** what other systems keep for this character outside its save */
  extra(id: string): Record<string, unknown>;
  /** hands a restored character's extra data back to those systems */
  adopt(id: string, extra: Record<string, unknown>): void;
}

type Fetched<T> = { ok: true; v: T } | { ok: false; status: number };

function apiBase(): string {
  const q = new URLSearchParams(location.search).get("server");
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL;
  const ws = q || env;
  if (ws && /^wss?:\/\//.test(ws)) {
    const u = new URL(ws);
    return `${u.protocol === "wss:" ? "https:" : "http:"}//${u.host}/api/save`;
  }
  return "/api/save";
}

/** SHA-256 of a payload, for telling whether this device has progress the backup lacks */
async function digest(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

export class CloudSync {
  /** a line for the title screen after something the player should know about (a fork) */
  note = "";
  private base = apiBase();
  private busy = new Set<string>();
  private last = new Map<string, number>();
  private retryAt = new Map<string, number>();
  private tooBig = new Set<string>();
  readonly works = typeof crypto !== "undefined" && !!crypto.subtle && typeof CompressionStream !== "undefined";

  constructor(private host: SyncHost) {}

  /** the character's code, made on first use */
  ensureLink(c: CharMeta): CloudLink {
    if (c.cloud) return c.cloud;
    const link: CloudLink = { key: newCloudKey(crypto.getRandomValues(new Uint8Array(20))), rev: 0, at: 0, sum: "", sent: [], full: "" };
    this.host.store.update(c.id, { cloud: link });
    return link;
  }

  isBusy(c: CharMeta): boolean {
    return this.busy.has(c.id);
  }
  tooLarge(c: CharMeta): boolean {
    return this.tooBig.has(c.id);
  }

  /**
   * The character as uploaded; `sum`, a checksum of its save, name and look only, decides whether this device has
   * progress of its own (achievements and bests only move with the save, and load lazily, so they stay out of it);
   * `full` covers everything, so data that arrived late is still sent once.
   */
  private async payload(id: string): Promise<{ json: string; sum: string; full: string } | null> {
    const own = this.host.store.packJson(id, {});
    if (own === null) return null;
    const json = this.host.store.packJson(id, this.host.extra(id)) ?? own;
    return { json, sum: await digest(own), full: await digest(json) };
  }

  /**
   * Whether the stored backup is a write of this device's whose reply was lost, or holds exactly this device's save.
   * Matching only what this device sent (not what it last synced) keeps another device's later write of the same save
   * with new achievements from being taken for this one's.
   */
  private mine(link: CloudLink, head: CloudHead, now: string): boolean {
    return !!head.sum && (link.sent.includes(head.sum) || head.sum === now);
  }

  /** takes the stored revision as this device's own; anything newer here goes out with the next backup */
  private adoptHead(c: CharMeta, link: CloudLink, head: CloudHead): void {
    this.host.store.update(c.id, { cloud: { ...link, rev: head.rev, at: head.at, sum: head.sum ?? "", full: "" } });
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
      if (res.status !== 200) return { ok: false, status: res.status };
      return { ok: true, v: (await res.json()) as T };
    } catch {
      return { ok: false, status: 0 };
    }
  }

  /** after each save of a playing character: backs it up when one is due */
  saved(c: CharMeta, hidden: boolean): void {
    if (!this.works || this.tooBig.has(c.id)) return;
    const now = Date.now();
    if (now < (this.retryAt.get(c.id) ?? 0)) return;
    const gap = now - (this.last.get(c.id) ?? 0);
    if (c.cloud?.rev && gap < (hidden ? PUSH_HIDDEN_MS : PUSH_EVERY_MS)) return;
    void this.push(c, hidden);
  }

  /** backs the character up now if it has changed; true when the backup holds this device's progress */
  async push(c: CharMeta, keepalive = false): Promise<boolean> {
    if (!this.works || this.busy.has(c.id)) return false;
    this.busy.add(c.id);
    try {
      for (let tries = 0; tries < 3; tries++) {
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
        // every unanswered write is kept (a few), since a later one may fail outright after an earlier one landed
        const sent = link.sent.includes(p.sum) ? link.sent : [...link.sent, p.sum].slice(-SENT_KEEP);
        this.host.store.update(c.id, { cloud: { ...link, sent } });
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
        if (c.cloud?.key !== link.key) return false;
        if (!r.ok) {
          this.retryAt.set(c.id, Date.now() + RETRY_MS);
          return false;
        }
        if (!r.v.stale) {
          this.host.store.update(c.id, { cloud: { key: link.key, rev: r.v.rev, at: r.v.at, sum: p.sum, sent: [], full: p.full } });
          this.retryAt.delete(c.id);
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
    }
  }

  private fork(c: CharMeta): void {
    this.host.store.update(c.id, { cloud: undefined });
    this.ensureLink(c);
    this.note = `${c.name} was also played on another device. This device's progress now has its own recovery code (Save code in the ⋯ menu); the old code keeps the other device's.`;
  }

  /** before a trip: loads newer progress another device backed up, unless this device has progress of its own */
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
    const now = await this.payload(c.id);
    if (!now) return;
    if (this.mine(link, head.v, now.sum)) return this.adoptHead(c, link, head.v);
    if (now.sum !== link.sum) return this.fork(c);
    const full = await this.call<GetReply>("GET", link.key, GET_TIMEOUT_MS);
    if (!full.ok || !full.v.data || c.cloud?.key !== link.key) return;
    try {
      await this.apply(c, link.key, full.v, await unpackBody(full.v.data));
    } catch (e) {
      console.warn("[cloudsave] the backup could not be read", e);
    }
  }

  private async apply(c: CharMeta, key: string, head: GetReply, d: Packed): Promise<void> {
    this.host.store.replace(c.id, d);
    this.host.adopt(c.id, d.extra);
    const p = await this.payload(c.id);
    const sum = p?.sum ?? "";
    this.host.store.update(c.id, { cloud: { key, rev: head.rev, at: head.at, sum, sent: [], full: p?.full ?? "" } });
  }

  /**
   * Restores the character behind a short code (throws an Error whose message is for the player). A character on this
   * device with the same code is brought up to date if it has nothing unsaved; with progress of its own it keeps that
   * under a fresh code and the backup comes in as a new slot. Local progress is never overwritten.
   */
  async restore(input: string): Promise<CharMeta> {
    if (!this.works) throw new Error("This browser can't reach backups (it needs a secure https page).");
    const key = cleanCloudKey(input);
    if (!key) throw new Error("That isn't a recovery code. It looks like LEVI-XXXXX-XXXXX-XXXXX-XXXXX.");
    const r = await this.call<GetReply>("GET", key, GET_TIMEOUT_MS);
    if (!r.ok) {
      if (r.status === 429) throw new Error("Too many tries. Wait a minute and try again.");
      throw new Error("Couldn't reach the backup server. Check the connection and try again.");
    }
    if (!r.v.rev || !r.v.data) throw new Error("No backup found for that code. Check it for typos.");
    const d = await unpackBody(r.v.data);
    const store = this.host.store;
    const have = store.list.find((c) => c.cloud?.key === key);
    if (have && this.busy.has(have.id)) throw new Error(`${have.name} is still being backed up. Try again in a moment.`);
    if (have?.cloud) {
      const now = await this.payload(have.id);
      // the same revision, or one this device wrote itself: what is here is as new as the backup or newer
      if (have.cloud.rev === r.v.rev || (now && this.mine(have.cloud, r.v, now.sum))) {
        if (have.cloud.rev !== r.v.rev) this.adoptHead(have, have.cloud, r.v);
        store.setActive(have.id);
        return have;
      }
      if (now && now.sum === have.cloud.sum) {
        await this.apply(have, key, r.v, d);
        store.setActive(have.id);
        return have;
      }
    }
    if (store.full) throw new Error("All character slots are taken. Delete one first.");
    if (have) this.fork(have);
    const c = store.add(d);
    this.host.adopt(c.id, d.extra);
    const p = await this.payload(c.id);
    const sum = p?.sum ?? "";
    store.update(c.id, { cloud: { key, rev: r.v.rev, at: r.v.at, sum, sent: [], full: p?.full ?? "" } });
    return c;
  }
}
