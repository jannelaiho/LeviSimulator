// Other players see taxis and keep static cars after a remote driver leaves.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1", online: true })));
  await Promise.all([A, B].map((p) => until(p, () => window.__leviNet.remotes.map.size, null, 20000)));
  await Promise.all(
    [A, B].map((p) =>
      p.evaluate(() => {
        window.__leviNet.arrivePending = 0;
      }),
    ),
  );

  const idB = await B.evaluate(() => window.__leviNet.selfId);
  const target = await A.evaluate(() => {
    const p = window.__levi.state.player;
    return { x: p.x, z: p.z };
  });
  await B.evaluate(({ x, z }) => {
    window.__levi.commands.push({ type: "drive", cmd: { a: "arriveTaxi", name: "the other player", x, z } });
  }, target);
  const remoteTaxi = await until(
    A,
    (id) => {
      const r = window.__leviNet.remotes.map.get(id);
      return r?.cur?.mode === "drive" && r.cur.veh > 0 ? { veh: r.cur.veh, kind: r.car?.kind ?? null } : null;
    },
    idB,
    5000,
  );
  check(remoteTaxi?.kind === "taxi", `A sees B's arrival taxi (${remoteTaxi?.kind ?? "none"})`);
  check(
    await A.evaluate((id) => {
      const c = window.__leviNet.remotes.map.get(id)?.car;
      return !!c && window.__leviNet.rideOffers(c.x, c.z, 1).length === 0;
    }, idB),
    "B's AI taxi is visible but cannot be boarded as a shared ride",
  );

  await B.evaluate(() => {
    const t = window.__levi.state.drive.taxi;
    t.arrive = false;
    t.t = 3.7;
    t.dest.x = t.x;
    t.dest.z = t.z;
  });
  check(!!(await until(B, () => window.__levi.state.player.mode === "walk", null, 5000)), "B gets out of the arrival taxi");

  const car = await B.evaluate(() => {
    const L = window.__levi,
      p = L.state.player;
    const cars = L.drive
      .takeables()
      .filter((t) => t.kind === "car" || t.kind === "van" || t.kind === "pickup" || t.kind === "mound")
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const c = cars[0];
    if (!c) return null;
    const kind = c.kind === "mound" ? "car" : c.kind;
    L.commands.push({ type: "teleport", x: c.x + 2.2, z: c.z, yaw: Math.PI / 2 });
    L.commands.push({ type: "drive", cmd: { a: "enterProp", propId: c.id, kind, x: c.x, z: c.z, yaw: c.yaw + Math.PI, color: c.color } });
    return { id: c.id, kind };
  });
  check(!!car, `B takes a parked ${car?.kind ?? "vehicle"}`);
  const hidden = car && (await until(A, (id) => window.__levi.drive.netTaken.has(id), car.id, 15000));
  check(!!hidden, "A hides the parked copy while B drives it");

  await B.context().close();
  const released =
    car &&
    (await until(
      A,
      ({ id, player }) => !window.__leviNet.remotes.map.has(player) && !window.__levi.drive.netTaken.has(id),
      { id: car.id, player: idB },
      15000,
    ));
  check(!!released, "A restores the parked car after B leaves");
  checkNoErrors("A", A);

  const C = watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
  await boot(C, { query: "&lowgfx=1", online: true });
  await C.evaluate(() => {
    window.__leviNet.arrivePending = 0;
  });
  check(
    !!car && (await until(C, (id) => window.__leviNet.client.status === "online" && !window.__levi.drive.netTaken.has(id), car.id, 15000)),
    "a late-joining player receives the restored parked car from the room",
  );
  checkNoErrors("C", C);
} catch (e) {
  await exception(e);
}
await finish(browser);
