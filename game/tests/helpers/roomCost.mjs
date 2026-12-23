import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DoubleSide } from "three";
import { installBrowserStubs } from "./browser.mjs";
import { build } from "./build.mjs";

/** Rooms that are not venues. A commit from before one of them lacks its files. */
const OTHERS = [
  { id: "airport", name: "Airport hall", needs: { "airport/layout": "airportLayout" }, layout: "airportLayout()" },
  { id: "hut", name: "Open hut, fire lit", needs: { "hut/layout": "hutLayout" }, layout: "hutLayout(9, true)" },
  {
    id: "cabin",
    name: "Cabin with every decoration",
    needs: { "cabins/layout": "cabinLayout", "cabins/catalogue": "DECOR", "fishnet/finds": "NETTED" },
    layout: 'cabinLayout("c1", "Cabin", DECOR.map((d) => d.id), NETTED)',
  },
];

const entry = (others) => `
import { readFileSync } from "node:fs";
import { ART_STYLES } from "./src/art/styles.ts";
import { useArtStyle } from "./src/art/hooks.ts";

// what builds a room asks for the art style as it loads, so the style comes first
export async function load(features, styleId) {
  if (styleId !== "today") {
    const style = ART_STYLES.find((s) => s.id === styleId);
    if (!style) throw new Error(\`no art style "\${styleId}": \${ART_STYLES.map((s) => s.id).join(", ")} or today\`);
    useArtStyle((await style.load()).default);
  }
  const { makeLayout } = await import("./src/interiors/layout.ts");
  const { buildInterior } = await import("./src/interiors/build.ts");
  const { MEET_SITES } = await import("./src/interiors/meetroom.ts");
  const { venueHasTag } = await import("./src/place/venues.ts");
  const { LOW_END } = await import("./src/ui/device.ts");
  const { venues, buildings } = JSON.parse(readFileSync(features, "utf8"));
  const areaOf = (id) => {
    const pts = buildings.find((b) => b.venueId === id)?.points ?? [];
    return Math.abs(pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0)) / 2;
  };
  const rooms = venues.map(({ id, kind, name }) => ({
    id,
    kind,
    name,
    layout: () => makeLayout({ id, kind, name, area: areaOf(id), own: venueHasTag(id, "playerHotel") }),
  }));
  const extras = [...MEET_SITES.map(({ id, name }) => ({ id, name, kind: "hotel" })), { id: "mokki", name: "your friend's mökki", kind: "cabin" }];
  for (const { id, name, kind } of extras) rooms.push({ id, kind, name, layout: () => makeLayout({ id, kind, name, area: 0 }) });
  ${others
    .map(
      ({ id, name, needs, layout }) => `{
    ${Object.entries(needs)
      .map(([file, what]) => `const { ${what} } = await import("./src/${file}.ts");`)
      .join("\n    ")}
    rooms.push({ id: "${id}", kind: "${id}", name: "${name}", layout: () => ${layout} });
  }`,
    )
    .join("\n  ")}
  return { rooms, buildInterior, lowEnd: LOW_END };
}
`;

/** How many times three draws this material: twice when see-through from both sides, never when hidden. */
const passes = (m) => (m?.visible ? (m.transparent && m.side === DoubleSide && !m.forceSinglePass ? 2 : 1) : 0);

/** Triangles and draw calls of everything visible under `root`, by three's own rules, whether or not a camera sees it. */
export function countDrawing(root) {
  let triangles = 0;
  let draws = 0;
  root.traverseVisible((o) => {
    if (!o.geometry || !(o.isMesh || o.isPoints || o.isLine)) return;
    const { index, attributes, drawRange, groups } = o.geometry;
    const copies = o.isInstancedMesh ? o.count : 1;
    const first = drawRange.start;
    const last = Math.min((index ?? attributes.position).count, first + drawRange.count);
    const parts = Array.isArray(o.material)
      ? groups.map((g) => ({ from: g.start, to: g.start + g.count, times: passes(o.material[g.materialIndex]) }))
      : [{ from: first, to: last, times: passes(o.material) }];
    for (const { from, to, times } of parts) {
      const corners = Math.min(to, last) - Math.max(from, first);
      if (corners <= 0 || !copies) continue;
      draws += times;
      if (o.isMesh) triangles += (corners / 3) * copies * times;
    }
  });
  return { triangles: Math.round(triangles), draws };
}

/** Every room of the game folder `game`, built in Node: `{ id, kind, name, high, low }`, the last two from countDrawing. `lacks` names the rooms it has no files for. */
export async function countRooms(game, style) {
  const dir = mkdtempSync(path.join(tmpdir(), "room-cost-"));
  const has = (o) => Object.keys(o.needs).every((file) => existsSync(path.join(game, "src", `${file}.ts`)));
  try {
    const out = await build({
      stdin: { contents: entry(OTHERS.filter(has)), resolveDir: game, loader: "ts" },
      bundle: true,
      format: "esm",
      platform: "node",
      write: false,
      logLevel: "silent",
      loader: { ".css": "text" },
    });
    const file = path.join(dir, "rooms.mjs");
    writeFileSync(file, out.outputFiles[0].text);
    installBrowserStubs();
    const counted = new Map();
    for (const tier of ["high", "low"]) {
      // whether a device is weak is settled once, as the game loads, so each tier loads the game anew
      delete globalThis.__THREE__; // else three warns that it is loaded twice
      location.search = tier === "low" ? "?lowgfx" : "?fullgfx";
      const { load } = await import(`${pathToFileURL(file)}?${tier}`);
      const { rooms, buildInterior, lowEnd } = await load(path.join(game, "public/world/features.json"), style);
      if (lowEnd !== (tier === "low")) throw new Error(`the game did not load for ${tier} graphics`);
      for (const { layout, ...room } of rooms) {
        let built;
        try {
          built = buildInterior(layout());
        } catch (e) {
          throw new Error(`${room.id} ${room.name} was not built: ${e.message}`, { cause: e });
        }
        counted.set(room.id, { ...counted.get(room.id), ...room, [tier]: countDrawing(built.root) });
        built.dispose();
      }
    }
    return { rooms: [...counted.values()], lacks: OTHERS.filter((o) => !has(o)).map((o) => o.id) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Unpacks what the rooms of `commit` need under `dir` and returns its game folder. `root` is the top folder of the repository. */
export function unpackCommit(root, commit, dir) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"] });
  const sha = git("rev-parse", "--verify", `${commit}^{commit}`).toString().trim();
  execFileSync("tar", ["-x", "-C", dir], { input: git("archive", sha, "game/src", "places", "game/public/world/features.json") });
  return path.join(dir, "game");
}

const GROWTH = [(r) => r.after.high.triangles - r.before.high.triangles, (r) => r.after.low.triangles - r.before.low.triangles];
const DRAWS = [(r) => r.after.high.draws - r.before.high.draws, (r) => r.after.low.draws - r.before.low.draws];
const most = (row, changes) => Math.max(...changes.map((of) => Math.abs(of(row))));

/** The rooms whose cost differs, the largest change of triangles first; a room only one side has counts as nothing on the other. */
export function changedRooms(before, after) {
  const none = { high: { triangles: 0, draws: 0 }, low: { triangles: 0, draws: 0 } };
  const old = new Map(before.map((r) => [r.id, r]));
  const now = new Set(after.map((r) => r.id));
  return [
    ...after.map((r) => ({ id: r.id, name: r.name, before: old.get(r.id) ?? none, after: r, only: old.has(r.id) ? undefined : "after" })),
    ...before.filter((r) => !now.has(r.id)).map((r) => ({ id: r.id, name: r.name, before: r, after: none, only: "before" })),
  ]
    .filter((r) => most(r, GROWTH) || most(r, DRAWS))
    .sort((a, b) => most(b, GROWTH) - most(a, GROWTH) || most(b, DRAWS) - most(a, DRAWS));
}
