import type { Plugin } from "vite";

/** Letters, digits, dots and dashes only: the server refuses a release name with anything else in it. */
export const releaseName = (version: string | undefined): string =>
  (version ?? "")
    .trim()
    .replace(/[^\w.-]+/g, "-")
    .slice(0, 16);

export function releaseTag(name = releaseName(process.env.VITE_RELEASE_VERSION)): Plugin {
  return {
    name: "release-tag",
    transformIndexHtml: () => (name ? [{ tag: "meta", attrs: { name: "release", content: name }, injectTo: "head-prepend" }] : []),
  };
}
