/** The release this page came from, as the build wrote it into index.html (releaseTag.ts); "dev" in a build that is no release. */
export const BUILD = (typeof document === "undefined" ? null : document.querySelector?.<HTMLMetaElement>('meta[name="release"]')?.content) || "dev";
