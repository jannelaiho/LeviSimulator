import { defineConfig } from "vite";
import { flagsOverride } from "./flagsOverride.ts";

// (perf) Build chunking. Everything except the intro cinematic (dynamic import in main.ts) is needed at
// start-up, so the split is mainly for parallel download + long-term caching: three.js changes rarely,
// the game code daily. Groups are layered bottom-up (higher priority = captured first, and each group
// pulls in its own dependencies), so chunks never import each other in a cycle.
const dir = (...d: string[]) => new RegExp(`[\\\\/]src[\\\\/](${d.join("|")})[\\\\/.]`);

export default defineConfig({
  // Dev and local test builds only: a plain `npm run build` leaves src/flags.ts as written.
  plugins: [flagsOverride()],
  build: {
    // three.js core is a single ~600 kB module that cannot be split further; everything else stays below 500 kB
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "three", test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 30 },
            { name: "three-addons", test: /node_modules[\\/]three[\\/]examples[\\/]/, priority: 29 },
            { name: "core", test: dir("sim", "world", "render", "types"), priority: 20 },
            { name: "npc", test: dir("npc", "fx", "combat"), priority: 16 },
            { name: "player", test: dir("player", "drive", "audio"), priority: 15 },
            { name: "features", test: dir("events", "interiors", "quests", "minigames", "net", "ui"), priority: 10 },
          ],
        },
      },
    },
  },
});
