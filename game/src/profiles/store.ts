/**
 * Character slots in localStorage: up to MAX_CHARS characters per browser, each with its own
 * look and its own save (the whole SimState: money, position, inventory, quests, stats, skills).
 *
 *   levisim.chars.v1          { v, active, list: CharMeta[] }
 *   levisim.char.<id>.save    serialize(SimState)
 *
 * Migration: the first time this runs, the old single save (levisim.save.v1) and the old net identity
 * (nickname + outfit, levisim.net.v1) become character 1. The old keys are left in place as a backup.
 *
 * Offline code: "LEVI1." + base64url(deflate-raw(JSON { v, name, look, save, extra })) + "." + checksum, where extra
 * holds what other systems keep per character outside the save (achievements, personal bests; Profiles.carry).
 * The same body is what the backup under a character's short recovery code stores (src/cloudsave).
 */
import { cleanNick } from "../net/protocol";
import { cleanCharLook, fromWire, randomCharLook, type CharLook } from "./look";
import type { WireLook } from "../net/protocol";
import { CLOUD_KEY_RE, SENT_KEEP } from "../cloudsave/proto";

export const MAX_CHARS = 4;
const INDEX = "levisim.chars.v1";
const OLD_SAVE = "levisim.save.v1";
const OLD_ID = "levisim.net.v1";
const saveKey = (id: string) => `levisim.char.${id}.save`;

export interface CharMeta {
  id: string;
  name: string;
  look: CharLook;
  created: number;
  /** last time played (ms) */
  played: number;
  sum?: { day: number; money: number; levels: Record<string, number> };
  /** the character's backup under its short recovery code (src/cloudsave) */
  cloud?: CloudLink;
}

export interface CloudLink {
  /** the code's 20 characters */
  key: string;
  /** the server revision this device last wrote or loaded; 0 before the first write */
  rev: number;
  /** when that happened (ms) */
  at: number;
  /** checksum of the save, name and look at that moment: a different one now means progress not backed up yet */
  sum: string;
  /** the same checksum of each write sent since the last answered one: a server holding one holds this device's write */
  sent: string[];
  /** checksum of everything last written, achievements and bests included (they load later than the save) */
  full: string;
}

/** A character as carried by a code: what is needed to add it to a device. */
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
}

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
    } catch {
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

export class CharStore {
  private idx: Index;
  migrated = false;

  constructor() {
    this.idx = this.load();
  }

  private load(): Index {
    let idx: Index | null = null;
    try {
      const raw = JSON.parse(ls.get(INDEX) ?? "null") as Index | null;
      if (raw && raw.v === 1 && Array.isArray(raw.list)) idx = raw;
    } catch {}
    if (idx) {
      idx.list = idx.list
        .filter((c) => c && typeof c.id === "string")
        .slice(0, MAX_CHARS)
        .map((c) => ({ ...c, name: cleanNick(c.name) || "Skier", look: cleanCharLook(c.look), cloud: cleanLink(c.cloud) }));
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
    this.flush();
    return idx;
  }

  private flush(): void {
    ls.set(INDEX, JSON.stringify(this.idx));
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
      this.idx.active = id;
      this.flush();
    }
  }

  create(name: string, look: CharLook): CharMeta | null {
    if (this.full) return null;
    const c: CharMeta = { id: newId(), name: cleanNick(name) || "Skier", look, created: Date.now(), played: 0 };
    this.idx.list.push(c);
    this.idx.active = c.id;
    this.flush();
    return c;
  }
  update(id: string, patch: Partial<Pick<CharMeta, "name" | "look" | "sum" | "played" | "cloud">>): void {
    const c = this.idx.list.find((x) => x.id === id);
    if (!c) return;
    if (patch.name !== undefined) c.name = cleanNick(patch.name) || c.name;
    if (patch.look) c.look = patch.look;
    if (patch.sum) c.sum = patch.sum;
    if (patch.played !== undefined) c.played = patch.played;
    if ("cloud" in patch) c.cloud = patch.cloud;
    this.flush();
  }
  remove(id: string): void {
    this.idx.list = this.idx.list.filter((c) => c.id !== id);
    ls.del(saveKey(id));
    if (this.idx.active === id) this.idx.active = this.idx.list[0]?.id ?? null;
    this.flush();
  }

  readSave(id: string): string | null {
    return ls.get(saveKey(id));
  }
  writeSave(id: string, json: string): boolean {
    return ls.set(saveKey(id), json);
  }
  clearSave(id: string): void {
    ls.del(saveKey(id));
  }

  /** the character as one JSON text, floats rounded; null when there is no such character */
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

  /** adds the character as a new slot (the caller checks there is room) */
  add(d: Packed): CharMeta {
    if (this.full) throw new Error(`All ${MAX_CHARS} character slots are taken. Delete one first.`);
    const c = this.create(d.name, d.look)!;
    if (d.save) this.writeSave(c.id, d.save);
    c.played = Date.now();
    this.flush();
    return c;
  }

  /** puts a newer copy of the same character in place: name, look and save (the caller decided nothing is lost) */
  replace(id: string, d: Packed): void {
    const c = this.idx.list.find((x) => x.id === id);
    if (!c) return;
    c.name = d.name;
    c.look = d.look;
    if (d.save) this.writeSave(id, d.save);
    else this.clearSave(id);
    this.flush();
  }

  async importCode(code: string): Promise<{ c: CharMeta; extra: Record<string, unknown> }> {
    if (this.full) throw new Error(`All ${MAX_CHARS} character slots are taken. Delete one first.`);
    const d = await this.decodeCode(code);
    return { c: this.add(d), extra: d.extra };
  }
}

/** a JSON text as the base64url deflate-raw body that codes and backups carry */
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
  return {
    key: o.key,
    rev: n(o.rev),
    at: n(o.at),
    sum: str(o.sum),
    sent: Array.isArray(o.sent) ? o.sent.filter((x): x is string => typeof x === "string").slice(0, SENT_KEEP) : [],
    full: str(o.full),
  };
}

/** the offline code's checksum (FNV-1a, base36): catches a mistyped or cut code */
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
