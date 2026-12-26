import { bundle } from "./helpers/bundle.mjs";

const M = await bundle(`
export { newState } from "./src/sim/state.ts";
export { applyDriveCommand, driveOf, makeVehicle, taxiFee } from "./src/sim/vehicle.ts";
export { callTow, towFee } from "./src/sim/carCrash.ts";
export { applySkiHireCommand, deliveryQuote } from "./src/sim/skiHire.ts";
export { GiveNet, GIVE_QID, EUR_DAY_OUT } from "./src/social/give.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, features: { venues: [], spawns: [] } };
const player = (money) => {
  const s = M.newState(0, 0, 7);
  s.player.mode = "walk";
  s.stats.money = money;
  return s;
};

const taxi = (money, fee) => {
  const s = player(money);
  M.driveOf(s).taxi = { phase: "waiting", x: 2, z: 0, yaw: 0, speed: 0, t: 0, dest: { name: "Hotel", x: 900, z: 0 }, fee };
  M.applyDriveCommand(s, { a: "boardTaxi" }, world);
  return s;
};
{
  const s = taxi(30, 30);
  const skier = player(30);
  skier.player.mode = "ski";
  M.driveOf(skier).taxi = { phase: "waiting", x: 2, z: 0, yaw: 0, speed: 0, t: 0, dest: { name: "Hotel", x: 900, z: 0 }, fee: 30 };
  M.applyDriveCommand(skier, { a: "boardTaxi" }, world);
  ok(
    skier.events.length === 1 && /^Skis in the boot\. Taxi to Hotel/.test(skier.events[0].text),
    "a skier gets one message on boarding, so the next one is not kept waiting",
  );
  ok(s.stats.money === 0 && s.drive.taxi.phase === "riding", `a taxi ride takes its fare on boarding (€${s.stats.money} of €30 left)`);
  M.applyDriveCommand(s, { a: "taxiTargetGone", who: "Aino" }, world);
  ok(s.stats.money === 30, "a fare for a friend who left is paid back");
  M.applyDriveCommand(s, { a: "taxiTargetGone", who: "Aino" }, world);
  ok(s.stats.money === 30, "once");
  const poor = taxi(29, 30);
  ok(poor.stats.money === 29 && poor.drive.taxi.phase === "waiting", "a euro short stays on the pavement");
}

const wreck = (money) => {
  const s = player(money);
  const v = M.makeVehicle(s, "car", 5, 0, 0, "#334455", world);
  v.damage = 60;
  v.entered = true;
  return { s, v, fee: M.towFee(v) };
};
{
  const { fee } = wreck(0);
  const rich = wreck(fee).s;
  M.callTow(rich);
  ok(fee > 0 && rich.stats.money === 0 && !!rich.drive.tow, `the tow truck takes its €${fee} and comes`);
  const poor = wreck(fee - 1).s;
  M.callTow(poor);
  ok(poor.stats.money === fee - 1 && !poor.drive.tow, "a euro short and it stays home");
}

{
  const order = { type: "skiHire", a: "deliver", kind: "downhill", pass: true, fee: 20 };
  const { total } = M.deliveryQuote(player(0), order.kind, order.pass, order.fee);
  const s = player(total);
  M.applySkiHireCommand(s, order, world);
  ok(total > 0 && s.stats.money === 0 && s.stats.hasSkis && s.stats.hasLiftPass, `delivered skis and pass cost the quoted €${total}`);
  const poor = player(total - 1);
  M.applySkiHireCommand(poor, order, world);
  ok(poor.stats.money === total - 1 && !poor.stats.hasSkis && !poor.stats.hasLiftPass, "a euro short gets neither");
}

const friends = (moneyA, moneyB) => {
  let now = 1000;
  const wires = [];
  const side = (id, money) => {
    const s = player(money);
    const g = new M.GiveNet({ send: (op, _q, d) => (wires.push([id, op, d]), true), selfId: () => id, getState: () => s, toast: () => {}, now: () => now });
    return { s, g };
  };
  const a = side(1, moneyA);
  const b = side(2, moneyB);
  const flush = () => {
    while (wires.length) {
      const [from, op, d] = wires.shift();
      (from === 1 ? b : a).g.receive(from, "friend", op, M.GIVE_QID, d);
    }
  };
  const hand = (n) => {
    now += 60;
    const held = a.g.offer(2, "Bertta", { kind: "eur", n });
    flush();
    b.g.accept();
    flush();
    return held;
  };
  return { a, b, hand, flush };
};
{
  const { a, b, hand } = friends(200, 0);
  hand(50);
  ok(
    a.s.stats.money === 150 && b.s.stats.money === 50,
    `€50 handed over leaves one wallet and lands in the other (€${a.s.stats.money} and €${b.s.stats.money})`,
  );
  hand(50);
  ok(a.s.stats.money === 100 && b.s.stats.money === 100, "so does the next €50");
  ok(!hand(50) && a.s.stats.money + b.s.stats.money === 200, `more than €${M.EUR_DAY_OUT} a day is not held out`);
}
{
  const { b } = friends(0, 0);
  for (const n of [1_000_000, 51, -50, 0.5]) b.g.receive(1, "friend", "open", M.GIVE_QID, [2, 7, "eur", "", n, 0, 0]);
  ok(b.g.pendingLabel() === null, "a friend can hold out only the sums the game offers");
  b.g.receive(1, "friend", "done", M.GIVE_QID, [2, 7, "eur", "", 100, 0, 0]);
  ok(b.s.stats.money === 0, "and money that was never accepted does not arrive");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
