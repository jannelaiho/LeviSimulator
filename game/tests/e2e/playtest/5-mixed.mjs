const MINUTES = 8;
const RUN = "piste33513164";
const LIFT = "lift23483657";
const SQUARE = [
  { x: -1330, z: -1650 },
  { x: -1360, z: -1640 },
  { x: -1375, z: -1700 },
  { x: -1350, z: -1690 },
];

/** Walking, the phone, skiing, the lift, a bar and a car, round after round, with the frame times and what stays in memory after each. */
export default async ({ A, lib }) => {
  const { play, sleep } = lib;
  const hands = await lib.thumbs(A);
  const parts = {
    async walk() {
      await play.goNear(A, { x: -1345, z: -1665 });
      const ends = [];
      for (const to of SQUARE) ends.push(await hands.walk(to, { seconds: 20 }));
      return ends;
    },
    async phone() {
      await hands.tap(".tc-ph");
      await sleep(1500);
      await A.evaluate(() => window.__levi.phone.isOpen && window.__levi.phone.close());
    },
    async ski() {
      return hands.ride(await play.startRun(A, RUN), { top: 14, seconds: 55 });
    },
    async lift() {
      await A.evaluate(() => {
        window.__levi.state.stats.money = Math.max(400, window.__levi.state.stats.money);
      });
      await play.rideLift(A, LIFT, { max: 70 });
    },
    async bar() {
      await play.wearSkis(A, false);
      await play.enter(A, "v28");
      await sleep(3000);
      await play.leave(A);
    },
    async drive() {
      await play.takeCar(A, { kind: "car", clean: true });
      const end = await hands.ride(await play.roadLine(A, "Leviraitti"), { top: 11, seconds: 45 });
      await hands.getOut();
      await sleep(1500);
      return end;
    },
  };
  const rows = [];
  const until = Date.now() + MINUTES * 60000;
  for (let round = 1; Date.now() < until; round++)
    for (const [part, play] of Object.entries(parts)) {
      if (Date.now() > until) break;
      await hands.vitals();
      const end = await play().catch((e) => `FAILED ${e.message.slice(0, 200)}`);
      const { frame, script, shapes, pictures, elements } = await hands.vitals();
      rows.push(
        `${round} ${part}: script ${script.half}/${script.slowest1in100}/${script.worst} ms (half, slowest 1 in 100, worst), ${script.over50} over 50 ms, frame ${frame.half}/${frame.slowest1in100} ms, ${shapes} shapes, ${pictures} pictures, ${elements} elements ${JSON.stringify(end ?? "")}`,
      );
    }
  return { rows, errors: lib.realErrors(A) };
};
