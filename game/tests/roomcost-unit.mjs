import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as THREE from "three";
import { changedRooms, countDrawing, countRooms, unpackCommit } from "./helpers/roomCost.mjs";

let bad = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
  if (!cond) bad++;
};
const same = (got, want, msg) => ok(JSON.stringify(got) === JSON.stringify(want), `${msg}: ${JSON.stringify(got)}`);

const plain = new THREE.MeshBasicMaterial();
const box = () => new THREE.BoxGeometry();
const under = (...things) => new THREE.Group().add(...things);
same(countDrawing(under(new THREE.Mesh(box(), plain))), { triangles: 12, draws: 1 }, "a box");
same(countDrawing(under(new THREE.Mesh(box().toNonIndexed(), plain))), { triangles: 12, draws: 1 }, "a box without an index");
same(countDrawing(under(new THREE.InstancedMesh(box(), plain, 5))), { triangles: 60, draws: 1 }, "five copies in one draw");
same(countDrawing(under(new THREE.Mesh(box(), Array(6).fill(plain)))), { triangles: 12, draws: 6 }, "a draw for each side with a material of its own");
same(countDrawing(under(new THREE.Points(box(), plain))), { triangles: 0, draws: 1 }, "points have no triangles");
const unseen = new THREE.MeshBasicMaterial({ visible: false });
same(countDrawing(under(new THREE.Mesh(box(), unseen))), { triangles: 0, draws: 0 }, "a hidden material is not drawn");
same(countDrawing(under(new THREE.Mesh(box(), [plain, unseen, unseen, unseen, unseen, plain]))), { triangles: 4, draws: 2 }, "only the sides that show");
const seeThrough = { transparent: true, side: THREE.DoubleSide };
same(
  countDrawing(under(new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ ...seeThrough, forceSinglePass: false })))),
  { triangles: 24, draws: 2 },
  "see-through from both sides is drawn twice",
);
same(
  countDrawing(under(new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ ...seeThrough, forceSinglePass: true })))),
  { triangles: 12, draws: 1 },
  "unless it asks for once",
);
const hidden = under(new THREE.Mesh(box(), plain));
hidden.visible = false;
same(countDrawing(under(hidden)), { triangles: 0, draws: 0 }, "what is hidden costs nothing");
const part = box();
part.setDrawRange(6, 12);
same(countDrawing(under(new THREE.Mesh(part, plain))), { triangles: 4, draws: 1 }, "a part of a shape");

const room = (id, high, low = high, draws = 1) => ({ id, name: id, high: { triangles: high, draws }, low: { triangles: low, draws } });
const changed = changedRooms(
  [room("same", 5), room("grew", 10), room("shrank", 100), room("phones", 7, 7), room("draws", 3), room("gone", 2)],
  [room("same", 5), room("grew", 15), room("shrank", 20), room("phones", 7, 40), room("draws", 3, 3, 2), room("new", 4)],
);
same(
  changed.map((r) => r.id),
  ["shrank", "phones", "grew", "new", "gone", "draws"],
  "rooms that changed, the largest change first",
);
same([changed[3].before.high.triangles, changed[4].after.high.triangles], [0, 0], "a new room and one that is gone count from and to nothing");

same(
  changed.map((r) => r.only ?? "both"),
  ["both", "both", "both", "after", "before", "both"],
  "and are marked as such",
);

const game = path.resolve(import.meta.dirname, "..");
const { venues } = JSON.parse(readFileSync(path.join(game, "public/world/features.json"), "utf8"));
const { rooms, lacks } = await countRooms(game, "painted");
same(lacks, [], "no room is left out");
same(
  rooms.map((r) => r.id),
  [...venues.map((v) => v.id), "meetroom", "meetroom-panodraama", "meetroom-k6", "meetroom-sirkkatahti", "mokki", "airport", "hut", "cabin"],
  "every venue and every other room with a door",
);
ok(
  rooms.every((r) => r.high.triangles > 1000 && r.low.triangles > 1000 && r.high.draws > 3),
  "every room has something to draw",
);
const shop = rooms.find((r) => r.kind === "shop");
ok(shop.low.triangles < shop.high.triangles, "the shop is lighter on a phone, so both kinds of device are counted");

const repo = mkdtempSync(path.join(tmpdir(), "roomcost-unit-"));
try {
  const git = (...args) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
  git("init", "-q");
  for (const file of ["game/src/a.ts", "places/levi/b.json", "game/public/world/features.json"]) {
    mkdirSync(path.join(repo, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(repo, file), "old");
  }
  git("add", ".");
  git("commit", "-qm", "old");
  writeFileSync(path.join(repo, "game/src/a.ts"), "new");
  const out = path.join(repo, "out");
  mkdirSync(out);
  const old = unpackCommit(repo, "HEAD", out);
  same(readFileSync(path.join(old, "src/a.ts"), "utf8"), "old", "the files of the commit, not of the working tree");
  ok(existsSync(path.join(old, "../places/levi/b.json")) && existsSync(path.join(old, "public/world/features.json")), "with the place and its venues");
} finally {
  rmSync(repo, { recursive: true, force: true });
}

if (bad) process.exit(1);
console.log("room cost: ok");
