/**
 * (vehicles/props) Small hand-held / dropped props drawn by src/player/carry.ts: drinks (beer tuoppi with a handle,
 * lonkero highball with ice, glögi mug, paper coffee cup with lid, water bottle) and skis / snowboard with bindings
 * and poles. Procedural, brand-free; geometries and materials are cached and shared (never dispose them).
 */
import * as THREE from "three";

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.Material>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) geoCache.set(key, (g = make()));
  return g;
}
function lam(color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}): THREE.Material {
  const key = String(color) + JSON.stringify(extra);
  let m = matCache.get(key);
  if (!m) matCache.set(key, (m = new THREE.MeshLambertMaterial({ color, ...extra })));
  return m;
}
const glassMat = () => {
  let m = matCache.get("glass");
  if (!m)
    matCache.set(
      "glass",
      (m = new THREE.MeshPhongMaterial({
        color: 0xdff2fa,
        specular: 0xffffff,
        shininess: 120,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      })),
    );
  return m;
};
const lathe = (pts: [number, number][], seg = 14) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  );

const DRINK_COL: Record<string, string> = { beer: "#d9961a", lonkero: "#efe3a0", glogi: "#6a0e1c", coffee: "#3b2416", water: "#cfe8ff" };
// (venues) the per-establishment drinks (src/sim/items.ts)
Object.assign(DRINK_COL, {
  ipa: "#e0a030",
  stout: "#1e120a",
  gt: "#e8f0e0",
  revontuli: "#3ae0a0",
  vodkapatteri: "#3a8ae8",
  wine: "#5a0a18",
  avec: "#3b2416",
  kaakao: "#6a3a1e",
  patteri: "#2f7ae0",
  cider: "#e8c860",
  teraglogi: "#6a0e1c",
  minttu: "#5a3018",
  whitewine: "#f0e6a8",
});
const MUG_ITEMS = new Set(["glogi", "teraglogi", "kaakao", "avec", "minttu"]); // (venues)
const HIGH_ITEMS = new Set(["lonkero", "gt", "revontuli", "vodkapatteri", "wine", "whitewine", "patteri", "vissy"]); // (venues)

/** A drink as dropped on the ground / flying out of a hand; `sips/total` = how full. Origin at the base. */
export function drinkModel(item: string, sips: number, total: number): THREE.Group {
  const grp = new THREE.Group();
  const f = total > 0 ? Math.max(0, Math.min(1, sips / total)) : 0;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, x = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, 0);
    grp.add(mesh);
    return mesh;
  };
  if (item === "coffee") {
    // paper cup with sleeve and a sip lid
    add(
      geo("cupPaper", () =>
        lathe([
          [0, 0],
          [0.03, 0],
          [0.031, 0.004],
          [0.043, 0.12],
          [0.045, 0.122],
          [0, 0.122],
        ]),
      ),
      lam("#f2efe6"),
    );
    add(
      geo("cupSleeve", () => new THREE.CylinderGeometry(0.0425, 0.036, 0.05, 14, 1, true)),
      lam("#9a6a3c"),
      0.055,
    );
    add(
      geo("cupLid", () =>
        lathe([
          [0, 0.012],
          [0.03, 0.012],
          [0.034, 0.006],
          [0.047, 0.004],
          [0.047, 0],
          [0, 0],
        ]),
      ),
      lam("#ffffff"),
      0.12,
    );
  } else if (item === "water") {
    // plastic bottle with a blue cap
    add(
      geo("bottle", () =>
        lathe([
          [0, 0],
          [0.03, 0],
          [0.032, 0.01],
          [0.032, 0.12],
          [0.026, 0.15],
          [0.012, 0.17],
          [0.012, 0.18],
          [0, 0.18],
        ]),
      ),
      glassMat(),
    );
    if (f > 0)
      add(
        geo("bottleLiq" + Math.round(f * 8), () => new THREE.CylinderGeometry(0.03, 0.03, 0.12 * f, 12).translate(0, 0.06 * f, 0)),
        lam("#bfe0ff", { transparent: true, opacity: 0.55 }),
        0.004,
      );
    add(
      geo("bottleCap", () => new THREE.CylinderGeometry(0.0135, 0.0135, 0.02, 10)),
      lam("#1f6fd1"),
      0.188,
    );
    add(
      geo("bottleLabel", () => new THREE.CylinderGeometry(0.0325, 0.0325, 0.045, 14, 1, true)),
      lam("#e8f2fa"),
      0.075,
    );
  } else {
    // glass: beer tuoppi (mug with handle), glögi (small mug), lonkero (tall highball)
    const kind = MUG_ITEMS.has(item) ? "mug" : HIGH_ITEMS.has(item) ? "high" : "tuoppi"; // (venues) was glogi / lonkero only
    const prof: [number, number][] =
      kind === "tuoppi"
        ? [
            [0, 0.012],
            [0.04, 0.012],
            [0.042, 0],
            [0.046, 0],
            [0.046, 0.15],
            [0.043, 0.15],
            [0.04, 0.016],
          ]
        : kind === "mug"
          ? [
              [0, 0.01],
              [0.032, 0.01],
              [0.034, 0],
              [0.037, 0],
              [0.04, 0.09],
              [0.037, 0.09],
              [0.031, 0.012],
            ]
          : [
              [0, 0.015],
              [0.031, 0.015],
              [0.032, 0],
              [0.035, 0],
              [0.037, 0.16],
              [0.034, 0.16],
              [0.03, 0.017],
            ];
    add(
      geo("glass" + kind, () => lathe(prof, 16)),
      glassMat(),
    );
    if (kind !== "high") {
      // handle
      const h = kind === "tuoppi" ? 0.05 : 0.03;
      const hm = add(
        geo("handle" + kind, () => new THREE.TorusGeometry(h, 0.007, 6, 12, Math.PI).rotateZ(-Math.PI / 2)),
        glassMat(),
        kind === "tuoppi" ? 0.075 : 0.045,
        kind === "tuoppi" ? 0.046 : 0.038,
      );
      hm.renderOrder = 1;
    }
    if (f > 0) {
      const top = kind === "tuoppi" ? 0.14 : kind === "mug" ? 0.08 : 0.15;
      const base = kind === "tuoppi" ? 0.014 : kind === "mug" ? 0.012 : 0.017;
      const r = kind === "tuoppi" ? 0.041 : kind === "mug" ? 0.033 : 0.032;
      const h = (top - base) * f;
      const q = Math.round(f * 8);
      add(
        geo(`liq${kind}${q}`, () => new THREE.CylinderGeometry(r + 0.002 * f, r - 0.002, h, 14).translate(0, h / 2, 0)),
        lam(DRINK_COL[item] ?? "#d9961a", { transparent: true, opacity: item === "glogi" ? 0.95 : 0.82 }),
        base,
      );
      if (item === "beer")
        add(
          geo(`foam${q}`, () => new THREE.CylinderGeometry(r + 0.003, r + 0.002 * f, 0.018, 14).translate(0, 0.009, 0)),
          lam("#fff6e2"),
          base + h,
        );
      if (item === "lonkero")
        for (const [x, y] of [
          [-0.01, 0.6],
          [0.012, 0.75],
          [0, 0.88],
        ] as const) {
          const ic = add(
            geo("ice", () => new THREE.BoxGeometry(0.02, 0.02, 0.02)),
            lam("#f4fbff", { transparent: true, opacity: 0.7 }),
            base + h * y,
            x,
          );
          ic.rotation.set(x * 40, y * 3, 0.3);
        }
    }
  }
  grp.scale.setScalar(1.6); // readable from the chase camera
  return grp;
}

/** Skis (or a board) with bindings and a pair of poles lying on top. Origin at the ground, skis along z. */
export function skiModel(kind: string): THREE.Group {
  const grp = new THREE.Group();
  const col = kind === "race" ? "#d8262a" : kind === "kids" ? "#ff7ac0" : kind === "board" ? "#2a2a33" : "#1d6fd1";
  const top = lam(col);
  const base = lam("#16181b");
  const metal = lam("#8a9098");
  if (kind === "board") {
    const b = new THREE.Mesh(
      geo("board", () => boardGeo()),
      top,
    );
    b.position.y = 0.015;
    grp.add(b);
    for (const z of [-0.25, 0.25]) {
      const bd = new THREE.Mesh(
        geo("bbind", () => new THREE.BoxGeometry(0.2, 0.06, 0.12)),
        base,
      );
      bd.position.set(0, 0.05, z);
      grp.add(bd);
    }
    return grp;
  }
  const len = kind === "kids" ? 0.9 : 1.7;
  for (const sx of [-0.07, 0.07]) {
    const ski = new THREE.Mesh(
      geo("ski" + len, () => skiGeo(len)),
      top,
    );
    ski.position.set(sx, 0.012, 0);
    grp.add(ski);
    const binding = new THREE.Mesh(
      geo("binding", () => bindingGeo()),
      base,
    );
    binding.position.set(sx, 0.025, 0.08);
    grp.add(binding);
    const brake = new THREE.Mesh(
      geo("brake", () => new THREE.BoxGeometry(0.09, 0.012, 0.05)),
      metal,
    );
    brake.position.set(sx, 0.03, 0.26);
    grp.add(brake);
  }
  // a pair of poles on top: shaft, grip, strap, basket
  for (const sx of [-0.18, 0.2]) {
    const pg = new THREE.Group();
    pg.add(
      new THREE.Mesh(
        geo("poleShaft", () => new THREE.CylinderGeometry(0.009, 0.007, 1.2, 6).rotateX(Math.PI / 2)),
        metal,
      ),
    );
    const grip = new THREE.Mesh(
      geo("poleGrip", () => new THREE.CylinderGeometry(0.016, 0.014, 0.14, 8).rotateX(Math.PI / 2)),
      base,
    );
    grip.position.z = -0.6;
    const basket = new THREE.Mesh(
      geo("poleBasket", () => new THREE.CylinderGeometry(0.045, 0.045, 0.008, 10).rotateX(Math.PI / 2)),
      base,
    );
    basket.position.z = 0.52;
    pg.add(grip, basket);
    pg.position.set(sx, 0.045, 0.1);
    pg.rotation.y = sx * 0.4;
    grp.add(pg);
  }
  return grp;
}

/** Ski: tapered (sidecut), thin, tip rising at -z, slight tail kick at +z. */
function skiGeo(len: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.085, 0.02, len, 1, 1, 16);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const t = z / (len / 2); // -1 tip .. 1 tail
    const w = 1 - 0.18 * (1 - t * t); // waist narrower than tip / tail
    p.setX(i, p.getX(i) * w);
    let y = p.getY(i);
    if (t < -0.82) y += Math.pow((-t - 0.82) / 0.18, 2) * 0.07;
    if (t > 0.9) y += Math.pow((t - 0.9) / 0.1, 2) * 0.02;
    p.setY(i, y);
  }
  g.computeVertexNormals();
  return g;
}
function boardGeo(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.28, 0.02, 1.5, 1, 1, 12);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) / 0.75;
    p.setX(i, p.getX(i) * (1 - 0.1 * (1 - t * t)) * (Math.abs(t) > 0.92 ? 1 - (Math.abs(t) - 0.92) * 4 : 1));
    if (Math.abs(t) > 0.85) p.setY(i, p.getY(i) + Math.pow((Math.abs(t) - 0.85) / 0.15, 2) * 0.05);
  }
  g.computeVertexNormals();
  return g;
}
function bindingGeo(): THREE.BufferGeometry {
  const toe = new THREE.BoxGeometry(0.07, 0.04, 0.07).translate(0, 0.02, -0.17);
  const heel = new THREE.BoxGeometry(0.075, 0.05, 0.1).translate(0, 0.025, 0.17);
  const plate = new THREE.BoxGeometry(0.06, 0.012, 0.36).translate(0, 0.006, 0);
  const out = new THREE.BufferGeometry();
  const gs = [toe, heel, plate].map((g) => g.toNonIndexed());
  const pos: number[] = [],
    nor: number[] = [];
  for (const g of gs) {
    pos.push(...(g.getAttribute("position").array as Float32Array));
    nor.push(...(g.getAttribute("normal").array as Float32Array));
  }
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
