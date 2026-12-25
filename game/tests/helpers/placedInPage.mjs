/** Runs in the page before the game loads: notes every model the world builders put down, with where in the code it was asked for. */
export function recordPlacements({ MeshBuilder, Object3D }) {
  const shapes = new Map();
  const models = [];
  const placed = [];
  const waiting = new WeakMap();
  let order = 0;
  const built = new WeakSet();
  const addedBy = new WeakMap();
  const callers = () => {
    const [format, limit] = [Error.prepareStackTrace, Error.stackTraceLimit];
    Error.stackTraceLimit = 14;
    Error.prepareStackTrace = (_, frames) =>
      frames
        .slice(2)
        .map((f) => ({ fn: f.getFunctionName()?.split(".").pop(), file: f.getFileName()?.split("?")[0].split("/").pop() }))
        .filter(({ fn, file }) => file && !/^(three|chunk|mesh\.ts|staticGroups|village\.ts)/.test(file) && fn !== "buildWorld" && fn !== "loadWorld")
        .map(({ fn, file }) => `${file.replace(/\.ts$/, "")}.${fn ?? "?"}`);
    const names = new Error().stack;
    [Error.prepareStackTrace, Error.stackTraceLimit] = [format, limit];
    return Array.isArray(names) ? names : [];
  };
  const shapeOf = (key, corners, index, paint) => {
    let id = shapes.get(key);
    if (id === undefined) {
      id = models.length;
      shapes.set(key, id);
      models.push({
        pos: Array.from(corners),
        idx: Array.from(index ?? corners.keys().take(corners.length / 3)),
        col: Array.from(paint, (c) => Math.round(c * 255)),
      });
    }
    return id;
  };

  const add = MeshBuilder.prototype.add;
  MeshBuilder.prototype.add = function (proto, m, tint, paint, ...rest) {
    if (!waiting.has(this)) waiting.set(this, []);
    const colours = [tint, paint].map((c) => c && c.toArray().map((v) => Math.round(v * 255)));
    waiting.get(this).push({ shape: shapeOf(proto, proto.pos, proto.idx, proto.col), at: Array.from(m.elements), by: callers(), order: order++, colours });
    return add.call(this, proto, m, tint, paint, ...rest);
  };
  const geometry = MeshBuilder.prototype.geometry;
  MeshBuilder.prototype.geometry = function (...args) {
    const g = geometry.apply(this, args);
    built.add(g);
    // the village also makes builders it never draws, to keep its dice in step
    placed.push(...(waiting.get(this) ?? []));
    waiting.delete(this);
    return g;
  };
  const addChild = Object3D.prototype.add;
  Object3D.prototype.add = function (...children) {
    for (const o of children) if (o?.isObject3D) addedBy.set(o, callers());
    return addChild.apply(this, children);
  };

  const triples = (attribute, scale = [1, 1, 1]) => {
    const out = new Float32Array(attribute.count * 3);
    for (let i = 0; i < attribute.count; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = attribute.getComponent(i, k) * scale[k];
    return out;
  };
  /** The things that stand in the scene as meshes of their own, beside what the builders merged. */
  const ownMeshes = (scene) => {
    const out = [];
    const step = scene.matrixWorld.clone();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || built.has(o.geometry)) return;
      if (/^(trees-(?!hi$)|terrain|roads$|paths$|npc-|player|crash-)/.test(o.name)) return;
      if (!o.geometry.attributes.position) return;
      const by = [];
      for (let up = o; up && up !== scene; up = up.parent) by.push(up.name ? `"${up.name}"` : (addedBy.get(up)?.find((f) => !f.endsWith(".?")) ?? "?"));
      let shown = true;
      for (let up = o; up; up = up.parent) shown &&= up.visible;
      const m = [o.material].flat()[0];
      const { position, color } = o.geometry.attributes;
      const tint = m.color?.toArray() ?? [1, 1, 1];
      const paint = m.vertexColors && color ? triples(color, tint) : tint;
      const shape = shapeOf(o.geometry, triples(position), o.geometry.index?.array, paint);
      for (let i = 0; i < (o.isInstancedMesh ? o.count : 1); i++) {
        if (o.isInstancedMesh) {
          o.getMatrixAt(i, step);
          step.premultiply(o.matrixWorld);
        } else step.copy(o.matrixWorld);
        out.push({ shape, at: Array.from(step.elements), by, shown, clear: m.transparent || !m.depthWrite, map: !!m.map, own: o.id });
      }
    });
    return out;
  };
  window.placements = { placed, models, ownMeshes };
}
