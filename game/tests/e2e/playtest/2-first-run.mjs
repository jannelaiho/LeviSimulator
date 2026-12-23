const RENTAL_DOOR = { x: -1415.4, z: -1592.9 };
const RENTAL_COUNTER = { x: 0, z: -1.5 };
const CHAIRLIFT = "lift23483657";
const FIRST_RUN = "piste33513164";

async function firstRun(page, name, lib, seen) {
  const { play, sleep } = lib;
  const hands = await lib.thumbs(page);
  await play.goNear(page, { x: RENTAL_DOOR.x - 8, z: RENTAL_DOOR.z });
  await hands.walk(RENTAL_DOOR, { stop: 2.5 });
  await hands.act("Enter Ski Rental");
  await hands.sees("the rental", () => !!window.__levi.state.interior);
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
  await hands.sees("the top of the lift", () => window.__levi.state.player.mode !== "lift", 40);
  await sleep(1000);
  seen.top = await lib.shot(page, `top-${name}`, 60000);
  await hands.vitals();
  const line = await play.pisteLine(page, FIRST_RUN);
  await hands.ride(line, { top: 14, wait: false });
  seen.runFilm = await hands.film(`run-${name}`, { seconds: 24, fps: 1.5 });
  seen.run = await hands.ride(line, { top: 14, seconds: 60 });
  seen.vitals = await hands.vitals();
  seen.said = await play.toasts(page);
}

/** Skis from the rental, the chairlift and the first run, in both styles. */
export default async ({ A, B, lib }) => {
  const seen = { painted: {}, comic: {} };
  await firstRun(A, "painted", lib, seen.painted).catch((e) => Object.assign(seen.painted, { failed: e.stack, errors: lib.realErrors(A) }));
  await firstRun(B, "comic", lib, seen.comic).catch((e) => Object.assign(seen.comic, { failed: e.stack, errors: lib.realErrors(B) }));
  return seen;
};
