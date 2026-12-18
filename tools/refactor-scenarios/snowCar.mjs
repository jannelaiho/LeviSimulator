import { fp, rng, loadSim } from "./sim-lib.mjs";

export const setup = () => loadSim(`export { newState } from "./src/sim/state.ts";\nexport { VEHICLE_SPECS } from "./src/sim/vehicleBase.ts";`);

const KINDS = ["car", "car", "taxi", "van", "pickup", "police"];
const SURF = ["road", "packed", "powder", "ice"];

export default (M, seed, _T, shared) => {
  const rnd = rng(seed);
  const s = shared.newState(0, 0, seed);
  const kind = KINDS[seed % KINDS.length];
  const colors = ["#9e2020", "#ececec", "#2020aa", "#20aa20", "#111111"];
  const v = {
    id: 1,
    kind,
    name: seed % 3 === 0 ? "Volvo 4x4" : seed % 3 === 1 ? "Kuljettaja van" : "Saab",
    color: colors[seed % colors.length],
    x: 0,
    y: 0,
    z: 0,
    yaw: rnd() * 6,
    vx: 0,
    vz: 0,
    steer: 0,
    speed: 0,
    damage: 0,
    propId: -1,
    stuckT: 0,
    braking: false,
    drift: 0,
    stolen: false,
  };
  const sp = shared.VEHICLE_SPECS[kind];
  const tr = M.carTraits(v);
  const I = M.CAR_IN;
  const log = [];
  s.driveMsgCd = 0;
  let inp = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  const w = new Proxy({ features: {} }, { get: (t, k) => (k in t ? t[k] : () => 0) });
  let surf = 0,
    depth = 0;
  for (let t = 0; t < 4000; t++) {
    if (t % 60 === 0) {
      inp = { forward: [1, 1, 0.5, 0, -1, 1][Math.floor(rnd() * 6)], right: (rnd() - 0.5) * 2, run: false, jump: false, camYaw: 0, handbrake: rnd() < 0.2 };
      surf = Math.floor(rnd() * 4);
      depth = rnd() < 0.5 ? 0 : rnd();
    }
    I.steer = inp.right;
    I.surface = SURF[surf];
    I.depth = depth;
    I.uphill = Math.sin(t / 300) * 0.2;
    I.extraResist = depth > 0.5 ? 0.3 : 0;
    I.maxV = sp.maxV;
    I.handbrake = !!inp.handbrake;
    I.N.x = 0.05 * Math.sin(t / 200);
    I.N.z = 0.08;
    I.N.y = Math.sqrt(1 - I.N.x * I.N.x - I.N.z * I.N.z);
    M.stepSnowCar(s, v, sp, tr, inp, w, 1 / 60);
    log.push(`t,${t},${fp([v.x, v.z, v.yaw, v.vx, v.vz, v.drift, v.slip, v.wspin, v.stuckT, v.rock, v.yawV, v.braking])},${fp(s.snowAx)},${fp(s.events)}`);
    s.events.length = 0;
  }
  return log;
};
