import fs from "node:fs";

const p = JSON.parse(fs.readFileSync(new URL("../../places/levi/place.json", import.meta.url), "utf8"));
const fail = (m) => {
  console.error("FAIL place:", m);
  process.exit(1);
};
// changing these values changes saves, rooms and rebuilt world data
if (p.id !== "levi") fail("id");
if (p.timeZone !== "Europe/Helsinki") fail("time zone");
if (p.defaultRoom !== "sirkka-1") fail("default room");
const a = p.area;
if (a.e0 !== 405800 || a.e1 !== 412200 || a.n0 !== 7517800 || a.n1 !== 7524200) fail("area");
if (a.playSize !== 5400 || a.heightGrid !== 1025) fail("play size or height grid");
if (p.climate.longitude !== 24.8 || p.climate.zoneMeridian !== 30) fail("solar longitude or zone meridian");
if (/["<>]/.test(p.timeZone)) fail("time zone is injected into the stats page");
new Intl.DateTimeFormat("en-GB", { timeZone: p.timeZone });
console.log("place unit ok");
