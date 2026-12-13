// Node unit checks for the place config (places/levi/place.json): the values the game and the world tools read.
import fs from "node:fs";

const p = JSON.parse(fs.readFileSync(new URL("../../places/levi/place.json", import.meta.url), "utf8"));
const fail = (m) => {
  console.error("FAIL place:", m);
  process.exit(1);
};
// These were literals before the config existed; changing them changes saves, rooms and rebuilt world data.
if (p.id !== "levi") fail("id");
if (p.timeZone !== "Europe/Helsinki") fail("time zone");
if (p.defaultRoom !== "sirkka-1") fail("default room");
const a = p.area;
if (a.e0 !== 405800 || a.e1 !== 412200 || a.n0 !== 7517800 || a.n1 !== 7524200) fail("area");
if (a.playSize !== 5400 || a.heightGrid !== 1025) fail("play size or height grid");
if (/["<>]/.test(p.timeZone)) fail("time zone is injected into the stats page");
new Intl.DateTimeFormat("en-GB", { timeZone: p.timeZone });
console.log("place unit ok");
