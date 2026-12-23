import { bundle } from "./bundle.mjs";

const { MODES, VEHICLES, validState, yawToWire } = await bundle(`export { MODES, VEHICLES, validState, yawToWire } from "./src/net/protocol.ts";`);

const SEND_MS = 100;
const SELF = 1;
const NOTHING = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, intox: 0, flags: 0, steer: 0, vehicle: null, vcol: 0, interior: "", pose: null };

const codeOf = (what, names, name) => {
  const code = names.indexOf(name);
  if (code < 0) throw new Error(`a friend's ${what} "${name}" is not one of ${names.join(", ")}`);
  return code;
};

/**
 * What a friend's game sends, from named fields: metres, radians, metres a second, `steer` -1 to 1, `vehicle` by name.
 * `mode` must be given. Throws on a name the wire does not have and on a state the server would change or refuse.
 */
export function friendState({ mode, ...given }) {
  for (const [name, value] of Object.entries(given)) {
    if (!(name in NOTHING)) throw new Error(`a friend's state has no "${name}", only mode, ${Object.keys(NOTHING).join(", ")}`);
    if (value === undefined || (typeof NOTHING[name] === "number" && !Number.isFinite(value))) throw new Error(`a friend's "${name}" is ${value}`);
  }
  const s = { ...NOTHING, ...given };
  const state = [
    Math.round(s.x * 100),
    Math.round(s.y * 100),
    Math.round(s.z * 100),
    yawToWire(s.yaw),
    codeOf("mode", MODES, mode),
    Math.round(s.speed * 100),
    s.intox,
    s.flags,
    Math.round(s.steer * 100),
    s.vehicle === null ? 0 : codeOf("vehicle", VEHICLES, s.vehicle) + 1,
    s.vcol,
    s.interior,
  ];
  if (s.pose !== null) state.push(s.pose);
  const passed = validState(state);
  if (!passed || passed.length !== state.length || passed.some((v, i) => v !== state[i]))
    throw new Error(`the server would not pass on ${JSON.stringify({ mode, ...given })}: ${JSON.stringify(state)} becomes ${JSON.stringify(passed)}`);
  return state;
}

/** Friends are drawn by `performance.now`, which hardly moves while a test runs its frames: from here on only `pass` moves it. */
export function friendClock() {
  let now = 1e6;
  performance.now = () => now;
  return {
    get now() {
      return now;
    },
    pass: (ms) => (now += ms),
  };
}

/**
 * Plays `remotes` (a RemotePlayers) before `camera`. Friends are given as `{ id, mode, … }`, see friendState.
 * `idleTime` holds the idle animation at that second, for a test that compares two poses of a standing friend.
 */
export class FriendScreen {
  constructor(remotes, camera, clock, { idleTime = null } = {}) {
    Object.assign(this, { remotes, camera, clock, idleTime });
  }

  hear(friends) {
    const entries = friends.map(({ id, ...state }) => {
      if (id === SELF || !this.remotes.map.has(id)) throw new Error(`friend ${id} was not added, so nothing would be drawn`);
      return [id, 0, ...friendState(state)];
    });
    this.remotes.ingest(this.clock.now, entries, SELF);
  }

  /** The first frame in which friends are drawn, after a second of the same state. Throws like `keep`. */
  arrive(friends) {
    for (let i = 0; i < 3; i++) {
      this.hear(friends);
      this.clock.pass(300);
    }
    this.frame(0.016);
    this.expectModes(friends);
  }

  frame(dt) {
    this.clock.pass(dt * 1000);
    this.remotes.update(dt, this.idleTime ?? this.clock.now / 1000, this.camera, 12, false);
  }

  /** Friends who go on sending the same state for `seconds`. Throws if one is still drawn in another mode at the end. */
  keep(friends, seconds, dt = 1 / 60, eachFrame = () => {}) {
    let next = this.clock.now;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      if (this.clock.now >= next - 1e-6) {
        this.hear(friends);
        next += SEND_MS;
      }
      this.frame(dt);
      eachFrame();
    }
    this.expectModes(friends);
  }

  expectModes(friends) {
    for (const { id, mode } of friends) {
      const drawn = this.remotes.map.get(id).cur?.mode;
      if (drawn !== mode) throw new Error(`friend ${id} sent "${mode}" but is drawn in mode "${drawn}"`);
    }
  }
}
