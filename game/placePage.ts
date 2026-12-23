import type { Plugin } from "vite";

interface PagePlace {
  title: string;
  url?: string;
}

const attr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function placeHtml(html: string, place: PagePlace): string {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => `<title>${attr(place.title)}</title>`);
  if (!place.url) return titled;
  const about = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "";
  const tags = [
    ["og:type", "website"],
    ["og:title", attr(place.title)],
    ["og:description", about],
    ["og:url", `${place.url}/`],
    ["og:image", `${place.url}/share.jpg`],
    ["og:image:width", "1200"],
    ["og:image:height", "630"],
  ].map(([k, v]) => `<meta property="${k}" content="${v}" />`);
  return titled.replace("</head>", () => `${tags.join("")}<meta name="twitter:card" content="summary_large_image" /></head>`);
}

export const placePage = (place: PagePlace): Plugin => ({
  name: "place-page",
  transformIndexHtml: (html) => placeHtml(html, place),
});
