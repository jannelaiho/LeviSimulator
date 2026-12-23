import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/** The Content-Security-Policy of the built page: only its own files run as scripts, and the inline ones it was built with. */
export function policyFor(html: string): string {
  const inline = [...html.replaceAll("\r\n", "\n").matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
  );
  return [`script-src ${["'self'", ...inline].join(" ")}`, "worker-src 'self' blob:", "object-src 'none'", "base-uri 'self'"].join("; ");
}

export function pagePolicy(): Plugin {
  return {
    name: "page-policy",
    apply: "build",
    enforce: "post",
    // Vite puts its import map into the page after every transformIndexHtml hook, so the policy is written last of all.
    generateBundle(_, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".html")) continue;
        const html = String(file.source);
        const policy = `<meta http-equiv="Content-Security-Policy" content="${policyFor(html).replaceAll("'", "&#39;")}">`;
        file.source = html.replace(/<head>/, (head) => `${head}\n    ${policy}`);
      }
    },
  };
}
