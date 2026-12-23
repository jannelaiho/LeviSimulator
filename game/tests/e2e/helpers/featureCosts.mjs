const HOOK = "hook of ";
const DRAWING = "drawing by three.js";

/**
 * Runs in the page before the game. The host of the features is private, so this notes its lists of hooks as they are stored;
 * `window.__nameHooks(renderer)` then puts each hook, and the drawing, inside a function that a profile shows by name.
 */
export function watchHooks(win) {
  const set = win.Map.prototype.set;
  const lists = new Set();
  const isHook = (h) => typeof h?.id === "string" && typeof h.fn === "function" && Array.isArray(h.after);
  win.Map.prototype.set = function (key, value) {
    if (typeof key === "string" && Array.isArray(value) && value.length && isHook(value[0])) lists.add(this);
    return set.call(this, key, value);
  };
  // A profile shows only a name that stands in the source, not one worked out as these are. The code that never runs makes
  // the function too long to inline: V8's heap profile leaves out inlined functions, so the bytes would go to the caller.
  const never = `if (fn === null) { ${"fn(a, b); ".repeat(200)} }`;
  const named = (name, fn) => {
    const key = JSON.stringify(name);
    return Object.assign(new Function("fn", `return { ${key}(a, b) { ${never} return fn(a, b); } }[${key}]`)(fn), { isNamed: true });
  };
  win.__nameHooks = (renderer) => {
    win.Map.prototype.set = set;
    if (!renderer.render.isNamed) renderer.render = named("drawing by three.js", renderer.render.bind(renderer));
    let hooks = 0;
    for (const list of lists)
      for (const [phase, all] of list)
        for (const hook of all) {
          hooks++;
          if (!hook.fn.isNamed) hook.fn = named(`hook of ${hook.id}:${phase}`, hook.fn);
        }
    return hooks;
  };
}

/** Milliseconds from each sample to the next: they come closer together while the page works than while it waits. */
export const sampleTimes = ({ samples, timeDeltas, endTime, startTime }) => {
  const last = endTime - startTime - timeDeltas.reduce((a, b) => a + b, 0);
  return samples.map((_, i) => Math.max(0, i + 1 < samples.length ? timeDeltas[i + 1] : last) / 1000);
};

export const placeOf = ({ functionName, url, lineNumber }) => `${functionName || "(anonymous)"}${url ? ` ${url.split("/").pop()}:${lineNumber + 1}` : ""}`;
const nameOf = ({ functionName, url, lineNumber, columnNumber }) =>
  `${functionName || "(anonymous)"} ${url.split("/").pop()}:${lineNumber + 1}:${columnNumber + 1}`;
const isOwn = ({ functionName }) => functionName.startsWith(HOOK) || functionName === DRAWING;

/**
 * Every sampled millisecond, and byte when there is a heap profile, goes to one part: a feature, the drawing, or else the
 * first function that the frame loop calls. The loop is whatever stands above a hook.
 */
export function featureCosts({ profile, heap = null, frames, top = 20 }) {
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const loop = new Set();
  const findLoop = (n) => {
    const here = n.callFrame.functionName.startsWith(HOOK);
    let above = false;
    for (const c of n.children ?? []) if (findLoop(nodes.get(c))) above = true;
    if (above && !here) loop.add(nameOf(n.callFrame));
    return here || above;
  };
  findLoop(profile.nodes[0]);
  const partOf = (frame, above) => {
    if (above && !above.inLoop) return isOwn(frame) && !above.name.startsWith(HOOK) ? { name: frame.functionName } : above;
    return isOwn(frame) ? { name: frame.functionName } : { name: nameOf(frame), inLoop: loop.has(nameOf(frame)) };
  };

  const ms = new Map();
  const bytes = new Map();
  const add = (to, name, v) => to.set(name, (to.get(name) ?? 0) + v);
  const parts = new Map();
  const mark = (n, above) => {
    const part = partOf(n.callFrame, above);
    parts.set(n.id, part.name);
    for (const c of n.children ?? []) mark(nodes.get(c), part);
  };
  mark(profile.nodes[0], { name: "", inLoop: true });
  const spent = sampleTimes(profile);
  let garbage = 0;
  for (const [i, id] of profile.samples.entries()) {
    const per = spent[i];
    const { functionName } = nodes.get(id).callFrame;
    if (functionName === "(garbage collector)") garbage += per;
    else if (!/^\((idle|program|root)\)$/.test(functionName)) add(ms, parts.get(id), per);
  }
  const walk = (n, above) => {
    const part = partOf(n.callFrame, above);
    if (n.selfSize) add(bytes, part.name, n.selfSize);
    for (const c of n.children) walk(c, part);
  };
  if (heap) walk(heap, { name: "", inLoop: true });

  const cost = (names) => {
    const sum = (from) => names.reduce((t, k) => t + (from.get(k) ?? 0), 0) / frames;
    return { msPerFrame: +sum(ms).toFixed(3), ...(heap ? { kbPerFrame: +(sum(bytes) / 1024).toFixed(2) } : {}) };
  };
  const byCost = (a, b) => b.msPerFrame - a.msPerFrame || (b.kbPerFrame ?? 0) - (a.kbPerFrame ?? 0);
  const all = [...new Set([...ms.keys(), ...bytes.keys()])];
  const hooks = all.filter((k) => k.startsWith(HOOK));
  const others = all.filter((k) => !k.startsWith(HOOK) && k !== DRAWING);
  const idOf = (hook) => hook.slice(HOOK.length).split(":")[0];
  const features = [...new Set(hooks.map(idOf))].map((feature) => {
    const own = hooks.filter((k) => idOf(k) === feature);
    const phases = own.map((k) => ({ phase: k.split(":")[1], ...cost([k]) })).sort(byCost);
    return { feature, ...cost(own), phases: phases.map((p) => `${p.phase} ${p.msPerFrame}`).join(", ") };
  });
  return {
    all: cost(all),
    inFeatures: cost(hooks),
    drawing: cost([DRAWING]),
    others: cost(others),
    garbageMsPerFrame: +(garbage / frames).toFixed(3),
    features: features.sort(byCost).slice(0, top),
    topOthers: others
      .map((fn) => ({ fn, ...cost([fn]) }))
      .sort(byCost)
      .slice(0, top),
  };
}

/**
 * Runs in the page. Counts what is drawn in each of `directions` directions, by the names above each mesh, for as long as `run`
 * takes over `frames` frames. The game may leave some of those out, so the counts are shared among the ones it drew.
 */
export async function countDraws(L, gfx, { directions, frames, run }) {
  const { renderer, scene, rig } = L;
  const draw = renderer.renderBufferDirect;
  const groups = new Map();
  const pathOf = (object) => {
    const names = [];
    for (let o = object; o && o !== scene; o = o.parent) if (o.name) names.unshift(o.name);
    return names.slice(0, 3).join("/") || `(no name) ${object.type} ${object.material?.name || object.material?.type || ""}`.trim();
  };
  let direction = 0;
  const { yaw } = rig;
  const drawn = new Array(directions).fill(0);
  const { render } = gfx;
  const count = (...a) => {
    drawn[direction]++;
    return render.apply(gfx, a);
  };
  try {
    for (; direction < directions; direction++) {
      rig.yaw = yaw + (direction * 2 * Math.PI) / directions;
      rig.snap();
      await run(3);
      gfx.render = count;
      renderer.renderBufferDirect = (camera, from, geometry, material, object, group) => {
        const before = renderer.info.render.calls;
        draw.call(renderer, camera, from, geometry, material, object, group);
        const calls = renderer.info.render.calls - before;
        if (!calls) return;
        const name = pathOf(object);
        if (!groups.has(name)) groups.set(name, { picture: new Array(directions).fill(0), shadow: new Array(directions).fill(0) });
        // three.js draws shadow maps without a scene
        groups.get(name)[from === null ? "shadow" : "picture"][direction] += calls;
      };
      await run(frames);
      renderer.renderBufferDirect = draw;
      gfx.render = render;
      if (!drawn[direction]) throw new Error("the game drew no frame to count");
    }
  } finally {
    renderer.renderBufferDirect = draw;
    gfx.render = render;
    rig.yaw = yaw;
    rig.snap();
  }
  const r = (v) => +v.toFixed(1);
  const mean = (each) => each.reduce((t, v, d) => t + v / drawn[d], 0) / directions;
  const list = [...groups].map(([group, g]) => ({
    group,
    picture: mean(g.picture),
    shadow: mean(g.shadow),
    most: r(Math.max(...drawn.map((n, d) => (g.picture[d] + g.shadow[d]) / n))),
  }));
  const sum = (k) => r(list.reduce((t, g) => t + g[k], 0));
  return {
    picture: sum("picture"),
    shadow: sum("shadow"),
    groups: list.sort((a, b) => b.picture + b.shadow - a.picture - a.shadow).map((g) => ({ ...g, picture: r(g.picture), shadow: r(g.shadow) })),
  };
}
