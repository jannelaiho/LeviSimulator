/** The game's tree types, in its order. */
export const TREE_KINDS = ["spruce", "snow", "pine", "birch"];
export const TREE_DIST = 4;

/** `--tree kind[@dist=m]`, near the place of `near`, the stop before it. */
export function readTree(text, near) {
  const [kind, extra = ""] = text.split("@");
  const [, dist = TREE_DIST] = /^(?:dist=([\d.]+))?$/.exec(extra) ?? [null, Number.NaN];
  if (!TREE_KINDS.includes(kind) || !(Number(dist) >= 1 && Number(dist) <= 60))
    throw new Error(`--tree is ${TREE_KINDS.join("|")}[@dist=metres], 1 to 60 metres, not "${text}"`);
  if (["yaw", "dist", "pitch", "front", "cam"].some((k) => k in near))
    throw new Error("--tree takes the place of the --at before it: leave out that one's camera");
  return { label: `${kind}_${near.label}`, where: near.where, venue: false, tree: { kind, dist: Number(dist) } };
}

// The two below run in the page. Playwright sends them as source, so they may use nothing from this module's scope.

/**
 * The tree of a type nearest to x, z that stands by itself, with a spot for a camera `dist` metres from its stem and one for
 * the player behind that, both free and with nothing in between. Null when there is none within `reach` metres.
 */
export function findLoneTree(L, { type, x, z, dist, reach = 800 }) {
  const ALONE = 5;
  const CLEAR = 2.5;
  const BEHIND = 2.5;
  const LEAST_HEIGHT = 3.5;
  const EYE = 1.6;
  const trees = [];
  let typed = false;
  L.scene.traverse((o) => {
    if (o.name !== "trees-hi") return;
    typed ||= o.userData.type !== undefined;
    const a = o.instanceMatrix.array;
    for (let i = 0; i < o.instanceMatrix.count * 16; i += 16) {
      const far = Math.hypot(a[i + 12] - x, a[i + 14] - z);
      if (far < reach + dist + 10) trees.push({ type: o.userData.type, x: a[i + 12], z: a[i + 14], height: Math.hypot(a[i + 4], a[i + 5], a[i + 6]), far });
    }
  });
  if (trees.length && !typed) throw new Error("--tree needs a build from 23 December 2026 or later: older ones do not say which tree is which");

  const probe = L.camera.position.clone();
  const free = (px, pz) => !L.world.collide(probe.set(px, L.world.heightAt(px, pz), pz), 0.5);
  const offLine = (o, t, dx, dz, length) => {
    const along = Math.max(0, Math.min(length, (o.x - t.x) * dx + (o.z - t.z) * dz));
    return Math.hypot(o.x - t.x - dx * along, o.z - t.z - dz * along);
  };
  const viewOf = (t) => {
    const length = dist + BEHIND;
    const near = trees.filter((o) => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < length + CLEAR);
    if (near.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < ALONE)) return null;
    const ground = L.world.heightAt(t.x, t.z);
    for (let k = 0; k < 16; k++) {
      const dx = Math.sin((k * Math.PI) / 8);
      const dz = Math.cos((k * Math.PI) / 8);
      const eyeY = L.world.heightAt(t.x + dx * dist, t.z + dz * dist) + EYE;
      if (Math.abs(eyeY - EYE - ground) > 0.5 + dist * 0.35) continue;
      if (near.some((o) => offLine(o, t, dx, dz, length) < CLEAR)) continue;
      let open = true;
      for (let d = Math.min(2, dist); open && d < length + 0.5; d += 0.5) {
        const at = Math.min(d, length);
        const [px, pz] = [t.x + dx * at, t.z + dz * at];
        const hill = at < dist && L.world.heightAt(px, pz) > eyeY - 0.5;
        open = !hill && free(px, pz);
      }
      if (!open) continue;
      return {
        tree: { x: t.x, z: t.z, height: t.height },
        player: { x: t.x + dx * length, z: t.z + dz * length, yaw: Math.atan2(dx, dz) },
        eye: [t.x + dx * dist, eyeY, t.z + dz * dist],
        look: [t.x, ground + Math.min(t.height / 2, EYE + dist * 0.3), t.z],
      };
    }
    return null;
  };
  const wanted = trees.filter((t) => t.type === type && t.far < reach && t.height >= LEAST_HEIGHT).sort((a, b) => a.far - b.far);
  for (const t of wanted) {
    const view = viewOf(t);
    if (view) return view;
  }
  return null;
}

/** Holds the game's camera at a point, in every frame it draws, until it is called with null. */
export function holdCamera(L, view) {
  const { rig, camera } = L;
  delete rig.update;
  if (!view) return;
  const update = rig.update;
  rig.update = (...args) => {
    update.apply(rig, args);
    camera.position.set(...view.eye);
    camera.lookAt(...view.look);
  };
}
