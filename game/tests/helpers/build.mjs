import "./shortStacks.mjs";
import { build as esbuild } from "esbuild";
import { fileURLToPath } from "node:url";

// a unit test started by itself gets the same day as under unit.mjs; other scripts that bundle keep the real one
if (process.argv[1]?.endsWith("-unit.mjs")) await import("./ordinaryDay.mjs");

// files under places/ resolve packages from the repository root, which has no node_modules
const NODE_MODULES = fileURLToPath(new URL("../../node_modules", import.meta.url));

export const build = (options) => esbuild({ nodePaths: [NODE_MODULES], ...options });
