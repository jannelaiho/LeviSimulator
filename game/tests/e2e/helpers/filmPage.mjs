// Runs in the page of the game. Playwright sends it as source, so it may use nothing from this module's scope.
export function installFilm(win, cell) {
  const FOV = 20;
  const LABEL = 20;
  const LOOK_AT = 0.98;
  const CHEST = 1;
  const ANKLE = 0.15;
  const NEAR_M = 45;
  const STRIDE_FRAMES = 20;
  const STRIDE_M = 0.2;
  const L = win.__levi;
  const { rig, camera } = L;
  const update = rig.update.bind(rig);
  const wide = camera.fov;
  const probe = camera.position.clone();
  let person = null;
  let view = null;
  let sheet = null;
  let paper = null;
  let pictures = 0;
  let last = null;
  const speeds = [];

  const me = { at: () => L.avatar.root.position };
  const groundAt = (x, z) => L.world.heightAt(x, z) + (L.world.snowBankAt?.(x, z) ?? 0);
  const eyeOf = (at, { yaw, angle, dist, up }, out) => {
    const x = at.x + Math.sin(yaw + angle) * dist;
    const z = at.z + Math.cos(yaw + angle) * dist;
    return out.set(x, Math.max(at.y + up, groundAt(x, z) + 0.4), z);
  };
  const aim = () => {
    const at = person.at();
    eyeOf(at, view, camera.position);
    camera.lookAt(at.x, at.y + LOOK_AT, at.z);
    camera.fov = FOV;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  // villagers move their legs only where the game's own camera sees them, so that camera is the one that films
  rig.update = (...args) => {
    update(...args);
    if (person) aim();
  };

  const trees = [];
  const treesNear = (at) => {
    trees.length = 0;
    L.scene.traverse((o) => {
      if (o.name !== "trees-hi") return;
      const a = o.instanceMatrix.array;
      for (let i = 0; i < o.instanceMatrix.count * 16; i += 16)
        if (Math.hypot(a[i + 12] - at.x, a[i + 14] - at.z) < 2 * NEAR_M) trees.push({ x: a[i + 12], z: a[i + 14] });
    });
  };
  const hidden = (at, seen, self) => {
    const others = L.npcs.pedestrians.peds.filter((q) => q.active && q !== self);
    const eye = eyeOf(at, seen, camera.position.clone());
    const top = at.y + LOOK_AT;
    for (let d = 1; d <= seen.dist; d += 0.5) {
      const k = d / seen.dist;
      probe.set(at.x + (eye.x - at.x) * k, top + (eye.y - top) * k, at.z + (eye.z - at.z) * k);
      if (groundAt(probe.x, probe.z) > at.y + ANKLE + (eye.y - at.y - ANKLE) * k) return "the ground";
      if (trees.some((t) => Math.hypot(t.x - probe.x, t.z - probe.z) < 1.6)) return "a tree";
      if (others.some((q) => Math.hypot(q.x - probe.x, q.z - probe.z) < 0.6 && Math.abs(q.y + CHEST - probe.y) < CHEST)) return "a villager";
      if (L.world.collide(probe.clone(), 0.2, probe.y - CHEST)) return "something solid";
    }
    return null;
  };

  const walking = async () => {
    const { peds } = L.npcs.pedestrians;
    const p = L.state.player;
    const near = peds.filter((q) => q.active && Math.hypot(q.x - p.x, q.z - p.z) < NEAR_M).map((ped) => ({ ped, x: ped.x, z: ped.z }));
    await win.__seed.run(STRIDE_FRAMES);
    return near
      .map(({ ped, x, z }) => ({ ped, dx: ped.x - x, dz: ped.z - z, far: Math.hypot(ped.x - p.x, ped.z - p.z) }))
      .filter((q) => q.ped.active && Math.hypot(q.dx, q.dz) > STRIDE_M)
      .sort((a, b) => a.far - b.far);
  };

  win.__film = {
    async go({ x, z, yaw }) {
      L.commands.push({ type: "teleport", x, z, yaw });
      rig.yaw = yaw;
      rig.autoFollow = false;
      await win.__seed.run(30);
      rig.snap();
    },
    /** Chooses whom to film; the answer is what hides them, if anything does. */
    async pick({ who, angle, dist, up, clear, from, every, frames }) {
      treesNear(L.state.player);
      if (who === "me") {
        view = { yaw: L.state.player.yaw, angle, dist, up };
        const thing = clear && hidden(me.at(), view);
        if (thing) return `${thing} hides the player`;
        person = me;
      } else {
        const people = await walking();
        const strides = (from + every * (frames - 1)) / STRIDE_FRAMES;
        const found = people.find(({ ped, dx, dz }) => {
          view = { yaw: Math.atan2(-dx, -dz), angle, dist, up };
          const later = (k) => {
            const x = ped.x + dx * strides * k;
            const z = ped.z + dz * strides * k;
            return { x, y: L.world.heightAt(x, z), z };
          };
          return !clear || [0, 0.5, 1].every((k) => !hidden(later(k), view, ped));
        });
        if (!found) return `none of the ${people.length} villagers walking within ${NEAR_M} m is in the clear`;
        person = { at: () => found.ped };
      }
      last = null;
      pictures = 0;
      speeds.length = 0;
      sheet = document.createElement("canvas");
      sheet.width = cell.width * frames;
      sheet.height = cell.height + LABEL;
      paper = sheet.getContext("2d");
      paper.fillStyle = "#111";
      paper.fillRect(0, 0, sheet.width, sheet.height);
      paper.font = "13px sans-serif";
      paper.fillStyle = "#fff";
      return null;
    },
    draw(seconds) {
      aim();
      const at = person.at();
      const speed = last ? Math.hypot(at.x - last.x, at.z - last.z) / (seconds - last.seconds) : null;
      last = { x: at.x, z: at.z, seconds };
      L.world.update(0, camera);
      L.world.cullTerrain(camera);
      win.__e2eDraw = (win.__e2eDraw ?? 0) + 1;
      win.__cull?.capFog(L.scene);
      win.__cull?.distanceCull(L.scene, camera);
      win.__gfx.render(L.scene, camera, true);
      win.__cull?.restoreCull();
      const from = L.renderer.domElement;
      const left = pictures++ * cell.width;
      paper.drawImage(from, left, LABEL, cell.width - 2, cell.height);
      paper.fillText(`${seconds.toFixed(2)} s${speed === null ? "" : `  ${speed.toFixed(1)} m/s`}`, left + 4, 14);
      if (speed !== null) speeds.push(+speed.toFixed(2));
    },
    strip: () => ({ speeds: [...speeds], jpg: sheet.toDataURL("image/jpeg", 0.9) }),
    stop() {
      person = null;
      camera.fov = wide;
      camera.updateProjectionMatrix();
    },
  };
}
