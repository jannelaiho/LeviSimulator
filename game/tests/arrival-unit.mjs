import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/arrival/model.ts"; export { inSpot, liftEntrySpot } from "./src/world/spots.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const P = (o = {}) => ({ hasSkis: false, hasPass: false, mode: "walk", distance: 0, drinks: 0, ...o });

check(m.isNewCharacter(P()), "a character with nothing is new");
check(!m.isNewCharacter(P({ hasSkis: true })), "owning skis is not new");
check(!m.isNewCharacter(P({ drinks: 2 })), "a drink had is not new");
check(m.begin(P()).off === undefined && m.isOn(m.begin(P())), "a new character gets the steps");
check(m.begin(P({ distance: 900 })).off === true && !m.isOn(m.begin(P({ distance: 900 }))), "a returning save gets nothing");

const a = m.begin(P());
check(m.reached(a, P({ hasSkis: true })).length === 0, "skis alone are not the gear step");
check(m.reached(a, P({ hasSkis: true, hasPass: true })).join() === "gear", "skis and pass complete gear");
check(m.reached(a, P({ mode: "lift" })).join() === "lift", "riding a lift completes lift");
check(m.reached(a, P({ distance: 400 })).length === 0, "skiing without skis is not a run");
check(m.reached(a, P({ hasSkis: true, distance: m.RUN_M })).join() === "run", "a first run needs skis and the distance");
check(m.reached(a, P({ drinks: 1 })).join() === "drink", "a drink completes the drink step");
check(m.current(a).id === "gear", "the first undone step is current");
check(m.complete(a, "gear") && !m.complete(a, "gear"), "a step completes once");
check(m.reached(a, P({ hasSkis: true, hasPass: true })).length === 0, "a done step is not reported again");
check(m.current(a).id === "lift", "current moves on");
const b = m.begin(P({ distance: 300, drinks: 1 }));
b.off = undefined;
check(m.reached(b, P({ hasSkis: true, distance: 350, drinks: 1 })).length === 0, "steps count from the arrival, not the lifetime totals");
for (const s of m.STEPS) m.complete(a, s.id);
check(m.current(a) === null, "no step is left at the end");
check(m.renderPanel(m.begin(P()), { just: null, finished: false, marked: false }).includes("Skis and a lift pass"), "the panel names the step");
check(m.renderPanel(a, { just: null, finished: true, marked: false }).includes("+€40"), "the finish line shows the bonus");
check(!/<script/.test(m.renderPanel(m.begin(P()), { just: null, finished: false, marked: false })), "no markup injection");
const h = m.begin(P());
m.complete(h, "gear");
m.complete(h, "lift");
check(m.isQuiet(true, 60) && !m.isQuiet(true, m.QUIET_S) && !m.isQuiet(false, 60), "surprises wait for the steps, but not for ever");
const g = m.begin(P());
m.complete(g, "gear");
const view = { just: null, finished: false, marked: false };
check(m.renderPanel(g, view).includes("Take any lift"), "the lift step says to take a lift");
const stormy = m.renderPanel(g, { ...view, liftsBack: "15:45" });
check(stormy.includes("storm") && stormy.includes("15:45") && !stormy.includes("Take any lift"), "in a storm it says when the lifts run again");
check(!m.renderPanel(m.begin(P()), { ...view, liftsBack: "15:45" }).includes("storm"), "the other steps do not mention the storm");
check(m.renderPanel(g, view).includes('data-a="mark"') && m.renderPanel(g, view).includes('data-a="skip"'), "the panel has its two buttons");
check(!m.renderPanel(g, { ...view, noButtons: true }).includes("data-a="), "and none while the mouse is held by the game");
const hp = m.renderPanel(h, { just: null, finished: false, marked: false, checkin: true });
check(hp.includes("Check in") && !hp.includes("First run") && hp.includes("2 / 5"), "a heli arrival with gear sees check-in next");
check(
  m.renderPanel(m.begin(P()), { just: null, finished: false, marked: false, checkin: true }).includes("Skis and a lift pass"),
  "gear still comes before check-in",
);
const lift = (id, points) => m.liftEntrySpot({ id, name: id, type: "gondola", points });
const lifts = [
  lift("far", [
    [0, 300],
    [0, 200],
  ]),
  lift("near", [
    [0, 0],
    [0, -100],
  ]),
];
const stand = m.liftSpotNear(lifts, { x: 0, z: 20 });
check(m.inSpot(lifts[1], stand.x, stand.z), "the lift marker stands where the nearest lift is boarded");
check(Math.hypot(stand.x, stand.z) > 10, "and not at the drive wheel in the middle of the station");
check(m.liftSpotNear([], { x: 0, z: 0 }) === null, "a place without lifts has no lift marker");
check(m.renderPanel(h, { just: null, finished: false, marked: false }).includes("First run"), "after check-in the run step returns");
process.exit(failures ? 1 : 0);
