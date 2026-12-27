// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/** Runs seeded frames one by one and keeps the largest move and turn of the game's camera in a single one. */
export function installCameraTrace(win) {
  const { camera } = win.__levi;
  const at = camera.position.clone();
  const facing = camera.quaternion.clone();
  const step = { m: 0, frame: 0 };
  const turn = { deg: 0, frame: 0 };
  let frame = 0;
  win.__cameraTrace = {
    async run(frames) {
      for (let i = 0; i < frames; i++) {
        await win.__seed.run(1);
        frame++;
        const m = camera.position.distanceTo(at);
        const deg = (camera.quaternion.angleTo(facing) * 180) / Math.PI;
        if (m > step.m) Object.assign(step, { m, frame });
        if (deg > turn.deg) Object.assign(turn, { deg, frame });
        at.copy(camera.position);
        facing.copy(camera.quaternion);
      }
    },
    /** Goes on to a frame that is drawn: with a menu open the game leaves out every other one. */
    async draw() {
      if ("__e2eDraw" in win) win.__e2eDraw = 1;
      await this.run(1);
      if (win.__e2eDraw) await this.run(1);
      if (win.__e2eDraw) throw new Error("--film: no frame was drawn");
      return frame;
    },
    frame: () => frame,
    stop() {
      delete win.__cameraTrace;
      return { step, turn };
    },
  };
}

// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/** Holds the game's own camera at one place, from the next frame on, until `__fixedCamera.remove()`. */
export function installFixedCamera(win, [x, y, z, lookX, lookY, lookZ]) {
  const { rig, camera, world } = win.__levi;
  const gfx = win.__gfx;
  const update = rig.update;
  const render = gfx.render;
  const hold = () => {
    camera.position.set(x, y, z);
    camera.lookAt(lookX, lookY, lookZ);
    camera.updateMatrixWorld();
  };
  const moved = () => camera.position.x !== x || camera.position.y !== y || camera.position.z !== z;
  // villagers move their legs only where the game's own camera sees them, so that camera is the one that films
  rig.update = (...args) => {
    update.apply(rig, args);
    hold();
  };
  // a vehicle's camera and a room's are placed elsewhere in the frame, the room's after everything else
  gfx.render = (scene, drawn, outdoors, ...rest) => {
    if (drawn === camera && moved()) {
      hold();
      if (outdoors) {
        // restoring also takes away the far trees that world.update shows, so it goes first
        win.__cull?.restoreCull();
        world.update(0, camera);
        world.cullTerrain(camera);
        win.__cull?.distanceCull(scene, camera);
      }
    }
    return render.call(gfx, scene, drawn, outdoors, ...rest);
  };
  win.__fixedCamera = {
    remove() {
      rig.update = update;
      gfx.render = render;
      delete win.__fixedCamera;
    },
  };
}
