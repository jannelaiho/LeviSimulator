import assert from "node:assert/strict";
import * as THREE from "three";
import { installPictureView } from "./e2e/helpers/pictureView.mjs";
import { installCameraTrace, installFixedCamera } from "./e2e/helpers/cameraTrace.mjs";
import { checkCams, checkScenes, farCamWarning, readCam, readCrop, readFilm, readPictures, savesNothing } from "./e2e/look-pictures.mjs";

const test = (name, f) => {
  f();
  console.log(`PASS ${name}`);
};

test("no --shot is one stop without a picture", () => assert.deepEqual(readPictures([["do", "a"]]), [{ do: ["a"] }]));
test("only a run with no picture, step or measurement saves nothing", () => {
  const none = { title: false, roots: false, draws: false, against: null, switch: null, perf: 0, profile: 0 };
  assert.equal(savesNothing(readPictures([]), none), true);
  assert.equal(savesNothing(readPictures([["time", "12:00"]]), none), true);
  for (const step of ["shot", "do", "print"]) assert.equal(savesNothing(readPictures([[step, "a"]]), none), false, step);
  const measures = { title: true, roots: true, draws: true, against: "http://x", switch: "a", perf: "5", profile: "5" };
  for (const [option, value] of Object.entries(measures)) assert.equal(savesNothing(readPictures([]), { ...none, [option]: value }), false, option);
});
test("the order does not matter with one --shot", () =>
  assert.deepEqual(
    readPictures([
      ["do", "a"],
      ["shot", "x"],
      ["time", "12:00"],
      ["do", "b"],
    ]),
    [{ do: ["a", "b"], time: "12:00", shot: "x" }],
  ));
test("a --print keeps its place among the --do steps, also on both sides of one --shot", () => {
  const steps = [
    ["do", "a"],
    ["print", "b"],
    ["shot", "x"],
    ["do", "c"],
    ["print", "d"],
  ];
  assert.deepEqual(readPictures(steps), [{ do: ["a", "print:b", "c", "print:d"], shot: "x" }]);
  assert.throws(
    () =>
      readPictures([
        ["shot", "x"],
        ["shot", "y"],
        ["print", "a"],
      ]),
    /--print after the last --shot/,
  );
});
test("a date holds for the pictures after it, and several stops need it from the start", () => {
  const pictures = readPictures([
    ["shot", "a"],
    ["date", "2026-04-10"],
    ["shot", "b"],
    ["shot", "c"],
  ]);
  assert.deepEqual(
    pictures.map((p) => p.date),
    [undefined, "2026-04-10", "2026-04-10"],
  );
  checkScenes(pictures, 1);
  assert.throws(() => checkScenes(pictures, 2), /--date/);
});
test("each --shot takes the steps before it, and time, weather and camera hold", () =>
  assert.deepEqual(
    readPictures([
      ["cam", "1"],
      ["time", "12:00"],
      ["do", "a"],
      ["shot", "noon"],
      ["time", "22:00"],
      ["shot", "night"],
      ["weather", "snow"],
      ["do", "b"],
      ["shot", "storm"],
    ]),
    [
      { do: ["a"], cam: "1", time: "12:00", shot: "noon" },
      { do: [], cam: "1", time: "22:00", shot: "night" },
      { do: ["b"], cam: "1", time: "22:00", weather: "snow", shot: "storm" },
    ],
  ));
test("a step after the last of several pictures is refused", () =>
  assert.throws(
    () =>
      readPictures([
        ["shot", "a"],
        ["shot", "b"],
        ["do", "c"],
      ]),
    /--do after the last --shot/,
  ));
test("two pictures with one name are refused", () =>
  assert.throws(
    () =>
      readPictures([
        ["shot", "a"],
        ["shot", "a"],
      ]),
    /two pictures/,
  ));

const plainThenStorm = [{ do: [] }, { do: [], weather: "snow" }];
test("weather that only a later picture sets is refused with several stops, where it would reach the next one", () =>
  assert.throws(() => checkScenes(plainThenStorm, 2), /--weather before the first --shot/));
test("the same pictures are fine at one stop, or when the first one sets the weather too", () => {
  checkScenes(plainThenStorm, 1);
  checkScenes([{ do: [], weather: "clear" }, plainThenStorm[1]], 2);
});

test("hidden meshes and a crop are for one picture only", () =>
  assert.deepEqual(
    readPictures([
      ["hide", "roads"],
      ["hide", "town"],
      ["crop", "0,0,10,10"],
      ["shot", "a"],
      ["shot", "b"],
      ["only", "roads"],
      ["shot", "c"],
    ]),
    [
      { do: [], hide: ["roads", "town"], crop: "0,0,10,10", shot: "a" },
      { do: [], shot: "b" },
      { do: [], only: ["roads"], shot: "c" },
    ],
  ));
test("with one --shot, meshes named on either side of it are hidden", () =>
  assert.deepEqual(
    readPictures([
      ["hide", "roads"],
      ["shot", "a"],
      ["hide", "town"],
    ]),
    [{ do: [], hide: ["roads", "town"], shot: "a" }],
  ));
test("hiding a mesh without a picture is refused", () => assert.throws(() => readPictures([["hide", "roads"]]), /--shot/));

const screen = { width: 1280, height: 720 };
test("a crop is drawn as large as fits, in the shape that was asked for", () => {
  assert.deepEqual(readCrop("100,50,320,180", screen), {
    offset: [1280, 720, 100, 50, 320, 180],
    clip: { x: 0, y: 0, width: 1280, height: 720 },
  });
  assert.deepEqual(readCrop("600,300,90,90", screen), {
    offset: [1280, 720, 565, 300, 160, 90],
    clip: { x: 280, y: 0, width: 720, height: 720 },
  });
});
test("a crop outside the picture or with a missing number is refused", () => {
  for (const bad of ["1200,0,100,100", "0,0,10", "0,0,0,10", "a,0,10,10"]) assert.throws(() => readCrop(bad, screen), /--crop is/);
});

const named = (object, name) => Object.assign(object, { name });
function world() {
  const scene = new THREE.Scene();
  const roads = named(new THREE.Group(), "roads");
  const [asphalt, manhole, unnamed] = [named(new THREE.Mesh(), "asphalt"), named(new THREE.Mesh(), "manhole"), new THREE.Mesh()];
  roads.add(asphalt, manhole, unnamed);
  const sky = named(new THREE.Mesh(), "sky");
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  scene.add(roads, sky, sun);
  const meshes = { asphalt, manhole, unnamed, sky };
  const camera = new THREE.PerspectiveCamera(60, 16 / 9);
  const drawn = [];
  class Gfx {
    render() {
      const seen = Object.keys(meshes).filter((k) => meshes[k].layers.test(camera.layers));
      drawn.push({ seen, view: camera.view?.enabled ? camera.view.width : null, shadow: sun.shadow.needsUpdate });
      sun.shadow.needsUpdate = false;
      if (this.broken) throw new Error("lost context");
    }
  }
  const head = [];
  const win = {
    __gfx: new Gfx(),
    __levi: { renderer: { domElement: { dataset: {} } } },
    document: { createElement: () => ({ remove: () => head.pop() }), head: { append: (e) => head.push(e) } },
  };
  const draw = (view) => {
    installPictureView(win, view);
    win.__gfx.render(scene, camera, true);
    return { ...drawn.at(-1), ...win.__pictureView.report() };
  };
  return { win, scene, camera, sun, meshes, head, drawn, draw };
}
test("a hidden name takes what is under it, a pattern takes several, and #n takes one mesh", () => {
  assert.deepEqual(world().draw({ hide: ["roads"] }).seen, ["sky"]);
  assert.deepEqual(world().draw({ hide: ["*hal*", "sk*"] }).seen, ["manhole", "unnamed"]);
  assert.deepEqual(world().draw({ hide: ["roads#3"] }).seen, ["asphalt", "manhole", "sky"]);
  assert.deepEqual(world().draw({ only: ["roads"], hide: ["manhole"] }).seen, ["asphalt", "unnamed"]);
  assert.deepEqual(world().draw({ only: ["roads#1", "sky"] }).seen, ["asphalt", "sky"]);
});
test("a name that is not there is reported with the names that are", () => {
  const { missing, names } = world().draw({ hide: ["raods", "roads#4", "sky"] });
  assert.deepEqual(missing, ["raods", "roads#4"]);
  assert.deepEqual(names, ["asphalt", "manhole", "roads", "sky"]);
});
test("everything is back after the draw, also after one that failed, and the next picture draws its shadows again", () => {
  const w = world();
  w.win.__gfx.broken = true;
  assert.throws(() => w.draw({ hide: ["roads"], offset: [1280, 720, 100, 50, 320, 180], bare: true }), /lost context/);
  assert.deepEqual([w.drawn[0].view, w.drawn[0].shadow, w.head.length], [320, true, 1]);
  assert.ok(Object.values(w.meshes).every((m) => m.layers.mask === 1));
  assert.ok(!w.camera.view.enabled);
  w.win.__gfx.broken = false;
  w.win.__pictureView.remove();
  w.sun.shadow.needsUpdate = false;
  assert.deepEqual([w.draw({}).seen.length, w.drawn[1].shadow], [4, true]);
  w.win.__pictureView.remove();
  w.win.__gfx.render();
  assert.deepEqual([w.drawn[2].seen.length, w.drawn[2].view, w.head.length, "__pictureView" in w.win], [4, null, 0, false]);
});
test("a bare picture has only the game's canvas until it is taken, and others keep the HUD", () => {
  const w = world();
  w.draw({ hide: ["roads"] });
  assert.equal(w.head.length, 0);
  w.win.__pictureView.remove();
  const canvas = w.win.__levi.renderer.domElement;
  w.draw({ bare: true });
  assert.deepEqual([w.head.length, "lookBare" in canvas.dataset], [1, true]);
  w.win.__pictureView.remove();
  assert.deepEqual([w.head.length, "lookBare" in canvas.dataset], [0, false]);
});

test("a film belongs to one picture, and needs its frames and may name its pictures", () => {
  const steps = [
    ["film", "15"],
    ["shot", "ride"],
    ["shot", "after"],
  ];
  assert.deepEqual(readPictures(steps), [
    { do: [], film: "15", shot: "ride" },
    { do: [], shot: "after" },
  ]);
  assert.throws(() => readPictures([["film", "15"]]), /--shot/);
  const numbered = [
    ["film", "15"],
    ["shot", "ride-2"],
  ];
  assert.throws(() => readPictures(numbered), /cannot be called ride-2/);
  assert.deepEqual(
    [readFilm("15"), readFilm("30x20")],
    [
      { every: 15, pictures: 12 },
      { every: 30, pictures: 20 },
    ],
  );
  for (const bad of ["1", "0", "15x0", "x20", "1.5", ""]) assert.throws(() => readFilm(bad), /--film is/);
});

test("a fixed camera goes with a film or with --freeze, never with both or neither", () => {
  const cam = [1, 2, 3, 4, 5, 6];
  const film = { do: [], cam, film: { every: 15, pictures: 12 }, shot: "scene" };
  const still = { do: [], cam, shot: "after" };
  const here = [{ where: "square" }];
  checkCams([film], here, false);
  checkCams([still], here, true);
  checkCams([{ do: [], film: film.film, shot: "ride" }], [{ where: "square", cam }], false);
  assert.throws(() => checkCams([film, still], here, false), /need --freeze or --film.*picture after/);
  assert.throws(() => checkCams([{ do: [], shot: "near" }], [{ where: "square", cam }], false), /need --freeze or --film/);
  assert.throws(() => checkCams([film], here, true), /leave out --freeze/);
});

test("--cam off ends a held camera, so a still can follow a film with a fixed one", () => {
  const pictures = readPictures([
    ["cam", "1,2,3,4,5,6"],
    ["film", "15"],
    ["shot", "scene"],
    ["cam", "off"],
    ["shot", "after"],
    ["shot", "later"],
  ]);
  assert.deepEqual(pictures, [
    { do: [], cam: "1,2,3,4,5,6", film: "15", shot: "scene" },
    { do: [], shot: "after" },
    { do: [], shot: "later" },
  ]);
  checkCams(pictures, [{ where: "square" }], false);
  assert.deepEqual(
    readPictures([
      ["cam", "1,2,3,4,5,6"],
      ["cam", "off"],
      ["shot", "one"],
    ]),
    [{ do: [], shot: "one" }],
  );
  assert.throws(
    () =>
      readPictures([
        ["shot", "a"],
        ["shot", "b"],
        ["cam", "off"],
      ]),
    /--cam after the last --shot/,
  );
  const trailing = [
    ["cam", "1,2,3,4,5,6"],
    ["shot", "a"],
    ["cam", "off"],
  ];
  assert.throws(() => readPictures(trailing), /--cam off after the only --shot/);
  assert.throws(() => readPictures([...trailing, ["do", "x"]]), /--cam off after the only --shot/);
  const late = [
    ["cam", "1,2,3,4,5,6"],
    ["shot", "a"],
    ["do", "x"],
  ];
  assert.deepEqual(readPictures(late), [{ do: ["x"], cam: "1,2,3,4,5,6", shot: "a" }]);
  const moved = [...trailing, ["cam", "6,5,4,3,2,1"]];
  assert.deepEqual(readPictures(moved), [{ do: [], cam: "6,5,4,3,2,1", shot: "a" }]);
  const after = [
    ["shot", "a"],
    ["cam", "1,2,3,4,5,6"],
  ];
  assert.deepEqual(readPictures(after), [{ do: [], shot: "a", cam: "1,2,3,4,5,6" }]);
});

test("a fixed camera is put back after every move of the game's own, until it is removed", () => {
  const camera = new THREE.PerspectiveCamera();
  const away = () => {
    camera.position.set(50, 50, 50);
    camera.lookAt(0, 0, 0);
  };
  const rig = {
    moved: 0,
    update(dt) {
      this.moved += dt;
      away();
    },
  };
  const drawn = [];
  const culled = [];
  const gfx = { render: (scene, cam, outdoors) => drawn.push([scene, cam.position.toArray(), outdoors]) };
  const world = { update: (dt, cam) => culled.push(["update", dt, cam.position.x]), cullTerrain: (cam) => culled.push(["terrain", cam.position.x]) };
  const { update } = rig;
  const { render } = gfx;
  const cull = { restoreCull: () => culled.push(["restore"]), distanceCull: (scene, cam) => culled.push(["distance", scene, cam.position.x]) };
  const win = { __levi: { rig, camera, world }, __gfx: gfx, __cull: cull };
  installFixedCamera(win, [10, 5, 0, 0, 5, 0]);

  rig.update(2);
  const ahead = camera.getWorldDirection(new THREE.Vector3());
  assert.deepEqual([rig.moved, camera.position.toArray(), Math.round(ahead.x)], [2, [10, 5, 0], -1]);
  gfx.render("village", camera, true);
  assert.deepEqual([drawn, culled], [[["village", [10, 5, 0], true]], []]);

  away();
  gfx.render("village", camera, true);
  assert.deepEqual(drawn[1], ["village", [10, 5, 0], true]);
  assert.deepEqual(culled, [["restore"], ["update", 0, 10], ["terrain", 10], ["distance", "village", 10]]);
  away();
  gfx.render("room", camera, false);
  assert.deepEqual([drawn[2], culled.length], [["room", [10, 5, 0], false], 4]);

  win.__fixedCamera.remove();
  rig.update(1);
  assert.deepEqual([rig.update === update, gfx.render === render, "__fixedCamera" in win, camera.position.toArray()], [true, true, false, [50, 50, 50]]);
});

/** A camera that rides 0.1 m a frame; `act(frame)` may move it further, and `draws(frame)` says which frames the game draws. */
function ride({ act = () => {}, draws = () => true } = {}) {
  const camera = new THREE.PerspectiveCamera();
  let frame = 0;
  const win = { __levi: { camera }, __e2eDraw: 0 };
  win.__seed = {
    async run(frames) {
      for (let i = 0; i < frames; i++) {
        frame++;
        camera.position.set(frame * 0.1, 0, 0);
        camera.quaternion.identity();
        act(frame, camera);
        if (win.__e2eDraw && draws(frame)) win.__e2eDraw--;
      }
    },
  };
  installCameraTrace(win);
  return { win, film: win.__cameraTrace };
}
{
  const jump = (frame, camera) => {
    if (frame === 7) camera.position.y = 9;
    if (frame === 12) camera.rotation.y = Math.PI / 2;
  };
  const { win, film } = ride({ act: jump });
  await film.run(9);
  assert.equal(await film.draw(), 10);
  await film.run(9);
  const { step, turn } = film.stop();
  assert.ok(Math.abs(step.m - 9) < 0.01 && step.frame === 7);
  assert.ok(Math.abs(turn.deg - 90) < 0.01 && turn.frame === 12);
  assert.equal("__cameraTrace" in win, false);
  console.log("PASS a jump of the camera that lasts one frame shows, though no picture was taken of it");
}
{
  const { film } = ride({ draws: (frame) => frame % 2 === 0 });
  assert.equal(await film.draw(), 2);
  await film.run(1);
  assert.equal(await film.draw(), 4);
  await assert.rejects(ride({ draws: () => false }).film.draw(), /no frame was drawn/);
  console.log("PASS a film goes on to the next frame where the game leaves one out, as with a menu open");
}
test("a --cam more than 60 m from the player is warned about, outdoors only", () => {
  const player = { x: 10, z: 20, indoors: false };
  const at = (x, z) => [x, 100, z, x + 1, 0, z + 2];
  assert.equal(farCamWarning("a", null, player), null);
  assert.equal(farCamWarning("a", at(70, 20), player), null);
  assert.equal(farCamWarning("a", at(200, 20), { ...player, indoors: true }), null);
  assert.match(farCamWarning("roof", at(10, 100), player), /^look: picture roof: the camera is 80 m from the player.*--at 10,100 .*x:10,z:100/);
  assert.equal(farCamWarning("roof", at(10, 100), { x: 10, z: 100, indoors: false }), null);
});
test("a camera is six numbers, with commas after --cam and slashes in a stop", () => {
  assert.deepEqual(readCam("1,2.5,-3,4,5,6", ","), [1, 2.5, -3, 4, 5, 6]);
  assert.deepEqual(readCam("1/2.5/-3/4/5/6", "/"), [1, 2.5, -3, 4, 5, 6]);
  for (const bad of ["1,2,3,4,5", "1,2,3,4,5,6,7", "1,2,3,4,5,x", "1,2,,4,5,6"]) assert.throws(() => readCam(bad, ","), /^Error: --cam is x,y,z,/);
  for (const bad of [undefined, "", "1", "1/2/3/4/5/"]) assert.throws(() => readCam(bad, "/"), /@cam= is x\/y\/z\//);
});
