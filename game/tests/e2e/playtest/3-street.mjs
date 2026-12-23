const KERB_M = 4.5;

const HOUSE = { id: "b392938025", near: { x: -1439, z: -2350 }, gap: 5 };
const STEP_M = 3;

/** Twice round the house, close to its corners. */
const roundHouse = (page) =>
  page.evaluate(
    ([{ id, gap }, step]) => {
      const { points } = window.__levi.world.features.buildings.find((b) => b.id === id);
      const cx = points.reduce((sum, [x]) => sum + x, 0) / points.length;
      const cz = points.reduce((sum, [, z]) => sum + z, 0) / points.length;
      const corners = points.map(([x, z]) => {
        const d = Math.hypot(x - cx, z - cz);
        return [x + ((x - cx) / d) * gap, z + ((z - cz) / d) * gap];
      });
      const line = corners.flatMap(([x, z], i) => {
        const [nx, nz] = corners[(i + 1) % corners.length];
        const n = Math.ceil(Math.hypot(nx - x, nz - z) / step);
        return Array.from({ length: n }, (_, k) => [x + ((nx - x) * k) / n, z + ((nz - z) * k) / n]);
      });
      return [...line, ...line];
    },
    [HOUSE, STEP_M],
  );

async function street(page, name, lib, mine) {
  const { play, sleep } = lib;
  const hands = await lib.thumbs(page);
  const road = await play.roadLine(page, "Leviraitti");
  const [from, next] = road.slice(44, 46);
  const length = Math.hypot(next[0] - from[0], next[1] - from[1]);
  const [dx, dz] = [(next[0] - from[0]) / length, (next[1] - from[1]) / length];
  const beside = (metres) => ({ x: from[0] + dx * metres - dz * KERB_M, z: from[1] + dz * metres + dx * KERB_M });
  await play.goNear(page, beside(0));
  await hands.walk(beside(45), { push: 0.5, wait: false });
  mine.passing = await hands.record(`cars-${name}`, () => sleep(20000));
  await hands.stop();
  const muted = async () => {
    await hands.tap(".tc-menu");
    await hands.tap("div", "^Settings$");
    await sleep(400);
    await hands.tap("input[data-k=muted]");
    await sleep(500);
    await hands.tap(".snd-x");
  };
  mine.offAndOn = await hands.record(`mute-${name}`, async () => {
    await sleep(2000);
    await muted();
    await sleep(3000);
    await muted();
    await sleep(3000);
  });

  await play.takeCar(page, { kind: "car", near: HOUSE.near, clean: true });
  await hands.ride(await roundHouse(page), { top: 7, wait: false });
  mine.cornerFilm = await hands.film(`corners-${name}`, { seconds: 20, fps: 1.5 });
  mine.corners = await hands.stop();
  await hands.getOut();
  await sleep(2500);

  await play.goNear(page, { x: -1346, z: -1660 });
  mine.bar = [];
  for (let i = 0; i < 2; i++) {
    await hands.vitals();
    await play.enter(page, "v28");
    await sleep(1500);
    const entering = await hands.vitals();
    if (!i) mine.barPicture = await lib.shot(page, `bar-${name}`, 60000);
    await hands.vitals();
    await play.leave(page);
    await sleep(1500);
    mine.bar.push({ entering: entering.frame.worst, leaving: (await hands.vitals()).frame.worst });
  }
  mine.said = await play.toasts(page);
}

/** The street in both styles: cars passing with the sound on, sound off and on, a car round a house, the skis, a bar twice. */
export default async ({ A, B, lib }) => {
  const seen = { painted: {}, comic: {} };
  await street(A, "painted", lib, seen.painted).catch((e) => Object.assign(seen.painted, { failed: e.stack, errors: lib.realErrors(A) }));
  await street(B, "comic", lib, seen.comic).catch((e) => Object.assign(seen.comic, { failed: e.stack, errors: lib.realErrors(B) }));
  return seen;
};
