import assert from "node:assert/strict";
import { BodyIndex } from "../src/npc/bodyIndex.ts";

const body = (id, x, z, r = 0.3) => ({ id, x, z, r });
const ids = (list) => list.map((b) => b.id).join("");
const index = new BodyIndex();
const out = [];

const bodies = [body("a", 0, 0), body("b", 200, 0), body("c", 9, -9), body("d", 0, 200), body("e", 15, 0, 6)];
assert.equal(ids(index.near(bodies, 0, 0, 10, out)), "ace", "those in reach, in the order of the list, and a long vehicle whose middle is further off");
assert.equal(ids(index.near(bodies, 200, 0, 10, out)), "b", "the list handed in is emptied first");

bodies[1].x = 202;
assert.equal(ids(index.near(bodies, 192.5, 0, 8, out)), "b", "a body pushed two metres within the frame is still found");

bodies[1].x = 0;
index.stale();
assert.equal(ids(index.near(bodies, 0, 0, 10, out)), "abce", "a new frame reads the positions again");

bodies.push(body("f", 1, 1));
assert.equal(ids(index.near(bodies, 0, 0, 10, out)), "abcef", "a body added in the middle of a frame is found at once");

bodies.push(body("g", Number.NaN, 0));
assert.ok(!ids(index.near(bodies, 0, 0, 10, out)).includes("g"), "a broken body is near nobody");

const crowd = Array.from({ length: 700 }, (_, i) => body(i, i, 0));
assert.equal(index.near(crowd, 699, 0, 1, out).at(-1).id, 699, "more bodies than there was room for");
console.log("PASS bodies near a point");
