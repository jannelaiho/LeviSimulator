import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/render/opaqueSort.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { installOpaqueSort } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let sorter;
const renderer = {
  properties: { get: (m) => (m.props ??= {}) },
  setOpaqueSort: (fn) => (sorter = fn),
};
installOpaqueSort(renderer);

let nextId = 1;
const material = (program) => {
  const m = { id: nextId++, version: 0 };
  if (program !== undefined) m.props = { currentProgram: { id: program } };
  return m;
};
const item = (m, z, groupOrder = 0, renderOrder = 0) => ({ id: nextId++, groupOrder, renderOrder, material: m, materialVariant: 0, z });

let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
};

const a1 = material(7);
const b = material(3);
const a2 = material(7);
const sorted = [item(a1, 1), item(b, 2), item(a2, 3), item(a1, 4)].sort(sorter);
check("draws of one program are adjacent", sorted.map((i) => i.material.id).join() === [b.id, a1.id, a1.id, a2.id].join());
check(
  "same material keeps front to back order",
  sorted
    .filter((i) => i.material === a1)
    .map((i) => i.z)
    .join() === "1,4",
);

const late = item(material(1), 0, 0, 5);
const early = item(material(9), 0, 0, 1);
check("render order wins over program", [late, early].sort(sorter)[0] === early);
check("group order wins over render order", [item(material(1), 0, 1, 0), item(material(1), 0, 0, 9)].sort(sorter)[0].groupOrder === 0);

const solid = item(Object.assign(material(9), { depthWrite: true }), 0, 0, 901);
const painted = item(Object.assign(material(1), { depthWrite: false }), 0, 0, 1);
check("what leaves no depth comes after the ground that would cover it", [painted, solid].sort(sorter)[0] === solid);

const fresh = item(material(undefined), 0);
const known = item(material(2), 0);
check("a material with no program yet sorts first and does not throw", [known, fresh].sort(sorter)[0] === fresh);

const moved = material(5);
const other = material(6);
const order = () => [item(other, 0), item(moved, 0)].sort(sorter)[0].material;
const before = order();
moved.props.currentProgram = { id: 99 };
check("a program change is seen without a material version change", before === moved && order() === other);

process.exit(failed ? 1 : 0);
