import { devices } from "playwright";
import { shiftedClock } from "../helpers/shiftedClock.mjs";

const AIRPORT_WALK = [
  { x: -4, z: -4.2 },
  { x: -4.6, z: 2 },
];
const AIRPORT_DOORS = { x: 3, z: 5.6 };

async function arrive(page, address, lib, seen) {
  const { play, sleep } = lib;
  const started = Date.now();
  await page.goto(address);
  await lib.waitTitle(page);
  seen.titleAfterS = Math.round((Date.now() - started) / 1000);
  const picture = async (name) => {
    seen[name] = await lib.shot(page, `arrival-${name}`, 60000);
  };
  await picture("title");
  await lib.startNew(page);
  await sleep(8000);
  await picture("openingFilm");
  await lib.skipIntro(page);

  const hands = await lib.thumbs(page);
  await hands.sees("the airport", () => window.__levi.state.interior?.id === "airport", 60);
  await hands.vitals();
  for (const spot of AIRPORT_WALK) await hands.walk(spot);
  await picture("airport");
  await hands.walk(AIRPORT_DOORS, { stop: 0.8 });
  await hands.act("Go out");
  await sleep(800);
  await picture("rides");
  await hands.pick("airport:bus");
  seen.busFilm = await hands.film("arrival-bus", { seconds: 20, fps: 1 });

  await hands.act("Enter", 60);
  await hands.sees("the hotel", () => !!window.__levi.state.interior);
  await sleep(1500);
  await hands.walk({ x: 0, z: -1.9 });
  await hands.act("Check in");
  await sleep(1000);
  await picture("reception");
  seen.said = await play.toasts(page);
  seen.vitals = await hands.vitals();
  seen.errors = lib.realErrors(page);
  return seen;
}

/** A new player from the title screen to the hotel reception, on a page of their own in a room of their own: with friends online the bus stops beside them. */
export default async ({ A, browser, lib }) => {
  const context = await browser.newContext(devices["iPhone 13 landscape"]);
  if (process.env.LEVI_CLOCK_FILE) await shiftedClock(process.env.LEVI_CLOCK_FILE).install(context);
  const page = lib.watchErrors(await context.newPage());
  await lib.suppressDraws(page);
  const address = new URL(A.url());
  address.searchParams.delete("noairport");
  address.searchParams.set("room", `${address.searchParams.get("room")}-alone`);
  const seen = {};
  try {
    return await arrive(page, address.toString(), lib, seen);
  } catch (e) {
    return { failed: e.stack, errors: lib.realErrors(page), where: await lib.shot(page, "arrival-failed", 60000), seen };
  } finally {
    await context.close();
  }
};
