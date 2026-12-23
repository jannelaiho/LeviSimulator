import { execFileSync } from "node:child_process";

const repoOf = (url) => /([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1].toLowerCase();

/**
 * The commit where `ref` left main. A checkout can have several remotes of the `canonical` repository ("owner/name"), and the main of
 * one may be old: the newest point counts. Without a remote of that repository, or its name, the main of every remote is asked.
 */
export function leftMainAt(dir, ref, canonical) {
  const git = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  const mains = git("remote")
    .split("\n")
    .filter(Boolean)
    .map((name) => ({ name: `refs/remotes/${name}/main`, repo: repoOf(git("remote", "get-url", name)) }))
    .filter(({ name }) => git("for-each-ref", name));
  if (!mains.length) throw new Error("no remote has a main here: give --before <commit>");
  const own = mains.filter(({ repo }) => canonical && repo === canonical.toLowerCase());
  // with several commits after the first, git answers for their union, which is the newest of the points
  return git("merge-base", ref, ...(own.length ? own : mains).map(({ name }) => name));
}
