import "./shortStacks.mjs";
import { build as esbuild } from "esbuild";
import { fileURLToPath } from "node:url";

// files under places/ resolve packages from the repository root, which has no node_modules
const NODE_MODULES = fileURLToPath(new URL("../../node_modules", import.meta.url));

export const build = (options) => esbuild({ nodePaths: [NODE_MODULES], ...options });
