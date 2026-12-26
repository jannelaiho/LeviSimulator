import fs from "node:fs";
import { phoneTaxiVenues } from "../src/player/phoneTaxi.ts";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundle } from "./helpers/bundle.mjs";

installBrowserStubs();

const features = JSON.parse(fs.readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const selected = phoneTaxiVenues(features.venues);
const generic = selected.filter((venue) => /^(bar|restaurant)$/i.test(venue.name));
ok(
  generic.map(({ id, name, kind }) => `${id}:${name}:${kind}`).join() === "v26:Bar:bar,v31:Restaurant:restaurant",
  `generic bar and restaurant records keep stable IDs (${generic.map((venue) => venue.id).join(", ")})`,
);
ok(phoneTaxiVenues([{ id: "z", name: "Hotel", kind: "hotel", x: 0, z: 0, door: [0, 0] }]).length === 0, "other generic venue names stay hidden");
ok(
  phoneTaxiVenues([
    { id: "v9", name: "Same", kind: "bar", x: 0, z: 0, door: [0, 0] },
    { id: "v2", name: "Same", kind: "bar", x: 0, z: 0, door: [0, 0] },
  ])
    .map((venue) => venue.id)
    .join() === "v2,v9",
  "equal destination names are ordered by stable venue ID",
);
ok(
  phoneTaxiVenues([
    { id: "accent", name: "Ä", kind: "bar", x: 0, z: 0, door: [0, 0] },
    { id: "latin", name: "Z", kind: "bar", x: 0, z: 0, door: [0, 0] },
  ])
    .map((venue) => venue.id)
    .join() === "latin,accent",
  "venue names use locale-independent ordering",
);
ok(
  selected.every((venue, index) => !selected[index + 1] || venue.name <= selected[index + 1].name),
  "the real venue destinations are deterministically sorted",
);

{
  const M = await bundle(`
export { PhoneTaxiApp } from "./src/player/phoneTaxiApp.ts";
export { newState } from "./src/sim/state.ts";
export { driveOf } from "./src/sim/vehicle.ts";
`);
  const s = M.newState(0, 0, 1);
  const status = { innerHTML: "" };
  const host = { o: { getState: () => s }, screen: { querySelector: (q) => (q === ".ph-status" ? status : null) } };
  const app = new M.PhoneTaxiApp(host, {});
  const lines = (t) => {
    M.driveOf(s).taxi = { phase: "waiting", x: 2, z: 0, yaw: 0, speed: 0, t, dest: { name: "Hotel", x: 900, z: 0 }, fee: 30 };
    app.render(false);
    return status.innerHTML.split("</div>")[0].split("<br>");
  };
  const first = lines(2);
  const later = lines(40);
  ok(first.at(-1) === "Leaves in 43 s" && later.at(-1) === "Leaves in 5 s", "the taxi's countdown has a line of its own");
  ok(first.length === later.length && first.slice(0, -1).join() === later.slice(0, -1).join(), "so the card keeps its height while the seconds pass");
}

if (bad) {
  console.log("SOME FAILED");
  process.exit(1);
}
console.log("ALL OK");
