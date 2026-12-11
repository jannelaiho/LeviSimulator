/**
 * A link to one webcam, /cam/<id>: the game's own page, with the camera named in its title and its Open Graph
 * tags, so a chat app (Slack, …) unfurls it with the camera's name and its still picture, /webcams/<id>.jpg (made
 * by tools/webcam-stills.mjs). The page itself opens straight on that camera (src/webcams). Not a camera we know:
 * the plain game page.
 */
import { CAM_NAMES, camFromPath } from "../src/webcams/names";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function camLink(req: Request, assets: Fetcher): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/cam/")) return null;
  const page = await assets.fetch(new Request(new URL("/", url), req));
  const id = camFromPath(url.pathname);
  if (!id || !page.ok) return page;
  const [name, what] = CAM_NAMES[id];
  const title = `Levi webcam: ${name}`;
  const tags = [
    ["og:type", "website"],
    ["og:site_name", "Levi Simulator"],
    ["og:title", title],
    ["og:description", `${what}. Live from Levi Simulator, the comedic ski and après-ski game: watch who is out there right now.`],
    ["og:url", `${url.origin}${url.pathname}`],
    ["og:image", `${url.origin}/webcams/${id}.jpg`],
    ["og:image:width", "1200"],
    ["og:image:height", "630"],
  ]
    .map(([k, v]) => `<meta property="${k}" content="${esc(v)}" />`)
    .join("");
  const out = new HTMLRewriter()
    .on("title", { element: (e) => void e.setInnerContent(title) })
    .on("head", { element: (e) => void e.append(`${tags}<meta name="twitter:card" content="summary_large_image" />`, { html: true }) })
    .transform(page);
  const res = new Response(out.body, out);
  // the page names hashed /assets files, so it must not outlive a deploy in the browser's cache
  res.headers.set("cache-control", "no-cache");
  return res;
}
