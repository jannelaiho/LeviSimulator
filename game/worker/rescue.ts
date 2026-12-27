import { Buckets, readObject } from "./limits";
import { OWNER_HEADERS, ownerLock } from "./ownerLock";
import { err } from "./reply";
import { Saves as PlainSaves } from "./saves";

const PAUSED: boolean = false;
const PAGE = 200;
const tries = new Buckets();

type Row = { id: string; rev: number; at: number; sum: string; data: string };
type Entry = { id: string; rev: number; at: number; hash: string };

async function hashOf(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

export class Saves extends PlainSaves {
  override async fetch(req: Request): Promise<Response> {
    return PAUSED ? err(503, "Backups are paused for a moment.") : super.fetch(req);
  }

  async list(after: string): Promise<Entry[]> {
    const rows = this.ctx.storage.sql.exec<Row>(`SELECT * FROM saves WHERE id > ? ORDER BY id LIMIT ?`, after, PAGE).toArray();
    return Promise.all(rows.map(async (r) => ({ id: r.id, rev: r.rev, at: r.at, hash: await hashOf(`${r.sum} ${r.data}`) })));
  }

  bookmark(at: number): Promise<string> {
    return at ? this.ctx.storage.getBookmarkForTime(at) : this.ctx.storage.getCurrentBookmark();
  }

  rewind(bookmark: string): Promise<string> {
    return this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
  }

  restart(): void {
    this.ctx.abort("restart to restore saves");
  }

  rows(ids: string[]): Row[] {
    return ids.flatMap((id) => this.ctx.storage.sql.exec<Row>(`SELECT * FROM saves WHERE id = ?`, id).toArray());
  }

  /** A save still there keeps its rev, or its player's device would take the repair for another device's write and split off under a new code. */
  putBack(rows: Row[]): number {
    for (const r of rows)
      this.ctx.storage.sql.exec(
        `INSERT INTO saves(id, rev, at, sum, data) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET sum = excluded.sum, data = excluded.data`,
        r.id,
        r.rev,
        r.at,
        r.sum,
        r.data,
      );
    return rows.length;
  }

  async forget(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export interface RescueEnv {
  SAVES: DurableObjectNamespace<Saves>;
  MODERATION_KEY?: string;
}

export async function rescueRoute(req: Request, env: RescueEnv): Promise<Response> {
  if (!env.MODERATION_KEY) return new Response("Not found", { status: 404 });
  const no = await ownerLock(req, env.MODERATION_KEY, tries);
  if (no) return no;
  return rescue(req, env);
}

export async function rescue(req: Request, env: RescueEnv): Promise<Response> {
  const got = await readObject(req, 20_000);
  if (got.status !== 200) return err(400, "Bad request");
  const { step, after, at, bookmark, ids } = got.body as { step?: string; after?: string; at?: number; bookmark?: string; ids?: string[] };
  const live = env.SAVES.get(env.SAVES.idFromName("global"));
  const aside = env.SAVES.get(env.SAVES.idFromName("rescue"));
  const answer = (o: unknown): Response => Response.json(o, { headers: OWNER_HEADERS });
  switch (step) {
    case "list":
      return answer(await live.list(after ?? ""));
    case "bookmark":
      return answer(await live.bookmark(at ?? 0));
    case "rewind": {
      if (!bookmark) return err(400, "No bookmark");
      return answer(await live.rewind(bookmark));
    }
    case "restart":
      try {
        await live.restart();
      } catch (e) {
        return answer(String(e));
      }
      return answer("no restart seen");
    case "setAside":
      return answer(await aside.putBack(await live.rows(ids ?? [])));
    case "putBack":
      return answer(await live.putBack(await aside.rows(ids ?? [])));
    case "forget":
      await aside.forget();
      return answer("ok");
  }
  return err(400, "No such step");
}
