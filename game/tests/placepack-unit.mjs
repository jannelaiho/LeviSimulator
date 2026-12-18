import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { packContentGlob, packTarget } from "../placePack.ts";

const fail = (m) => {
  console.error("FAIL placepack:", m);
  process.exit(1);
};
const root = fs.mkdtempSync(path.join(os.tmpdir(), "placepack-"));
for (const id of ["levi", "other"]) fs.mkdirSync(path.join(root, "places", id, "anchors"), { recursive: true });
fs.writeFileSync(path.join(root, "places", "levi", "anchors", "spots.json"), "{}");
fs.writeFileSync(path.join(root, "places", "other", "anchors", "spots.json"), "{}");
const leviSpots = path.join(root, "places", "levi", "anchors", "spots.json");
const leviSigns = path.join(root, "places", "levi", "signs.json");

if (packTarget(leviSpots, root, "levi") !== null) fail("a Levi build redirects");
if (packTarget(path.join(root, "game", "src", "main.ts"), root, "other") !== null) fail("a file outside the pack redirects");
const to = packTarget(leviSpots, root, "other");
if (to !== `${root.split(path.sep).join("/")}/places/other/anchors/spots.json`) fail(`redirect went to ${to}`);
let missing = "";
try {
  packTarget(leviSigns, root, "other");
} catch (e) {
  missing = e.message;
}
if (!missing.includes("places/other/signs.json")) fail(`a missing pack file does not name itself: "${missing}"`);
const glob = '"../../../places/levi/content/**/*.feature.ts"';
if (packContentGlob(glob, "levi") !== glob) fail("a Levi build moves the content glob");
if (packContentGlob(glob, "other") !== '"../../../places/other/content/**/*.feature.ts"') fail("the content glob does not follow the pack");
const leviBar = path.join(root, "places", "levi", "content", "events", "barWalk.ts");
fs.mkdirSync(path.dirname(leviBar), { recursive: true });
fs.writeFileSync(leviBar, "");
let noStand = "";
try {
  packTarget(leviBar, root, "other");
} catch (e) {
  noStand = e.message;
}
if (!noStand.includes("places/other/content/events/barWalk.ts")) fail(`a content file with no pack copy and no stand-in did not fail: "${noStand}"`);
const stand = path.join(root, "game", "src", "place", "emptyContent", "events", "barWalk.ts");
fs.mkdirSync(path.dirname(stand), { recursive: true });
fs.writeFileSync(stand, "");
if (packTarget(leviBar, root, "other") !== stand.split(path.sep).join("/")) fail("a content file the pack lacks does not fall back to the stand-in");
fs.mkdirSync(path.join(root, "places", "other", "content", "events"), { recursive: true });
fs.writeFileSync(path.join(root, "places", "other", "content", "events", "barWalk.ts"), "");
if (!packTarget(leviBar, root, "other").includes("/places/other/content/")) fail("the pack's own content file lost to the stand-in");
fs.rmSync(root, { recursive: true, force: true });
console.log("placepack unit ok");
