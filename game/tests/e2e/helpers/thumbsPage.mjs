// Runs in the page of the game. Playwright sends it as source, so it may use nothing from this module's scope.

/** A clock the film steps by hand, and the length and script time of every frame while it runs by itself. */
export function installFilmClock() {
  if (window.__film) return;
  const MAX_FRAMES = 90000;
  const FILM_IDS = 1e9;
  const raf = requestAnimationFrame.bind(window);
  const caf = cancelAnimationFrame.bind(window);
  const now = performance.now.bind(performance);
  const later = setTimeout.bind(window);
  const forget = clearTimeout.bind(window);
  const film = { on: false, t: 0, offset: 0, lengths: [], script: [] };
  let frames = [];
  let timers = [];
  const handedOver = new Map();
  let ids = FILM_IDS;
  let cost = 0;
  let last = 0;

  const timed = (f) => (t) => {
    const start = now();
    f(t + film.offset);
    cost += now() - start;
  };
  const handsOver =
    (id, f) =>
    (...args) => {
      handedOver.delete(id);
      f(...args);
    };
  const queue = (f) => {
    frames.push([++ids, f]);
    return ids;
  };
  const beat = () => {
    const t = now();
    if (last && !film.on && film.lengths.length < MAX_FRAMES) {
      film.lengths.push(t - last);
      film.script.push(cost);
    }
    last = film.on ? 0 : t;
    cost = 0;
    raf(beat);
  };
  raf(beat);

  performance.now = () => (film.on ? film.t : now() + film.offset);
  window.requestAnimationFrame = (f) => (film.on ? queue(f) : raf((t) => (film.on ? queue(f) : timed(f)(t))));
  window.cancelAnimationFrame = (id) => {
    frames = frames.filter(([i]) => i !== id);
    caf(handedOver.get(id) ?? id);
  };
  window.setTimeout = (f, ms = 0, ...args) => {
    if (!film.on || typeof f !== "function") return later(f, ms, ...args);
    timers.push({ id: ++ids, at: film.t + ms, f, args });
    return ids;
  };
  window.clearTimeout = (id) => {
    timers = timers.filter((q) => q.id !== id);
    forget(handedOver.get(id) ?? id);
  };

  let unpin = () => {};
  // the server's clock runs on in real time while the film's stands: what it stamps is moved to the film's time, or a friend and the villagers of their page move in slow motion
  const pinServerClock = () => {
    const net = window.__leviNet?.remotes;
    if (!net?.clockKnown()) return;
    const { clock, ingest } = net;
    const villagers = window.__levi?.npcShare;
    const onWire = villagers?.onWire;
    const filmed = (serverMs) => serverMs - (net.serverDate() - net.serverNow());
    net.clock(net.serverDate());
    net.clock = () => {};
    net.ingest = (serverMs, ...rest) => ingest.call(net, filmed(serverMs), ...rest);
    if (villagers) villagers.onWire = ([kind, owner, serverMs, ...rest]) => onWire.call(villagers, [kind, owner, filmed(serverMs), ...rest]);
    unpin = () => {
      net.clock = clock;
      net.ingest = ingest;
      if (villagers) villagers.onWire = onWire;
      unpin = () => {};
    };
  };

  /** `together` keeps this page level with others that are stepped at the same time, instead of with the server. */
  film.start = ({ together = false } = {}) => {
    film.t = performance.now();
    film.on = true;
    if (together) pinServerClock();
  };
  film.stop = () => {
    unpin();
    const ahead = film.t - now() - film.offset;
    film.offset = film.t - now();
    film.on = false;
    for (const [id, f] of frames) handedOver.set(id, raf(timed(handsOver(id, f))));
    for (const { id, at, f, args } of timers) handedOver.set(id, later(handsOver(id, f), Math.max(0, at - film.t), ...args));
    frames = [];
    timers = [];
    const net = window.__leviNet?.remotes;
    return { ahead, gap: net?.clockKnown() ? net.serverNow() - net.serverDate() : 0 };
  };
  film.tick = async (ms) => {
    film.t += ms;
    window.__thumbs?.tick();
    const due = timers.filter((q) => q.at <= film.t);
    timers = timers.filter((q) => q.at > film.t);
    for (const { f, args } of due) f(...args);
    await Promise.resolve();
    const waiting = frames;
    frames = [];
    for (const [, f] of waiting) f(film.t);
    await new Promise((done) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = done;
      channel.port2.postMessage(0);
    });
  };
  window.__film = film;
}

/** What a button says to a player: its text, and its name and hint, which an icon or an unread number leaves out of the text. */
export function buttonWords(e) {
  const named = [e, ...e.querySelectorAll("[aria-label], [title]")];
  return [e.innerText, ...named.flatMap((n) => [n.getAttribute("aria-label"), n.getAttribute("title")])].map((w) => (w ?? "").trim()).filter(Boolean);
}

/** Thumbs that hold the stick, drag the camera and press the pedals, steering along a line until it ends. They touch through `window.__finger`. */
export function installThumbs() {
  window.__thumbs?.done("installed again");
  clearInterval(window.__thumbs?.timer);
  const STICK = { id: 1, x: 130, y: innerHeight - 95, r: 52 };
  const CAMERA = { id: 3, x: 480, y: 110, left: 330, right: 640 };
  const PEDAL = 5;
  const L = window.__levi;
  const down = new Map();
  let drag = null;
  let pedal = null;
  let job = null;

  const touch = (type, id, x, y) => {
    if (type === "touchEnd") down.delete(id);
    else down.set(id, { x, y });
    window.__finger([type, id, { x, y }]);
  };
  const lift = (id) => {
    const at = down.get(id);
    if (at) touch("touchEnd", id, at.x, at.y);
  };
  const stick = (x, y) => {
    if (!down.has(STICK.id)) touch("touchStart", STICK.id, STICK.x, STICK.y);
    touch("touchMove", STICK.id, STICK.x + x * STICK.r, STICK.y - y * STICK.r);
  };
  const dropCamera = () => {
    lift(CAMERA.id);
    drag = null;
  };
  const turn = (angle) => {
    if (Math.abs(angle) < 0.1) return dropCamera();
    if (!drag) {
      drag = { x: CAMERA.x, y: CAMERA.y };
      return touch("touchStart", CAMERA.id, drag.x, drag.y);
    }
    drag.x += Math.max(-9, Math.min(9, -angle * 14));
    if (drag.x < CAMERA.left || drag.x > CAMERA.right) return dropCamera();
    touch("touchMove", CAMERA.id, drag.x, drag.y);
  };
  const shown = (e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    for (let p = e; p; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (c.display === "none" || c.visibility === "hidden" || Number(c.opacity) === 0) return false;
    }
    return true;
  };
  const button = (selector, text = null) => {
    const want = text && new RegExp(text, "i");
    const e = [...document.querySelectorAll(selector)].find((q) => shown(q) && (!want || window.__buttonWords(q).some((w) => want.test(w))));
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    const top = document.elementFromPoint(x, y);
    const covered = top && !e.contains(top) && !top.contains(e) ? String(top.className || top.tagName) : undefined;
    return { x, y, w: Math.round(r.width), h: Math.round(r.height), text: e.innerText.replace(/\s+/g, " ").trim(), covered };
  };
  const press = (selector) => {
    if (pedal === selector) return;
    lift(PEDAL);
    const b = selector && button(selector);
    pedal = b ? selector : null;
    if (b) touch("touchStart", PEDAL, b.x, b.y);
  };

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  const vehicle = () => L.state.drive?.vehicles.find((v) => v.id === L.state.drive.current) ?? null;
  const stoodStill = (m, seconds, metres) => {
    const t = performance.now();
    job.seen ??= { x: m.x, z: m.z, t };
    if (t - job.seen.t < seconds * 1000) return false;
    const still = Math.hypot(m.x - job.seen.x, m.z - job.seen.z) < metres;
    job.seen = null;
    return still;
  };

  const walkOn = () => {
    const m = L.state.interior ?? L.state.player;
    const near = L.state.interior ? 0.35 : 1;
    while (job.line.length > 1 && Math.hypot(job.line[0][0] - m.x, job.line[0][1] - m.z) < near) job.line.shift();
    const dx = job.line[0][0] - m.x;
    const dz = job.line[0][1] - m.z;
    const d = Math.hypot(dx, dz) || 1;
    if (job.line.length === 1 && d < job.stop) return done("there");
    if (stoodStill(m, 2.5, 0.4)) return done(`jammed at ${m.x.toFixed(1)}, ${m.z.toFixed(1)}`);
    const yaw = L.rig.yaw;
    if (job.camera) turn(wrap(Math.atan2(-dx, -dz) - yaw));
    stick((job.push * (Math.cos(yaw) * dx - Math.sin(yaw) * dz)) / d, (job.push * (-Math.sin(yaw) * dx - Math.cos(yaw) * dz)) / d);
  };
  const driveOn = (car, off) => {
    const t = performance.now();
    if (job.backUntil > t) {
      stick(off > 0 ? 1 : -1, 0);
      return press(".pedal.brk");
    }
    if (stoodStill(car, 1.5, 0.5)) {
      job.backUntil = t + 1600;
      return press(null);
    }
    const speed = Math.abs(car.speed);
    const top = Math.abs(off) > 0.7 ? 4 : job.top;
    stick(clamp(-off * 1.8), 0);
    press(speed > top + 1.5 ? ".pedal.brk" : speed < top ? ".pedal.gas" : null);
  };
  const rideOn = () => {
    const car = vehicle();
    if (job.car !== (car?.id ?? null)) return done("got out");
    const m = car ?? L.state.player;
    const speed = car ? Math.abs(car.speed) : Math.hypot(m.vx, m.vz);
    while (job.line.length && Math.hypot(job.line[0][0] - m.x, job.line[0][1] - m.z) < 5 + speed * 0.9) job.line.shift();
    if (!job.line.length) return done("end of the line");
    const off = wrap(Math.atan2(-(job.line[0][0] - m.x), -(job.line[0][1] - m.z)) - m.yaw);
    if (car) return driveOn(car, off);
    if (stoodStill(m, 9, 1.5)) return done(`stuck at ${m.x.toFixed(1)}, ${m.z.toFixed(1)}`);
    stick(clamp(-off * 1.8), speed > job.top ? -0.8 : speed < 6 && Math.abs(off) < 1.6 ? 0.9 : 0);
  };
  const brakeOn = () => {
    const car = vehicle();
    if (!car || Math.abs(car.speed) < 0.5) return done("stands");
    press(car.speed > 0 ? ".pedal.brk" : ".pedal.gas");
  };

  const done = (why) => {
    job = null;
    thumbs.end = why;
    press(null);
    dropCamera();
    lift(STICK.id);
  };
  const start = (next) => {
    thumbs.end = null;
    job = next;
  };
  const thumbs = {
    end: null,
    button,
    done,
    walk: (line, { stop, push, camera }) => start({ step: walkOn, line: [...line], stop, push, camera }),
    ride: (line, { top }) => {
      const m = vehicle() ?? L.state.player;
      const away = line.map(([x, z]) => Math.hypot(x - m.x, z - m.z));
      start({ step: rideOn, line: line.slice(away.indexOf(Math.min(...away))), top, car: vehicle()?.id ?? null });
    },
    brake: () => start({ step: brakeOn }),
    tick: () => job?.step(),
  };
  thumbs.timer = setInterval(() => window.__film.on || thumbs.tick(), 33);
  window.__thumbs = thumbs;
}

/** Copies what the game plays: `start()`, then `stop()` gives the sample rate and the samples as base64 of 16-bit numbers. */
export function installRecorder() {
  if (window.__recorder) return;
  const out = window.__leviAudio.e;
  const node = out.ctx.createScriptProcessor(4096, 2, 1);
  let chunks = null;
  node.onaudioprocess = ({ inputBuffer }) => {
    if (!chunks) return;
    const [left, right] = [inputBuffer.getChannelData(0), inputBuffer.getChannelData(1)];
    chunks.push(Int16Array.from(left, (v, i) => clamp16((v + right[i]) / 2)));
  };
  const clamp16 = (v) => Math.max(-1, Math.min(1, v)) * 32767;
  out.clip.connect(node);
  node.connect(out.ctx.destination);
  window.__recorder = {
    start: () => {
      chunks = [];
    },
    stop: () => {
      let text = "";
      for (const chunk of chunks) text += String.fromCharCode(...new Uint8Array(chunk.buffer));
      chunks = null;
      return { rate: out.ctx.sampleRate, samples: btoa(text) };
    },
  };
}
