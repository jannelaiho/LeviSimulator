import { execFileSync } from "node:child_process";
import path from "node:path";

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

/** "owner/name" of the canonical repository as tools/role.sh gives it, or null when GitHub did not say. */
export function canonicalRepo(game) {
  try {
    return execFileSync("sh", [path.resolve(game, "../tools/role.sh"), "--print-repo"], {
      cwd: game,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    console.log("GitHub did not say which repository is the canonical one, so the main of every remote counts");
    return null;
  }
}
