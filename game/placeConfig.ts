import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The place the build is for: PLACE=<id> picks places/<id>/place.json, the same variable the world-data tools read.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const placeId = process.env.PLACE ?? "levi";
export const placeJson = JSON.parse(fs.readFileSync(path.join(root, "places", placeId, "place.json"), "utf8"));
