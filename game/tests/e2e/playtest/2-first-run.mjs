const RENTAL_DOOR = { x: -1415.4, z: -1592.9 };
const RENTAL_COUNTER = { x: 0, z: -1.5 };
const CHAIRLIFT = "lift23483657";
const FIRST_RUN = "piste33513164";

async function firstRun(page, name, lib) {
  const { play, sleep } = lib;
  const hands = await lib.thumbs(page);
  const seen = {};
  await play.goNear(page, { x: RENTAL_DOOR.x - 8, z: RENTAL_DOOR.z });
  await hands.walk(RENTAL_DOOR, { stop: 2.5 });
  await hands.act("Enter Ski Rental");
  await lib.until(page, () => !!window.__levi.state.interior, null, 5000);
  await sleep(1500);
  await hands.walk(RENTAL_COUNTER);
  await hands.act("Rent skis");
  await sleep(800);
  await hands.pick("group:skis");
  await sleep(500);
  await hands.pick("rental");
  await sleep(1000);
  seen.rented = await lib.shot(page, `rented-${name}`, 60000);
  await hands.pick("liftpass");
  await sleep(500);
  await play.closeWheel(page);
  await play.leave(page);

  const queue = await page.evaluate((id) => {
    const spot = window.__levi.spots.all().find((s) => s.kind === "lift" && s.ref === id);
    return { x: spot.x + spot.nx * 0.8, z: spot.z + spot.nz * 0.8 };
  }, CHAIRLIFT);
  await play.goNear(page, { x: queue.x - 6, z: queue.z });
  await hands.walk(queue, { stop: 0.7 });
  await hands.act("Ride");
  seen.boardingFilm = await hands.film(`boarding-${name}`, { seconds: 9, fps: 3 });
  await hands.tap(".tc-jump");
  await lib.until(page, () => window.__levi.state.player.mode !== "lift", null, 40000);
  await sleep(1000);
  seen.top = await lib.shot(page, `top-${name}`, 60000);
  await hands.vitals();
  const line = await play.pisteLine(page, FIRST_RUN);
  await hands.ride(line, { top: 14, wait: false });
  seen.runFilm = await hands.film(`run-${name}`, { seconds: 24, fps: 1.5 });
  seen.run = await hands.ride(line, { top: 14, seconds: 60 });
  seen.vitals = await hands.vitals();
  seen.said = await play.toasts(page);
  return seen;
}

/** Skis from the rental, the chairlift and the first run, in both styles. */
export default async ({ A, B, lib }) => ({ painted: await firstRun(A, "painted", lib), comic: await firstRun(B, "comic", lib) });
