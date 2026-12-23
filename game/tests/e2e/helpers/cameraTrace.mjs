// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/** Runs seeded frames one by one and keeps the largest move and turn of the game's camera in a single one. */
export function installCameraTrace(win) {
  const { camera, rig } = win.__levi;
  const followed = rig.autoFollow;
  const at = camera.position.clone();
  const facing = camera.quaternion.clone();
  const step = { m: 0, frame: 0 };
  const turn = { deg: 0, frame: 0 };
  let frame = 0;
  rig.autoFollow = true;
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
      rig.autoFollow = followed;
      delete win.__cameraTrace;
      return { step, turn };
    },
  };
}
