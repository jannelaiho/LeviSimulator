import type { Feed } from "./feed";
import { Buckets, readObject } from "./limits";
import { OWNER_HEADERS, ownerLock } from "./ownerLock";

const BODY_MAX = 256;
const tries = new Buckets();

export interface ModEnv {
  FEED: DurableObjectNamespace<Feed>;
  MODERATION_KEY?: string;
}

const refuse = (status: number, text: string): Response => new Response(text, { status, headers: OWNER_HEADERS });

/** The owner's list of photos and comments. It calls methods of the feed object that no public request can reach. */
export async function moderateRoute(req: Request, env: ModEnv, url: URL): Promise<Response> {
  if (!env.MODERATION_KEY) return refuse(404, "Not found");
  const no = await ownerLock(req, env.MODERATION_KEY, tries);
  if (no) return no;
  const feed = env.FEED.get(env.FEED.idFromName("global"));
  const path = url.pathname.replace(/^\/api\/moderate/, "");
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
