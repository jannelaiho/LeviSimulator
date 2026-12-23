import assert from "node:assert/strict";
import { readStops, stopsFault } from "./e2e/helpers/benchStops.mjs";

const where = (...args) => readStops(args).map((s) => s.where);

assert.deepEqual(where("http://x", "/tmp/out", "a", "--seconds", "5"), ["square", "front"], "without a stop");
assert.deepEqual(where("--at", "square; summit", "--venue", "v39;v12:bar", "--at", "-10.5/20"), ["square", "summit", "v39", "v12:bar", "-10.5/20"]);
assert.deepEqual(where("--venue", "v39"), ["v39"], "a room alone brings no outdoor stop");

assert.deepEqual(
  readStops(["--venue", "v39:counter,0;v12;v39:counter,1.5"]).map((s) => s.file),
  ["v39_counter-1", "v12", "v39_counter-3"],
  "two cameras in one room keep a picture each",
);

const [room, bar, square, ski, drive] = readStops(["--venue", "v39;v12:bar,1.5,4,-0.2", "--at", "square,3.1,14;ski:piste1;drive:Some Road"]);
assert.deepEqual([room.venue, room.yaw, room.dist, room.pitch], [true, undefined, undefined, undefined]);
assert.deepEqual([bar.venue, bar.where, bar.yaw, bar.dist, bar.pitch], [true, "v12:bar", "1.5", "4", "-0.2"]);
assert.deepEqual([square.venue, square.yaw, square.dist, square.pitch], [false, "3.1", "14", undefined]);
assert.deepEqual([ski.moving, ski.id, ski.where], ["ski", "piste1", "ski:piste1"]);
assert.deepEqual([drive.moving, drive.id], ["drive", "Some Road"]);

assert.throws(() => readStops(["--at", "v39"]), /--at does not know "v39".*--venue/);
assert.throws(() => readStops(["--venue", "10/20"]), /--venue does not know "10\/20"/);
assert.throws(() => readStops(["--venue", "v39;"]), /--venue does not know ""/);
assert.throws(() => readStops(["--venue"]), /--venue needs a stop/);
assert.throws(() => readStops(["--venue", "--seed", "1"]), /--venue needs a stop/);

const fault = (args, options = {}) => stopsFault(readStops(args), options);
assert.equal(fault(["--at", "square", "--venue", "v39", "--at", "drive"], {}), null);
assert.match(fault(["--at", "drive", "--venue", "v39"]), /drive must be the last stop/);
assert.equal(fault(["--venue", "v39"], { seeded: true }), null);
assert.match(fault(["--at", "ski"], { seeded: true }), /--seed takes standing stops only/);
assert.match(fault(["--at", "ski"], { aurora: true }), /--aurora takes standing stops only/);
assert.match(fault(["--at", "square", "--venue", "v39"], { aurora: true }), /--aurora takes outdoor stops only/);

console.log("bench stops unit: ALL OK");
