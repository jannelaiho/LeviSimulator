/** Runs in the page before the game: draws only the frames asked for with window.__e2eDraw, and those a phone photo is read from. */
export function holdDraws() {
  let gfx;
  // a buffer that is sent in parts keeps only the part of its last frame: the frames not drawn were never sent
  const sendWhole = (scene) =>
    scene.traverse((o) => {
      for (const a of [o.instanceMatrix, o.instanceColor, ...Object.values(o.geometry?.attributes ?? {})]) {
        const buffer = a?.data ?? a;
        if (!buffer?.updateRanges?.length) continue;
        buffer.clearUpdateRanges();
        buffer.needsUpdate = true;
      }
    });
  const photoDue = () => {
    const phone = window.__levi?.phone;
    // builds before the camera got a file of its own, as in run-e2e.sh --versions, keep both on the phone
    const camera = phone?.camera ?? phone;
    return !!camera && (camera.wantShot || typeof camera.sceneCap === "string");
  };
  window.__e2eDraw = 0;
  let drawn = null;
  Object.defineProperty(window, "__gfx", {
    configurable: true,
    get: () => gfx,
    set(v) {
      gfx = v;
      // no shader warm-up either: it compiles every material in the background for frames that are never drawn
      if (v.renderer) v.renderer.compileAsync = undefined;
      const render = v.render.bind(v);
      v.render = (scene, camera, outdoor) => {
        if (window.__e2eDraw > 0 || photoDue()) {
          if (window.__e2eDraw > 0) window.__e2eDraw--;
          // where every frame is drawn, as in a measurement, only the first one has parts missing
          if (Number.isFinite(window.__e2eDraw) || drawn !== scene) sendWhole(scene);
          drawn = scene;
          return render(scene, camera, outdoor);
        }
        drawn = null;
        // what three.js's render() would have updated, for the code that reads world matrices (bubbles, labels)
        if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
        if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      };
    },
  });
}
