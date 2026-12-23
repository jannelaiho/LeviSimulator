import type { Feed } from "./feed";
import { Buckets, readObject } from "./limits";
import type { Scores } from "./scores";
import type { ResultAsk, ResultKind } from "./scoresMod";
import { OWNER_HEADERS, ownerLock } from "./ownerLock";

const BODY_MAX = 256;
const tries = new Buckets();

export interface ModEnv {
  FEED: DurableObjectNamespace<Feed>;
  SCORES: DurableObjectNamespace<Scores>;
  MODERATION_KEY?: string;
}

const refuse = (status: number, text: string): Response => new Response(text, { status, headers: OWNER_HEADERS });

const NAME_MAX = 32;
const KINDS: Record<ResultKind, RegExp> = {
  score: /^[a-z0-9.]{1,32}$/i,
  ghost: /^[\w.-]{1,40}$/,
  day: /^\d{1,6}\/[\w.:-]{1,40}$/,
};
const answer = (o: unknown): Response => Response.json(o, { headers: OWNER_HEADERS });
const placeOk = (kind: unknown, place: unknown): kind is ResultKind =>
  typeof kind === "string" && Object.hasOwn(KINDS, kind) && typeof place === "string" && KINDS[kind as ResultKind].test(place);

function askOf(q: URLSearchParams): ResultAsk | null {
  if (q.get("hidden") === "1") return { hidden: true };
  const name = q.get("name")?.trim();
  if (name) return name.length <= NAME_MAX ? { name } : null;
  const kind = q.get("kind");
  const place = q.get("place") ?? "";
  return placeOk(kind, place) ? { kind, place } : null;
}

async function results(req: Request, env: ModEnv, url: URL): Promise<Response> {
  const scores = env.SCORES.get(env.SCORES.idFromName("global"));
  if (req.method === "GET") {
    if (!url.search) return answer(await scores.modLists());
    const ask = askOf(url.searchParams);
    return ask ? answer(await scores.modResults(ask)) : refuse(400, "Bad request");
  }
  if (req.method !== "POST") return refuse(405, "Method not allowed");
  const got = await readObject(req, BODY_MAX);
  if (got.status !== 200) return refuse(400, "Bad request");
  const { kind, place, who, value, hide } = got.body;
  if (!placeOk(kind, place) || typeof who !== "string" || !/^[0-9a-f]{24}$/.test(who) || typeof value !== "number" || typeof hide !== "boolean")
    return refuse(400, "Bad request");
  return (await scores.modResult({ kind, place: place as string, who, value }, hide)) ? answer({ ok: true }) : refuse(404, "Not found");
}

/** The owner's list of photos and comments. It calls methods of the feed and scores objects that no public request can reach. */
export async function moderateRoute(req: Request, env: ModEnv, url: URL): Promise<Response> {
  if (!env.MODERATION_KEY) return refuse(404, "Not found");
  const no = await ownerLock(req, env.MODERATION_KEY, tries);
  if (no) return no;
  const path = url.pathname.replace(/^\/api\/moderate/, "");
  if (path === "/results") return results(req, env, url);
  const feed = env.FEED.get(env.FEED.idFromName("global"));
  if (req.method === "GET") {
    if (!path)
      return Response.json(await feed.modPage(Number(url.searchParams.get("before")) || 0, url.searchParams.get("reported") === "1"), {
        headers: OWNER_HEADERS,
      });
    const im = /^\/(\d{1,9})\.jpg$/.exec(path);
    const img = im && (await feed.modImage(Number(im[1])));
    return img ? new Response(img, { headers: { ...OWNER_HEADERS, "content-type": "image/jpeg" } }) : refuse(404, "Not found");
  }
  if (req.method !== "POST") return refuse(405, "Method not allowed");
  const m = /^\/(\d{1,9})(?:\/comments\/([1-9]\d{0,8}))?$/.exec(path);
  if (!m) return refuse(404, "Not found");
  const got = await readObject(req, BODY_MAX);
  if (got.status !== 200 || typeof got.body.hide !== "boolean") return refuse(400, "Bad request");
  return (await feed.modSet(Number(m[1]), Number(m[2] ?? 0), got.body.hide))
    ? Response.json({ ok: true }, { headers: OWNER_HEADERS })
    : refuse(404, "Not found");
}
