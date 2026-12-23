import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { Vehicles, makeVehicleModel, vehicleLighting, VMAT, VMAT_ROWS, shareDepth, THREE } = await bundleWorld(`
export { Vehicles } from "./src/npc/vehicles.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { vehicleLighting, VMAT, VMAT_ROWS } from "./src/drive/vehicleLook.ts";
export { shareDepth } from "./src/render/instancedDepth.ts";
export * as THREE from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const scene = new THREE.Group();
  const world = { features: { roads: [], lifts: [], pistes: [], venues: [], buildings: [] }, heightAt: () => 0, isOnRoad: () => true };
  scene.add(new Vehicles(world, 1).group);
  for (const kind of ["car", "taxi", "van", "police", "snowmobile", "pickup", "snowcat"]) scene.add(makeVehicleModel(kind, "#a83020").root);
  const kinds = new Map();
  scene.traverse((o) => {
    if (o.isMesh) for (const m of [o.material].flat()) kinds.set(m, (kinds.get(m) ?? new Set()).add(!!o.isInstancedMesh));
  });
  ok([...kinds.values()].some((k) => k.has(true)) && [...kinds.values()].some((k) => k.has(false)), "traffic is instanced and the player's vehicles are not");
  const both = [...kinds].filter(([, k]) => k.size > 1).map(([m]) => m.type);
  ok(both.length === 0, `no material is drawn both ways, or three.js looks its shader up again at every switch (${both.join(", ") || "none"})`);

  for (const dark of [0, 1]) {
    vehicleLighting(dark);
    const alike = ["shiny", "glass"].every(
      (k) => VMAT[k].reflectivity === VMAT_ROWS[k].reflectivity && VMAT[k].envMap && VMAT[k].envMap === VMAT_ROWS[k].envMap,
    );
    ok(alike, `windows and chrome of traffic shine like those of a parked car ${dark ? "at night" : "by day"}`);
  }
}

{
  const geo = new THREE.BoxGeometry();
  const mat = new THREE.MeshLambertMaterial();
  const plain = new THREE.InstancedMesh(geo, mat, 1);
  const coloured = new THREE.InstancedMesh(geo, mat, 1);
  coloured.setColorAt(0, new THREE.Color("red"));
  const own = new THREE.InstancedMesh(geo, mat, 1);
  const bones = (own.customDepthMaterial = new THREE.MeshDepthMaterial());
  const single = new THREE.Mesh(geo, mat);
  for (const m of [plain, coloured, own, single]) shareDepth(m);
  ok(single.customDepthMaterial === undefined, "a single mesh keeps three's own shadow material");
  ok(
    plain.customDepthMaterial && coloured.customDepthMaterial && plain.customDepthMaterial !== coloured.customDepthMaterial,
    "instanced ones get another, one with colours a third",
  );
  ok(own.customDepthMaterial === bones, "a mesh with its own shadow material keeps it");
  plain.setColorAt(0, new THREE.Color("blue"));
  shareDepth(plain);
  ok(plain.customDepthMaterial === coloured.customDepthMaterial, "a mesh coloured later changes over");
}

if (bad) process.exit(1);
