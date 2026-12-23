import type { Plugin } from "vite";

interface PagePlace {
  title: string;
  url?: string;
}

const attr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function withPreview(html: string, place: PagePlace): string {
  if (!place.url) return html;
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
  return html.replace("</head>", () => `${tags.join("")}<meta name="twitter:card" content="summary_large_image" /></head>`);
}

export const linkPreview = (place: PagePlace): Plugin => ({
  name: "link-preview",
  transformIndexHtml: (html) => withPreview(html, place),
});
