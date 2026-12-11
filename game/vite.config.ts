import { defineConfig } from "vite";
import { flagsOverride } from "./flagsOverride.ts";

// Everything except the intro cinematic is needed at start-up, so the split is mainly for parallel
// downloads and long-term caching. Higher-priority groups claim their modules before lower-priority
// groups, keeping related code together without creating dependency cycles.
const dir = (...d: string[]) => new RegExp(`[\\\\/]src[\\\\/](${d.join("|")})[\\\\/.]`);

export default defineConfig({
  // Dev and local test builds only: a plain `npm run build` leaves src/flags.ts as written.
  plugins: [flagsOverride()],
  build: {
    // three.js core is a single ~600 kB module that cannot be split further.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          maxSize: 600 * 1024,
          groups: [
            // the WebGPU renderer is only imported lazily (src/render/next/webgpu.ts): keep it out of the core chunk
            { name: "three-webgpu", test: /node_modules[\\/]three[\\/]build[\\/]three\.(webgpu|tsl)/, priority: 31 },
            { name: "three", test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 30 },
            { name: "three-addons", test: /node_modules[\\/]three[\\/]examples[\\/]/, priority: 29 },
            { name: "sim", test: dir("sim", "types"), priority: 24 },
            { name: "world", test: dir("world"), priority: 23 },
            { name: "render", test: dir("render"), priority: 22 },
            { name: "npc", test: dir("npc"), priority: 21 },
            { name: "fx", test: dir("fx"), priority: 20 },
            { name: "combat", test: dir("combat"), priority: 19 },
            { name: "player", test: dir("player"), priority: 18 },
            { name: "drive", test: dir("drive"), priority: 17 },
            { name: "audio", test: dir("audio"), priority: 16 },
            { name: "features", test: dir("events", "interiors", "quests", "minigames", "net", "ui"), priority: 10 },
            { name: "app", test: /[\\/]src[\\/]/, priority: 0 },
          ],
        },
      },
    },
  },
});
