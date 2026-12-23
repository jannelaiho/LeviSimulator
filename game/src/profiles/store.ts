import { cleanNick } from "../net/protocol";
import { cleanCharLook, fromWire, randomCharLook, type CharLook } from "./look";
import type { WireLook } from "../net/protocol";
import { CLOUD_KEY_RE, OLD_CODES_KEEP, SENT_KEEP } from "../cloudsave/proto";
import { askTabsToLeave, playedInSomeTab, TAB_KEY, TabSeat } from "./playingTabs";

export const MAX_CHARS = 4;
const INDEX = "levisim.chars.v1";
const OLD_SAVE = "levisim.save.v1";
const OLD_ID = "levisim.net.v1";
const NO_ROOM = "This browser has no room left for the character. Free some space and try again.";
const GONE_KEEP = 20;
const SLOTS_TAKEN = `All ${MAX_CHARS} character slots are taken. Delete one first.`;
const PER_CHAR_KEYS = ["levi.race.results.", "levi.recap.mark.", "levi.voice.dnd.", "levi.tokkatutka.lies.", TAB_KEY];
const saveKey = (id: string) => `levisim.char.${id}.save`;

export interface CharMeta {
  id: string;
  name: string;
  look: CharLook;
  created: number;
  played: number;
  sum?: { day: number; money: number; levels: Record<string, number> };
  cloud?: CloudLink;
}

export interface CloudLink {
  key: string;
  rev: number;
  at: number;
  sum: string;
  sent: string[];
  full: string;
  /** a new code after a split from another device, kept until the title screen has told the player */
  untold?: true;
  /** the codes this device left at a split, where the other trips still are */
  old?: string[];
}

export interface Packed {
  name: string;
  look: CharLook;
  save: string | null;
  extra: Record<string, unknown>;
}
interface Index {
  v: 1;
  active: string | null;
  list: CharMeta[];
  /** Ids deleted lately, so that a tab still holding one does not write it back. */
  gone?: string[];
}

let refusalSaid = false;

const ls = {
  get: (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): boolean => {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch (e) {
      if (!refusalSaid) console.warn("[profiles] the browser refused to save", e);
      refusalSaid = true;
      return false;
    }
  },
  del: (k: string): void => {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

const newId = (): string => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

function readIndex(): Index | null {
  try {
    const raw = JSON.parse(ls.get(INDEX) ?? "null") as Index | null;
    if (!raw || raw.v !== 1 || !Array.isArray(raw.list)) return null;
    raw.list = raw.list
      .filter((c) => c && typeof c.id === "string")
      .map((c) => ({ ...c, name: cleanNick(c.name) || "Skier", look: cleanCharLook(c.look), cloud: cleanLink(c.cloud) }));
    raw.gone = Array.isArray(raw.gone) ? raw.gone.filter((id) => typeof id === "string") : [];
    return raw;
  } catch {
    return null;
  }
}

export class CharStore {
  private idx: Index;
  private unwritten = new Map<string, Partial<CharMeta>>();
  private removed = new Set<string>();
  private unkept = new Set<string>();
  private here: string | null = null;
  private seat: TabSeat | null = null;
  private over = false;
  /** Each character's save as this page last read or wrote it. */
  private known = new Map<string, string | null>();
  /** Returns whether the last save was kept. */
  onAsked: (() => boolean) | null = null;
  onTaken: ((id: string, saved: boolean) => void) | null = null;
  migrated = false;

  constructor() {
    this.idx = this.load();
    for (const c of this.idx.list) this.known.set(c.id, this.readSave(c.id));
  }

  /** The character on the slopes in this tab, who outlives a delete in another one. */
  get playing(): string | null {
    return this.here;
  }
  set playing(id: string | null) {
    if (id === this.here) return;
    this.seat?.leave();
    this.here = id;
    this.seat = id ? new TabSeat(id, { asked: () => this.handOver(), lost: () => this.giveUp() }) : null;
  }
  /** Another tab started the character of this one, so everything this page remembers is old. */
  get taken(): boolean {
    if (!this.over && this.seat && !this.seat.mine) this.giveUp();
    return this.over;
  }
  private handOver(): void {
    if (this.taken) return;
    let saved = false;
    try {
      saved = this.onAsked?.() ?? true;
    } finally {
      this.giveUp(saved);
    }
  }
  private giveUp(saved = true): void {
    const id = this.here;
    if (this.over || !id) return;
    this.over = true;
    this.seat?.leave();
    // a save in the middle of a step may be what noticed it
    queueMicrotask(() => this.onTaken?.(id, saved));
  }
  askOtherTabs(id: string): Promise<void> {
    return askTabsToLeave(id);
  }
  /** Whether what this page remembers beside the saves is older than what another tab wrote. */
  get outdated(): boolean {
    if (this.taken) return true;
    if (this.here) return false;
    this.refresh();
    return this.idx.list.some((c) => this.playedElsewhere(c.id));
  }
  playedElsewhere(id: string): boolean {
    return this.readSave(id) !== (this.known.get(id) ?? null);
  }
  async isPlayed(id: string): Promise<boolean> {
    return id === this.here || playedInSomeTab(id);
  }

  private load(): Index {
    let idx = readIndex();
    if (idx) {
      if (!idx.list.some((c) => c.id === idx!.active)) idx.active = idx.list[0]?.id ?? null;
      return idx;
    }
    idx = { v: 1, active: null, list: [] };
    const old = ls.get(OLD_SAVE);
    let nick = "";
    let look: CharLook | null = null;
    try {
      const id = JSON.parse(ls.get(OLD_ID) ?? "{}") as { nick?: string; look?: WireLook };
      nick = cleanNick(id.nick);
      if (Array.isArray(id.look) && id.look.length >= 7) look = fromWire(id.look);
    } catch {}
    if (old) {
      const c: CharMeta = { id: newId(), name: nick || "Skier", look: look ?? randomCharLook(), created: Date.now(), played: Date.now() };
      idx.list.push(c);
      idx.active = c.id;
      ls.set(saveKey(c.id), old);
      this.migrated = true;
    }
    this.idx = idx;
    this.write();
    return idx;
  }

  private write(): void {
    if (!ls.set(INDEX, JSON.stringify(this.idx))) return;
    this.unwritten.clear();
    this.removed.clear();
  }

  /** Other tabs share the stored list: take in what they did, then lay what this tab could not write yet on top. */
  refresh(): void {
    const disk = readIndex();
    if (!disk) return;
    const theirs = new Map(disk.list.map((c) => [c.id, c]));
    const gone = new Set(disk.gone);
    const list = this.idx.list.filter((c) => theirs.has(c.id) || c.id === this.playing || !gone.has(c.id));
    for (const c of list) Object.assign(c, theirs.get(c.id), this.unwritten.get(c.id));
    for (const c of disk.list) if (!this.removed.has(c.id) && !list.some((k) => k.id === c.id)) list.push(c);
    this.idx.list = list;
    this.idx.gone = [...gone, ...this.removed].filter((id) => !list.some((c) => c.id === id)).slice(-GONE_KEEP);
  }

  private change(id: string, patch: Partial<CharMeta>): void {
    this.refresh();
    const c = this.idx.list.find((x) => x.id === id);
    if (!c) return;
    Object.assign(c, patch);
    this.unwritten.set(id, { ...this.unwritten.get(id), ...patch });
    this.write();
  }

  isStored(id: string): boolean {
    return !!readIndex()?.list.some((c) => c.id === id);
  }

  /** Also the characters other tabs have made since this page last looked. */
  ids(): string[] {
    this.refresh();
    return this.idx.list.map((c) => c.id);
  }

  get list(): readonly CharMeta[] {
    return this.idx.list;
  }
  get active(): CharMeta | null {
    return this.idx.list.find((c) => c.id === this.idx.active) ?? null;
  }
  get full(): boolean {
    return this.idx.list.length >= MAX_CHARS;
  }
  setActive(id: string): void {
    if (this.idx.list.some((c) => c.id === id)) {
      this.refresh();
      this.idx.active = id;
      this.write();
    }
  }

  create(name: string, look: CharLook): CharMeta | null {
    this.refresh();
    if (this.full) return null;
    const c: CharMeta = { id: newId(), name: cleanNick(name) || "Skier", look, created: Date.now(), played: 0 };
    this.idx.list.push(c);
    this.idx.active = c.id;
    this.write();
    return c;
  }
  update(id: string, patch: Partial<Pick<CharMeta, "name" | "look" | "sum" | "played" | "cloud">>): void {
    const { name, ...rest } = patch;
    const nick = cleanNick(name);
    this.change(id, nick ? { ...rest, name: nick } : rest);
  }
  remove(id: string): void {
    this.refresh();
    this.idx.list = this.idx.list.filter((c) => c.id !== id);
    this.idx.gone = [...(this.idx.gone ?? []), id].slice(-GONE_KEEP);
    this.unwritten.delete(id);
    this.removed.add(id);
    this.clearSave(id);
    for (const k of PER_CHAR_KEYS) ls.del(k + id);
    if (this.idx.active === id) this.idx.active = this.idx.list[0]?.id ?? null;
    this.write();
  }

  readSave(id: string): string | null {
    return ls.get(saveKey(id));
  }
  writeSave(id: string, json: string): boolean {
    const kept = !this.taken && ls.set(saveKey(id), json);
    if (kept) {
      this.unkept.delete(id);
      this.known.set(id, json);
    } else this.unkept.add(id);
    return kept;
  }
  /** Whether the last save of that character reached the disk. */
  isKept(id: string): boolean {
    return !this.unkept.has(id);
  }
  clearSave(id: string): void {
    this.unkept.delete(id);
    this.known.delete(id);
    ls.del(saveKey(id));
  }

  packJson(id: string, extra: Record<string, unknown>): string | null {
    const c = this.idx.list.find((x) => x.id === id);
    if (!c) return null;
    const save = this.readSave(id);
    // floats rounded to cm / centi-units: the long tails of the doubles are most of the compressed size
    const round = (_k: string, v: unknown) => (typeof v === "number" && !Number.isInteger(v) && Number.isFinite(v) ? Math.round(v * 100) / 100 : v);
    return JSON.stringify({ v: 1, name: c.name, look: c.look, save: save ? JSON.parse(save) : null, extra }, round);
  }

  async exportCode(id: string, extra: Record<string, unknown> = {}): Promise<string> {
    const json = this.packJson(id, extra);
    if (json === null) throw new Error("no such character");
    const body = await packBody(json);
    return `LEVI1.${body}.${sum(body)}`;
  }

  async decodeCode(code: string): Promise<Packed> {
    const m = /^LEVI1\.([A-Za-z0-9_-]+)\.([a-z0-9]{1,8})$/.exec(code.replace(/\s+/g, ""));
    if (!m) throw new Error("That doesn't look like a character code (it starts with LEVI1.).");
    if (sum(m[1]) !== m[2]) throw new Error("The code is damaged: a character is missing or changed.");
    return unpackBody(m[1]);
  }

  add(d: Packed): CharMeta {
    if (this.full) throw new Error(SLOTS_TAKEN);
    const before = this.idx.active;
    const c = this.create(d.name, d.look);
    if (!c) throw new Error(SLOTS_TAKEN);
    if (d.save && !this.writeSave(c.id, d.save)) {
      this.remove(c.id);
      if (before) this.setActive(before);
      throw new Error(NO_ROOM);
    }
    this.change(c.id, { played: Date.now() });
    return c;
  }

  replace(id: string, d: Packed): void {
    const c = this.idx.list.find((x) => x.id === id);
    if (!c) return;
    if (d.save) {
      if (!this.writeSave(id, d.save)) throw new Error(NO_ROOM);
    } else this.clearSave(id);
    this.change(id, { name: d.name, look: d.look });
  }

  async importCode(code: string): Promise<{ c: CharMeta; extra: Record<string, unknown> }> {
    if (this.full) throw new Error(SLOTS_TAKEN);
    const d = await this.decodeCode(code);
    return { c: this.add(d), extra: d.extra };
  }
}

export async function packBody(json: string): Promise<string> {
  return b64url(await deflate(new TextEncoder().encode(json)));
}

export async function unpackBody(body: string): Promise<Packed> {
  if (body.length > 400_000) throw new Error("The code is too long.");
  let o: { v?: number; name?: string; look?: unknown; save?: unknown; extra?: unknown };
  try {
    o = JSON.parse(new TextDecoder().decode(await inflate(unb64url(body))));
  } catch {
    throw new Error("The code could not be read.");
  }
  if (o.v !== 1) throw new Error("The code is from a newer version of the game.");
  const save = o.save && typeof o.save === "object" ? JSON.stringify(o.save) : null;
  if (save && save.length > 2_000_000) throw new Error("The save in the code is too large.");
  const extra = o.extra && typeof o.extra === "object" && !Array.isArray(o.extra) ? (o.extra as Record<string, unknown>) : {};
  return { name: cleanNick(o.name) || "Skier", look: cleanCharLook(o.look), save, extra };
}

function cleanLink(x: unknown): CloudLink | undefined {
  if (!x || typeof x !== "object") return undefined;
  const o = x as Partial<CloudLink>;
  if (typeof o.key !== "string" || !CLOUD_KEY_RE.test(o.key)) return undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const old = Array.isArray(o.old) ? o.old.filter((k): k is string => typeof k === "string" && CLOUD_KEY_RE.test(k)).slice(-OLD_CODES_KEEP) : [];
  return {
    key: o.key,
    rev: n(o.rev),
    at: n(o.at),
    sum: str(o.sum),
    sent: Array.isArray(o.sent) ? o.sent.filter((x): x is string => typeof x === "string").slice(0, SENT_KEEP) : [],
    full: str(o.full),
    ...(o.untold === true ? { untold: true as const } : {}),
    ...(old.length ? { old } : {}),
  };
}

function sum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36).slice(0, 6);
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const deflate = (d: Uint8Array) => pipe(d, new CompressionStream("deflate-raw"));
const inflate = (d: Uint8Array) => pipe(d, new DecompressionStream("deflate-raw"));

function b64url(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
