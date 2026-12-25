// Fills a room on a LOCAL server with simulated players and counts its messages by kind (docs/agent-testing-run.md).
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { DEFAULT_ROOM, F, MODES, PROTO, ROOM_CAP, SERVER_FX, VEHICLES, yawToWire } from "../../../src/net/protocol.ts";
import { SendClock, sendGap } from "../../../src/net/sendRule.ts";
import { fellY } from "../../../src/world/fell.ts";
import { EVERY_S } from "./lift-ride.mjs";

const SEND_MS = 100;
const PING_MS = 4000;
const JOIN_MS = 10_000;
const SPREAD_PATHS = 24;
const WORLD = new URL("../../../public/world/", import.meta.url);
const SQUARE = { x: -1414, z: -1834 };
export const MIX = { walk: 6, ski: 2, drive: 2 };

/** The simulated players must never reach the live game or the preview. */
export function localServer(server) {
  const url = new URL(server);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error(`crowd: only a local server is allowed, not ${url.hostname}`);
  return `${url.protocol === "https:" || url.protocol === "wss:" ? "wss" : "ws"}://${url.host}/api/ws`;
}

const rides = new Map();

/** Where a rider of this lift is every half second, from the bottom until they have got off. */
export function liftRide(id) {
  if (!rides.has(id)) {
    const script = fileURLToPath(new URL("lift-ride.mjs", import.meta.url));
    const run = promisify(execFile)(process.execPath, [script, id], { maxBuffer: 1 << 24 });
    rides.set(
      id,
      run.then(({ stdout }) => JSON.parse(stdout.slice(stdout.lastIndexOf("\n") + 1))),
    );
  }
  return rides.get(id);
}

export function kindOf(data) {
  if (data === "ping" || data === "pong") return data;
  try {
    const m = JSON.parse(data);
    const quest = m[0] === "q" ? m[2] : m[0] === "Q" ? m[4] : "";
    return quest ? `${m[0]}:${quest}` : String(m[0]);
  } catch {
    return "?";
  }
}

export class Tally {
  sent = new Map();
  received = new Map();
  startedAt = performance.now();

  add(direction, data) {
    const kind = kindOf(data);
    const row = this[direction].get(kind) ?? { messages: 0, bytes: 0 };
    row.messages++;
    row.bytes += Buffer.byteLength(data);
    this[direction].set(kind, row);
  }

  reset() {
    this.sent.clear();
    this.received.clear();
    this.startedAt = performance.now();
  }

  /** `players`: how many clients this tally listened to, for the figures of one player */
  perMinute(players = 1) {
    const minutes = (performance.now() - this.startedAt) / 60_000;
    const table = (rows) => {
      const all = [...rows].map(([kind, r]) => [
        kind,
        { messages: +(r.messages / minutes / players).toFixed(1), kB: +(r.bytes / 1024 / minutes / players).toFixed(1) },
      ]);
      return Object.fromEntries(all.sort((a, b) => b[1].messages - a[1].messages));
    };
    return { minutes: +minutes.toFixed(2), players, sent: table(this.sent), received: table(this.received) };
  }
}

/** Counts a real browser player's messages, also on a connection that is already open. */
export async function tallyPage(page) {
  const tally = new Tally();
  const cdp = await page.context().newCDPSession(page);
  const sockets = new Map();
  cdp.on("Network.webSocketCreated", (e) => sockets.set(e.requestId, e.url));
  const count = (direction) => (e) => {
    const url = sockets.get(e.requestId);
    if (!url || url.includes("/api/ws")) tally.add(direction, e.response.payloadData);
  };
  cdp.on("Network.webSocketFrameSent", count("sent"));
  cdp.on("Network.webSocketFrameReceived", count("received"));
  await cdp.send("Network.enable");
  tally.reset();
  return Object.assign(tally, { stop: () => cdp.detach() });
}

function loadHeights() {
  const meta = JSON.parse(readFileSync(new URL("meta.json", WORLD), "utf8"));
  const raw = readFileSync(new URL(meta.heightFile, WORLD));
  const n = meta.heightGrid;
  const at = (i, j) => fellY(meta.heightMin + (raw.readUInt16LE((j * n + i) * 2) * (meta.heightMax - meta.heightMin)) / 65535);
  const grid = (v) => Math.max(0, Math.min(n - 1.001, ((v + meta.size / 2) / meta.size) * (n - 1)));
  return (x, z) => {
    const [gx, gz] = [grid(x), grid(z)];
    const [i, j] = [Math.floor(gx), Math.floor(gz)];
    const [fx, fz] = [gx - i, gz - j];
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fz) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fz;
  };
}

const gap = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lengthOf = (points) => points.reduce((sum, p, i) => (i ? sum + gap(points[i - 1], p) : 0), 0);

function loadPaths(centre, spread) {
  const { roads, pistes } = JSON.parse(readFileSync(new URL("features.json", WORLD), "utf8"));
  const away = (r) => Math.min(...r.points.map((p) => gap(p, [centre.x, centre.z])));
  const nearest = (list, most) => {
    const all = list
      .filter((r) => lengthOf(r.points) > 40)
      .map((r) => ({ points: r.points, away: away(r) }))
      .sort((a, b) => a.away - b.away);
    const chosen = spread ? all.filter((_, i) => i % Math.ceil(all.length / SPREAD_PATHS) === 0) : all.slice(0, most);
    return chosen.map((r) => r.points);
  };
  const kinds = (...names) => roads.filter((r) => names.includes(r.kind));
  const slopes = pistes.filter((p) => p.type === "downhill" && !p.area);
  return { walk: nearest(kinds("path"), 3), ski: nearest(slopes, 4), drive: nearest(kinds("street", "main"), 5) };
}

/** The point `metres` along the line, turning back at its ends; `side` is the distance to the right of it. */
export function along(points, metres, side = 0) {
  const total = lengthOf(points);
  const lap = metres % (2 * total);
  const back = lap > total;
  let left = back ? 2 * total - lap : lap;
  let i = 1;
  while (i < points.length - 1 && left > gap(points[i - 1], points[i])) {
    left -= gap(points[i - 1], points[i]);
    i++;
  }
  const [a, b] = [points[i - 1], points[i]];
  const d = gap(a, b) || 1;
  const [ux, uz] = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  const [dx, dz] = back ? [-ux, -uz] : [ux, uz];
  return { x: a[0] + ux * left - dz * side, z: a[1] + uz * left + dx * side, yaw: Math.atan2(-dx, -dz) };
}

const COLOURS = [0xe8412c, 0xff7a1a, 0xffd23a, 0x2fb3e8, 0x1d5fd6, 0x3ac46a, 0xc42a7a, 0x7a3ad6, 0xf2f2f2, 0x16a6a0];
const CARS = ["car", "van", "snowmobile", "pickup"];
const PACE = { walk: 1.5, ski: 9, drive: 8 };
const NAMES = { walk: "Walker", ski: "Skier", drive: "Driver", lift: "Rider" };
export const mixJobs = (mix) =>
  Object.entries(mix)
    .flatMap(([job, n]) => Array.from({ length: n }, (_, i) => ({ job, at: (i + 0.5) / n })))
    .sort((a, b) => a.at - b.at)
    .map((j) => j.job);
const pick = (list, i) => list[i % list.length];
const newSession = () => `crowd${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;

export class CrowdPlayer {
  id = 0;
  room = "";
  roster = new Set();
  others = new Map();
  hops = [];
  heard = [];
  closed = null;
  notice = "";
  session = newSession();

  constructor(i, job, path, spec) {
    Object.assign(this, { i, job, path }, spec);
    if (this.interior && !(Number.isFinite(this.x) && Number.isFinite(this.z)))
      throw new Error(`crowd: a player in ${this.interior} needs x and z in the room`);
    this.nick = `${NAMES[job]}${i + 1}`;
    this.look = [pick(COLOURS, i), 0x20242c, pick(COLOURS, i + 3), pick(COLOURS, i + 5), 0x111111, i % 7, i % 3];
    this.from = i * 17;
    if (job === "lift" && !this.wait) this.board();
    this.side = job === "drive" ? 1.8 : ((i * 7) % 5) - 2;
  }

  /** Gets on at the bottom now; with `wait: true` a lift rider stands there until this is called. */
  board() {
    this.boarded = performance.now();
  }

  liftState() {
    const { type, speed, foot, places } = this.ride;
    const k = this.boarded === undefined ? 0 : Math.min((performance.now() - this.boarded) / 1000 / EVERY_S, places.length - 1);
    const i = Math.floor(k);
    const [a, b] = [places[i], places[Math.min(i + 1, places.length - 1)]];
    // the last place is beside the top station, where the rider got off
    const off = i >= places.length - 2 && k > 0;
    const riding = this.boarded !== undefined && !off;
    const along = () => a.map((v, n) => (n < 3 ? v + (b[n] - v) * (k - i) : v));
    const [x, y, z, yaw] = riding ? along() : off ? places.at(-1) : foot;
    const seated = riding && (type === "chair_lift" || type === "gondola" || type === "other");
    return [
      Math.round(x * 100),
      Math.round(y * 100),
      Math.round(z * 100),
      yawToWire(yaw),
      MODES.indexOf(riding ? "lift" : off ? "ski" : "walk"),
      riding ? speed * 100 : 0,
      0,
      F.grounded | F.hasSkis | (seated ? F.seated : 0) | (seated && type === "gondola" ? F.gondola : 0),
      0,
      0,
      0,
      "",
    ];
  }

  join(room) {
    this.abandon?.(`${this.nick} joined again`);
    this.room = "";
    let timer;
    const joined = new Promise((resolve, reject) => {
      this.abandon = (why) => reject(new Error(`crowd: ${why}`));
      timer = setTimeout(() => reject(new Error(`crowd: ${this.nick} got no answer from room ${room}. ${this.notice}`)), JOIN_MS);
      this.roster.clear();
      this.others.clear();
      const ws = new WebSocket(`${this.url}?room=${encodeURIComponent(room)}`);
      this.ws = ws;
      ws.onopen = () => this.send(["h", PROTO, this.nick, this.look, this.session, [0, 0, 0, "crowd", 1], SERVER_FX]);
      ws.onclose = (e) => {
        if (this.ws !== ws) return;
        reject(new Error(`crowd: ${this.nick} was closed with ${e.code} ${e.reason}`));
        this.leave();
        this.closed = { code: e.code, reason: e.reason };
      };
      ws.onmessage = (e) => {
        if (this.ws !== ws) return;
        this.tally.add("received", e.data);
        if (e.data !== "pong") this.hear(JSON.parse(e.data), room, resolve, reject);
      };
    });
    return joined.finally(() => clearTimeout(timer));
  }

  hear(m, room, resolve, reject) {
    if (m[0] === "f") {
      this.hops.push(room);
      console.warn(`crowd: room ${room} is full, ${this.nick} goes to ${m[1]}`);
      this.abandon = null;
      this.join(m[1]).then(resolve, reject);
    } else if (m[0] === "w") {
      this.id = m[1].id;
      this.room = m[1].room;
      this.resumed = m[1].re === 1;
      this.fx = m[1].fx ?? 0;
      this.watchers = m[1].wt ?? 0;
      this.closed = null;
      for (const p of m[1].players) this.meet(p.id, p.s);
      this.abandon = null;
      this.start();
      resolve(this);
    } else if (m[0] === "j") this.meet(m[1]);
    else if (m[0] === "S") for (const e of m[2]) this.see(e[0], e.slice(2));
    else if (m[0] === "E") this.watchers = m[1];
    else if (m[0] === "l") this.roster.delete(m[1]), this.others.delete(m[1]);
    else if (m[0] === "c") this.heard.push(m[3]);
    else if (m[0] === "e") this.notice = String(m[2]);
  }

  meet(id, s) {
    this.roster.add(id);
    this.others.set(id, { samples: [] });
    if (s) this.see(id, s);
  }

  see(id, s) {
    const other = this.others.get(id);
    if (other) other.samples = [{ x: s[0] / 100, z: s[2] / 100, speed: s[5] / 100, mode: MODES[s[4]], veh: s[9], vcol: s[10], interior: s[11] }];
  }

  send(m) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const data = typeof m === "string" ? m : JSON.stringify(m);
    this.tally.add("sent", data);
    this.ws.send(data);
  }

  state(seconds = (performance.now() - this.t0) / 1000) {
    // indoors a place is counted in metres of that room
    if (this.interior)
      return [this.x, this.y ?? 0, this.z]
        .map((v) => Math.round(v * 100))
        .concat(yawToWire(this.yaw ?? 0), MODES.indexOf("inside"), 0, 0, F.grounded, 0, 0, 0, this.interior);
    if (this.job === "lift") return this.liftState();
    const speed = this.moving ? PACE[this.job] : 0;
    const at = along(this.path, this.from + seconds * speed, this.side);
    const driving = this.job === "drive";
    return [
      Math.round(at.x * 100),
      Math.round(this.heightAt(at.x, at.z) * 100),
      Math.round(at.z * 100),
      yawToWire(at.yaw),
      MODES.indexOf(this.job),
      speed * 100,
      0,
      F.grounded | (this.job === "ski" ? F.hasSkis : 0),
      0,
      driving ? VEHICLES.indexOf(pick(CARS, this.i)) + 1 : 0,
      driving ? pick(COLOURS, this.i) : 0,
      "",
    ];
  }

  start() {
    this.stopTimers();
    const clock = new SendClock();
    const step = () => {
      const s = this.state();
      const gap = this.fullRate ? 0 : sendGap(this.fx, this.watchers, s, [...this.others.values()]);
      if (clock.take(s, performance.now(), gap, false)) this.send(["s", ...s]);
    };
    step();
    this.timers = [setInterval(step, SEND_MS), setInterval(() => this.send("ping"), PING_MS)];
  }

  say(text) {
    this.send(["c", text]);
  }

  stopTimers() {
    for (const t of this.timers ?? []) clearInterval(t);
    this.timers = [];
  }

  /** `code` 1000 leaves the game; 4000 is a dropped connection, whose place the room keeps for a while */
  leave(code = 1000) {
    this.stopTimers();
    this.abandon?.(`${this.nick} left before joining`);
    this.abandon = null;
    this.room = "";
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close(code);
  }
}

export async function fillRoom({
  server,
  room = DEFAULT_ROOM,
  count = ROOM_CAP - 1,
  mix = MIX,
  centre = SQUARE,
  moving = true,
  spread = false,
  fullRate = false,
}) {
  const url = localServer(server);
  const jobs = mixJobs(mix);
  if (!jobs.length) throw new Error("crowd: the mix is empty");
  const heightAt = loadHeights();
  const paths = loadPaths(centre, spread);
  const tally = new Tally();
  const t0 = performance.now();
  const players = [];
  const crowd = {
    players,
    tally,
    add({ room: into = room, ...spec } = {}) {
      const join = (ride) => {
        const i = players.length;
        const job = spec.job ?? pick(jobs, i);
        const path = ride ? null : pick(paths[job], i);
        const p = new CrowdPlayer(i, job, path, { url, heightAt, tally, t0, moving, fullRate, ride, ...spec });
        players.push(p);
        return p.join(into);
      };
      return spec.job === "lift" ? liftRide(spec.lift).then(join) : join();
    },
    stop() {
      for (const p of players) p.leave();
    },
  };
  try {
    for (let i = 0; i < count; i++) await crowd.add();
  } catch (e) {
    crowd.stop();
    throw e;
  }
  tally.reset();
  return crowd;
}

/** What the server of a full room would send, written down beforehand: the same people on the same lines in every run. The player of the page is number 1. */
export function crowdScript({ count = ROOM_CAP - 1, mix = MIX, centre = SQUARE, seconds }) {
  if (!(Number.isInteger(count) && count > 0 && count < ROOM_CAP)) throw new Error(`crowd: from 1 to ${ROOM_CAP - 1} others fit in a room, not ${count}`);
  const jobs = mixJobs(mix);
  const heightAt = loadHeights();
  const paths = loadPaths(centre, false);
  const people = Array.from({ length: count }, (_, i) => {
    const job = pick(jobs, i);
    return new CrowdPlayer(i, job, pick(paths[job], i), { heightAt, moving: true });
  });
  const idOf = (p) => p.i + 2;
  const players = people.map((p) => ({ id: idOf(p), nick: p.nick, look: p.look, s: p.state(0) }));
  const batches = Array.from({ length: Math.ceil((seconds * 1000) / SEND_MS) }, (_, k) =>
    people.map((p) => [idOf(p), 0, ...p.state(((k + 1) * SEND_MS) / 1000)]),
  );
  return { welcome: { id: 1, nick: "Tester", room: "crowd", cap: ROOM_CAP, players, chat: [], fx: SERVER_FX }, batches, everyMs: SEND_MS };
}

export function summary(crowd) {
  const here = crowd.players.filter((p) => p.room);
  const count = (key) => here.reduce((n, p) => Object.assign(n, { [p[key]]: (n[p[key]] ?? 0) + 1 }), {});
  const closed = crowd.players.filter((p) => p.closed).map((p) => ({ nick: p.nick, ...p.closed }));
  return { rooms: count("room"), jobs: count("job"), closed, perPlayerPerMinute: crowd.tally.perMinute(here.length || 1) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      server: { type: "string", default: "http://127.0.0.1:8798" },
      room: { type: "string", default: DEFAULT_ROOM },
      players: { type: "string", default: String(ROOM_CAP - 1) },
      mix: { type: "string", default: Object.values(MIX).join(",") },
      seconds: { type: "string", default: "60" },
      still: { type: "boolean", default: false },
      spread: { type: "boolean", default: false },
      "full-rate": { type: "boolean", default: false },
    },
  });
  const [walk = 0, ski = 0, drive = 0] = values.mix.split(",").map(Number);
  const crowd = await fillRoom({
    server: values.server,
    room: values.room,
    count: Number(values.players),
    mix: { walk, ski, drive },
    moving: !values.still,
    spread: values.spread,
    fullRate: values["full-rate"],
  });
  console.log(`crowd: ${crowd.players.length} players in, for ${values.seconds} s`);
  await new Promise((r) => setTimeout(r, Number(values.seconds) * 1000));
  console.log(JSON.stringify(summary(crowd), null, 1));
  crowd.stop();
}
