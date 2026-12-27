# Bringing back players' cloud saves

For the owner and an agent working for them. Use this when backups under recovery codes were lost or damaged on the
server. Every step that touches the live game needs the owner's go-ahead in that session.

Cloudflare keeps 30 days of history for each Durable Object. The only way in that
Cloudflare documents is code running inside the object. It rewinds the **whole** object, so the steps below go back, copy the lost and damaged
saves to a side object, return to the present, and put only those saves back. Everyone who played on keeps their newer save.

**Do not just rewind and stay there.** Every player who played on since then would lose the newer backup, and their game would
move to a new recovery code, because the server's save no longer matches the one it wrote last.

## Before anything else

- Write down the time the saves were last good, in UTC, and stop what is breaking them (go back a version, `release` skill).
- Hurry only for the 30 days. A player's own device still has the character, and it uploads a **lost** save again by
  itself the next time they play. A **damaged** save stays damaged until that player's next backup.
- This does not help if the Cloudflare account, the Worker or the `Saves` class is gone: the history goes with them.

## Steps

1. On a branch, add `game/worker/rescue.ts` ([below](#the-two-files)). In `game/worker/index.ts` replace
   `export { Saves } from "./saves";` with

   ```ts
   export { Saves } from "./rescue";
   import { rescueRoute } from "./rescue";
   ```

   and above the `/api/health` line add

   ```ts
   if (url.pathname === "/api/rescue") return rescueRoute(req, env);
   ```

   This also pauses backups: players keep playing, and their game tries again later.
2. Open the pull request, get it reviewed and merged, and wait until it is live. `curl https://HOST/api/save` answers
   `Backups are paused for a moment.`
3. Save `restore.mjs` ([below](#the-two-files)) in an empty folder outside the repository. The owner sets `MODERATION_KEY` (the Worker
   secret of that name) in their own terminal; an agent never sees it. If the live game has no such secret, `/api/rescue` answers 404: set one first.
4. Look first. This goes back, counts, and returns without changing a save:

   ```sh
   node restore.mjs https://HOST 2026-12-27T12:00:30Z --look
   ```

   Read "the newest save there is from". Cloudflare goes to a point **up to about 2 minutes before** the time you give, so give a time
   as late as possible but before the damage. If "too new to be there" is not 0, those saves were first made after that point and cannot
   be checked. Try other times freely.
5. Run it again without `--look`. It must end with `put back: N of N`.
   A save that a player's game overwrote with bad data counts as "played on" and is left alone. To bring such a save back
   too, add `--also id,id` (the `id` column of `saves`, which is `cloudId(code)` in `game/src/cloudsave/proto.ts`).
6. If a run stops half way, the live saves may still be in the past: run `node restore.mjs https://HOST --back` in the same folder at once. The
   bookmark it returns to is in `restore-undo.txt` and was printed.
7. Revert the pull request and merge that, so that backups run again and the door is gone. Check that `curl https://HOST/api/save` answers `Bad code`.

## What was tried

On 27 December 2026, on a branch preview with its own empty storage and made-up characters only (issue 3900):

- **Two saves deleted and two damaged,** while two others were played on: the four came back with exactly the bytes they had,
  the newer ones stayed. The run took 3 seconds.
- **All 12 saves deleted:** all 12 came back with the same bytes and revisions. One was a character made in the real game: a new
  browser loaded it by its recovery code, and its own browser played on and backed up under the same code.
- **A run that broke half way,** with the saves left in the past: `--back` returned them to the present, and the next run worked.
- **How exact the time is:** points came about 2 minutes apart while saves were written every 3 seconds, and nothing in between could be reached. One made-up
  save, written a minute before it was damaged, could not be brought back for that reason.

Not tried: history older than a few minutes, thousands of saves, and the live game. The files below differ from the ones used on the preview in three
small ways: the door asks for the owner's key, the pause is built in instead of a constant, and error texts are cut short. The key, the pause and the door were tried on a local
server, which has no history to go back to.

## The two files

`game/worker/rescue.ts`:

```ts
import { Buckets, readObject } from "./limits";
import { OWNER_HEADERS, ownerLock } from "./ownerLock";
import { err } from "./reply";
import { Saves as PlainSaves } from "./saves";

const PAGE = 200;
const tries = new Buckets();

type Row = { id: string; rev: number; at: number; sum: string; data: string };
type Entry = { id: string; rev: number; at: number; hash: string };

async function hashOf(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}

export class Saves extends PlainSaves {
  override async fetch(): Promise<Response> {
    return err(503, "Backups are paused for a moment.");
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

  forget(): void {
    this.ctx.storage.sql.exec(`DELETE FROM saves`);
  }
}

export async function rescueRoute(req: Request, env: Env): Promise<Response> {
  const key = (env as { MODERATION_KEY?: string }).MODERATION_KEY;
  if (!key) return new Response("Not found", { status: 404 });
  const no = await ownerLock(req, key, tries);
  if (no) return no;
  const got = await readObject(req, 20_000);
  if (got.status !== 200) return err(400, "Bad request");
  const { step, after, at, bookmark, ids } = got.body as { step?: string; after?: string; at?: number; bookmark?: string; ids?: string[] };
  const saves = env.SAVES as DurableObjectNamespace<Saves>;
  const live = saves.get(saves.idFromName("global"));
  const aside = saves.get(saves.idFromName("rescue"));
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
```

`restore.mjs`:

```js
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const [host, time, ...rest] = process.argv.slice(2);
const also = rest.includes("--also") ? rest[rest.indexOf("--also") + 1].split(",") : [];
const key = process.env.MODERATION_KEY ?? "";
const note = "restore-undo.txt";
const good = Date.parse(time);

async function ask(body) {
  const res = await fetch(`${host}/api/rescue`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${body.step}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
async function list() {
  const all = new Map();
  for (let after = ""; ; ) {
    const page = await ask({ step: "list", after });
    for (const r of page) all.set(r.id, r);
    if (!page.length) return all;
    after = page.at(-1).id;
  }
}
async function goTo(bookmark) {
  const undo = await ask({ step: "rewind", bookmark });
  if (!existsSync(note)) writeFileSync(note, undo);
  await ask({ step: "restart" });
  if (bookmark === readFileSync(note, "utf8")) rmSync(note);
  return undo;
}
async function inParts(step, ids) {
  let n = 0;
  for (let i = 0; i < ids.length; i += 50) n += await ask({ step, ids: ids.slice(i, i + 50) });
  if (n !== ids.length) throw new Error(`${step}: ${n} of ${ids.length} saves`);
}
const same = (a, b) => a.size === b.size && [...a].every(([id, r]) => JSON.stringify(r) === JSON.stringify(b.get(id)));

if (host && time === "--back") {
  await ask({ step: "rewind", bookmark: readFileSync(note, "utf8") });
  await ask({ step: "restart" });
  rmSync(note);
  console.log("back at the present");
  process.exit();
}
if (!(good < Date.now())) throw new Error("give the last good time, such as 2026-12-27T12:00:30Z");
if (existsSync(note)) throw new Error(`an earlier run did not finish: run with --back first (${readFileSync(note, "utf8")})`);

const now = await list();
console.log(`now: ${now.size} saves`);
const undo = await goTo(await ask({ step: "bookmark", at: good }));
console.log(`gone back; to return by hand: ${undo}`);
const then = await list();
const lost = [...then.keys()].filter((id) => !now.has(id));
const damaged = [...then.values()].filter((r) => now.get(r.id)?.rev === r.rev && now.get(r.id).hash !== r.hash).map((r) => r.id);
const newer = [...then.values()].filter((r) => now.has(r.id) && now.get(r.id).rev !== r.rev).map((r) => r.id);
const stamp = (ms) => new Date(ms).toISOString();
console.log(`asked for ${stamp(good)}; the newest save there is from ${stamp(Math.max(0, ...[...then.values()].map((r) => r.at)))}`);
console.log(`too new to be there, so not checked: ${[...now.keys()].filter((id) => !then.has(id)).length}`);
console.log(`then: ${then.size} saves; lost since ${lost.length}, damaged ${damaged.length}, played on ${newer.length}`);
const wanted = rest.includes("--look") ? [] : [...new Set([...lost, ...damaged, ...also.filter((id) => then.has(id))])];
await inParts("setAside", wanted);
await goTo(undo);
if (!same(await list(), now)) throw new Error("the saves are not as they were before; stop and look");
console.log("back at the present, nothing changed");
await inParts("putBack", wanted);
const end = await list();
const bad = wanted.filter((id) => end.get(id)?.hash !== then.get(id).hash);
console.log(`put back: ${wanted.length - bad.length} of ${wanted.length}; now ${end.size} saves`);
if (bad.length) throw new Error(`not right: ${bad.join(" ")}`);
await ask({ step: "forget" });
```
