import { defineConfig } from "vite";
import { eagerModules } from "./eagerModules.ts";
import { flagsOverride } from "./flagsOverride.ts";
import { heightAsset } from "./heightAsset.ts";
import { linkPreview } from "./linkPreview.ts";
import { pagePolicy } from "./pagePolicy.ts";
import { placeId, placeJson as place, root } from "./placeConfig.ts";
import { placePack } from "./placePack.ts";
import { releaseTag } from "./releaseTag.ts";

const eager = eagerModules();
const only = (re: RegExp) => (id: string) => eager.isEager(id) && re.test(id);
const dir = (...d: string[]) => only(new RegExp(`[\\\\/]src[\\\\/](${d.join("|")})[\\\\/.]`));

export default defineConfig({
  // Dev and local test builds only: a plain `npm run build` leaves src/flags.ts as written.
  plugins: [
    placePack(root, placeId),
    linkPreview(place),
    flagsOverride(),
    heightAsset(place.world),
    eager.plugin,
    releaseTag(),
    pagePolicy(),
    { name: "place-title", transformIndexHtml: (html: string) => html.replace(/<title>[^<]*<\/title>/, `<title>${place.title}</title>`) },
  ],
  // `npm run dev` alone has no server behind /api; start-local-env.sh starts the Worker and sets this port.
  server: {
    watch: { ignored: ["**/.wrangler/**"] },
    proxy: Object.fromEntries(
      ["/api", "/stats", "/cam"].map((path) => [path, { target: `http://127.0.0.1:${process.env.LEVI_WORKER_PORT ?? 8787}`, ws: true }]),
    ),
  },
  build: {
    // The scripts name each other through a list in the page, so a release renames only the ones that changed.
    chunkImportMap: true,
    // three.js core is a single ~600 kB module that cannot be split further.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        // Short names shift when one is added, which would change every script that imports from it.
        minifyInternalExports: false,
        codeSplitting: {
          maxSize: 600 * 1024,
          groups: [
            { name: "three", test: only(/node_modules[\\/]three[\\/]build[\\/]/), priority: 30 },
            { name: "three-addons", test: only(/node_modules[\\/]three[\\/]examples[\\/]/), priority: 29 },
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
            { name: "app", test: only(/[\\/]src[\\/]/), priority: 0 },
          ],
        },
      },
    },
  },
});
