import * as THREE from "three";
import { ACC, CLOTH, FARM, FEAT, fixed, loft, merge, prep, PART, type Ring, rough, SHIN, SWAY, THIGH, UARM, WHITE } from "../../npc/rig";

const TAR = 0x15130f;
const LIME = 0xf3f1ea;
const WIND_BURN = 0x9a2c1c;

type Row = readonly [y: number, w: number, d: number, cz?: number];

/** Flat-sided forms: a person is a few cut boards, not a rounded doll. */
function slab(rows: readonly Row[], seg = 8): THREE.BufferGeometry {
  const rings: Ring[] = rows.map(([y, w, d, cz = 0]) => ({ y, w, d, cz, p: 3.2 }));
  return loft(rings, seg, 0.004, 0.004).toNonIndexed();
}

function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.index ? g.toNonIndexed() : g;
  f.computeVertexNormals();
  return f;
}

const COAT: readonly Row[] = [
  [-0.5, 0.33, 0.235, 0.02],
  [-0.3, 0.29, 0.21, 0.015],
  [0, 0.225, 0.17, 0.005],
  [0.22, 0.215, 0.16, 0],
  [0.4, 0.225, 0.15, 0.015],
  [0.5, 0.15, 0.12, 0.0],
  [0.56, 0.085, 0.085, -0.02],
];

function coat(): THREE.BufferGeometry {
  const body = prep(flat(slab(COAT, 12)));
  const belt = fixed(
    flat(
      slab(
        [
          [0.0, 0.236, 0.18],
          [0.075, 0.232, 0.176],
        ],
        12,
      ),
    ),
    TAR,
    CLOTH,
  );
  const front = fixed(new THREE.BoxGeometry(0.035, 0.42, 0.02), TAR, CLOTH)
    .rotateX(-0.12)
    .translate(0.05, -0.235, -0.205);
  const pack = prep(flat(new THREE.BoxGeometry(0.32, 0.4, 0.17)), WHITE, ACC, FEAT.BACKPACK).translate(0.01, 0.27, 0.225);
  return rough(merge(body, belt, front, pack), 1);
}

function neckerchief(): THREE.BufferGeometry {
  const roll = prep(
    flat(
      slab(
        [
          [0.43, 0.135, 0.13, -0.01],
          [0.5, 0.15, 0.145, -0.02],
          [0.57, 0.115, 0.115, -0.03],
        ],
        9,
      ),
    ),
  );
  const tail = prep(new THREE.BoxGeometry(0.1, 0.26, 0.03), WHITE, 0, 0, SWAY, 0.5)
    .rotateZ(0.22)
    .translate(-0.08, 0.34, -0.17);
  return rough(merge(roll, tail), 1);
}

/** No eyes and no mouth: they are narrower than the brush. There is no tin for skin either, so every face is wind-burnt red. A person is told by hat, hair, nose and stoop. */
function head(): THREE.BufferGeometry {
  const parts = [
    fixed(
      flat(
        slab(
          [
            [-0.03, 0.055, 0.06, 0.01],
            [0.02, 0.07, 0.085, -0.01],
            [0.1, 0.092, 0.112, -0.012],
            [0.2, 0.096, 0.114, 0],
            [0.27, 0.07, 0.085, 0.008],
          ],
          9,
        ),
      ),
      WIND_BURN,
    ),
    fixed(flat(new THREE.ConeGeometry(0.036, 0.11, 4)), WIND_BURN)
      .rotateX(0.35)
      .translate(0, 0.135, -0.13),
    prep(
      flat(
        slab(
          [
            [0.05, 0.1, 0.06, 0.07],
            [0.2, 0.106, 0.066, 0.066],
            [0.29, 0.075, 0.06, 0.05],
          ],
          8,
        ),
      ),
      WHITE,
      ACC,
      FEAT.HAIR,
    ),
    prep(new THREE.BoxGeometry(0.08, 0.3, 0.06), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.2).translate(0, 0.05, 0.13),
    prep(
      flat(
        slab(
          [
            [-0.16, 0.03, 0.03, -0.12],
            [-0.02, 0.085, 0.06, -0.09],
            [0.08, 0.1, 0.075, -0.06],
          ],
          7,
        ),
      ),
      WHITE,
      ACC,
      FEAT.BEARD,
    ),
  ];
  for (const sx of [-1, 1]) {
    parts.push(
      prep(new THREE.BoxGeometry(0.12, 0.062, 0.05), WHITE, ACC, FEAT.MUSTACHE)
        .rotateZ(-sx * 0.38)
        .translate(sx * 0.052, 0.062, -0.135),
      prep(new THREE.BoxGeometry(0.045, 0.3, 0.045), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.12).translate(sx * 0.1, -0.03, 0),
    );
  }
  return rough(merge(...parts), 1);
}

function pulledDownHat(): THREE.BufferGeometry {
  return rough(
    prep(
      flat(
        slab(
          [
            [0.17, 0.112, 0.128, 0.0],
            [0.25, 0.114, 0.13, 0.005],
            [0.33, 0.088, 0.1, 0.025],
            [0.375, 0.04, 0.045, 0.045],
          ],
          9,
        ),
      ),
    ),
    1,
  );
}

function helmet(): THREE.BufferGeometry {
  const dome = prep(
    flat(
      slab(
        [
          [0.1, 0.118, 0.1, 0.03],
          [0.22, 0.135, 0.15, 0.005],
          [0.31, 0.115, 0.13, 0.008],
          [0.36, 0.05, 0.06, 0.01],
        ],
        10,
      ),
    ),
  );
  const goggles = fixed(new THREE.BoxGeometry(0.19, 0.075, 0.05), TAR).translate(0, 0.205, -0.135);
  return rough(merge(dome, goggles), 1);
}

/** Ear flaps left untied, one of them standing out. */
function flapHat(): THREE.BufferGeometry {
  const crown = prep(
    flat(
      slab(
        [
          [0.2, 0.118, 0.13, 0.006],
          [0.345, 0.126, 0.135, 0.014],
          [0.375, 0.09, 0.1, 0.014],
        ],
        9,
      ),
    ),
  );
  const brow = fixed(new THREE.BoxGeometry(0.21, 0.09, 0.04), TAR)
    .rotateX(-0.2)
    .translate(0, 0.275, -0.132);
  const flapL = prep(new THREE.BoxGeometry(0.2, 0.115, 0.13))
    .rotateZ(-0.3)
    .translate(-0.215, 0.215, 0.015);
  const flapR = prep(new THREE.BoxGeometry(0.05, 0.2, 0.13))
    .rotateZ(0.22)
    .translate(0.135, 0.13, 0.04);
  return rough(merge(crown, brow, flapL, flapR), 1);
}

const sleeve = (rows: readonly Row[]) => rough(prep(flat(slab(rows, 7))), 1);

function mitten(): THREE.BufferGeometry {
  const hand = prep(
    flat(
      slab(
        [
          [-FARM - 0.2, 0.045, 0.065],
          [-FARM - 0.1, 0.062, 0.092],
          [-FARM + 0.03, 0.06, 0.072],
        ],
        7,
      ),
    ),
  );
  const thumb = prep(new THREE.BoxGeometry(0.04, 0.1, 0.045))
    .rotateX(-0.6)
    .translate(0, -FARM - 0.06, -0.1);
  return rough(merge(hand, thumb), 1);
}

function feltBoot(): THREE.BufferGeometry {
  const shaft = prep(
    flat(
      slab(
        [
          [-0.09, 0.085, 0.1, 0.01],
          [0.24, 0.092, 0.1, 0.01],
        ],
        7,
      ),
    ),
  );
  const foot = prep(
    flat(
      slab(
        [
          [-0.1, 0.092, 0.2, -0.085],
          [-0.03, 0.09, 0.185, -0.07],
          [0.03, 0.07, 0.11, -0.02],
        ],
        8,
      ),
    ),
  );
  return rough(merge(shaft, foot), 1);
}

function lowBody(): THREE.BufferGeometry {
  const arms = [-1, 1].map((sx) =>
    prep(new THREE.BoxGeometry(0.12, 0.56, 0.14))
      .rotateZ(sx * 0.12)
      .translate(sx * 0.27, 0.14, 0),
  );
  return merge(prep(flat(slab(COAT, 7))), ...arms);
}

function lowHead(): THREE.BufferGeometry {
  return merge(
    prep(
      flat(
        slab(
          [
            [-0.03, 0.06, 0.06],
            [0.1, 0.092, 0.11],
            [0.24, 0.09, 0.105],
          ],
          6,
        ),
      ),
    ),
    prep(
      flat(
        slab(
          [
            [0.17, 0.12, 0.135],
            [0.34, 0.1, 0.11],
          ],
          6,
        ),
      ),
      WHITE,
      ACC,
    ),
  );
}

function lowLeg(): THREE.BufferGeometry {
  return merge(
    prep(new THREE.BoxGeometry(0.15, 0.6, 0.17)).translate(0, -0.3, 0),
    fixed(new THREE.BoxGeometry(0.17, 0.16, 0.36), TAR).translate(0, -0.62, -0.07),
  );
}

function lowFull(): THREE.BufferGeometry {
  return merge(
    prep(
      flat(
        slab(
          [
            [0.35, 0.33, 0.23],
            [1.1, 0.22, 0.16],
            [1.25, 0.09, 0.09],
          ],
          7,
        ),
      ),
    ),
    fixed(new THREE.BoxGeometry(0.34, 0.4, 0.22), TAR).translate(0, 0.18, 0),
    fixed(new THREE.BoxGeometry(0.17, 0.2, 0.2), LIME).translate(0, 1.36, 0),
    fixed(new THREE.BoxGeometry(0.24, 0.13, 0.26), TAR).translate(0, 1.5, 0),
  );
}

export function storybookGeos(geos: THREE.BufferGeometry[]): void {
  const HEAD = 1.12;
  geos[PART.Ski].scale(1.7, 1.5, 1.12).translate(0, 0.034, 0);
  geos[PART.Pelvis] = rough(
    prep(
      flat(
        slab(
          [
            [-0.1, 0.17, 0.13],
            [0.1, 0.17, 0.13],
          ],
          8,
        ),
      ),
    ),
    1,
  );
  geos[PART.Torso] = coat();
  geos[PART.Scarf] = neckerchief();
  geos[PART.Head] = head().scale(HEAD, HEAD, HEAD);
  geos[PART.Beanie] = pulledDownHat().scale(HEAD, HEAD, HEAD);
  geos[PART.Helmet] = helmet().scale(HEAD, HEAD, HEAD);
  geos[PART.Fur] = flapHat().scale(HEAD, HEAD, HEAD);
  geos[PART.UArm] = sleeve([
    [-UARM - 0.03, 0.07, 0.08],
    [-UARM * 0.5, 0.078, 0.088],
    [0.05, 0.07, 0.075],
  ]);
  geos[PART.FArm] = sleeve([
    [-FARM + 0.0, 0.078, 0.09],
    [0.04, 0.068, 0.078],
  ]);
  geos[PART.Glove] = mitten();
  geos[PART.Thigh] = sleeve([
    [-THIGH - 0.03, 0.082, 0.09],
    [0.05, 0.1, 0.11],
  ]);
  geos[PART.Shin] = sleeve([
    [-SHIN, 0.078, 0.088],
    [0.04, 0.082, 0.09],
  ]);
  geos[PART.Boot] = feltBoot();
  geos[PART.LowBody] = lowBody();
  geos[PART.LowHead] = lowHead().scale(HEAD, HEAD, HEAD);
  geos[PART.LowLeg] = lowLeg();
  geos[PART.LowFull] = lowFull();
}

/** A child inside an older sibling's one-piece: wide shoulders with nobody in them, empty cuffs, stacked trouser legs. */
export function storybookChildGeos(crowd: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  const geos = crowd.slice();
  const suit = prep(
    flat(
      slab(
        [
          [-0.3, 0.2, 0.17, 0.01],
          [-0.16, 0.255, 0.215, 0.015],
          [0.06, 0.262, 0.21, 0.01],
          [0.3, 0.285, 0.185, 0.01],
          [0.41, 0.315, 0.165, 0.015],
          [0.47, 0.22, 0.135, 0],
          [0.53, 0.12, 0.11, -0.01],
        ],
        12,
      ),
    ),
  );
  const band = fixed(
    flat(
      slab(
        [
          [0.19, 0.292, 0.212, 0.01],
          [0.3, 0.305, 0.208, 0.01],
        ],
        12,
      ),
    ),
    TAR,
    CLOTH,
  )
    .rotateZ(0.3)
    .translate(0.05, 0, 0);
  const zip = fixed(new THREE.BoxGeometry(0.04, 0.36, 0.02), TAR, CLOTH).translate(0, -0.03, -0.212);
  const collar = prep(
    flat(
      slab(
        [
          [0.42, 0.165, 0.165, -0.015],
          [0.5, 0.155, 0.155, -0.02],
        ],
        9,
      ),
    ),
  );
  geos[PART.Torso] = rough(merge(suit, band, zip), 1);
  geos[PART.Scarf] = rough(collar, 1);

  const face = fixed(
    flat(
      slab(
        [
          [-0.02, 0.07, 0.07, -0.005],
          [0.06, 0.112, 0.115, -0.01],
          [0.17, 0.118, 0.122, -0.005],
          [0.25, 0.08, 0.09, 0],
        ],
        9,
      ),
    ),
    WIND_BURN,
  );
  const nose = fixed(flat(new THREE.ConeGeometry(0.03, 0.06, 4)), WIND_BURN)
    .rotateX(0.5)
    .translate(0, 0.095, -0.13);
  const fringe = prep(new THREE.BoxGeometry(0.17, 0.075, 0.05), WHITE, ACC)
    .rotateZ(-0.3)
    .translate(-0.02, 0.235, -0.115);
  geos[PART.Head] = rough(merge(face, nose, fringe), 1);

  const back = prep(
    flat(
      slab(
        [
          [0.0, 0.19, 0.12, 0.075],
          [0.16, 0.205, 0.15, 0.065],
          [0.32, 0.165, 0.16, 0.05],
          [0.42, 0.08, 0.1, 0.11],
          [0.47, 0.03, 0.04, 0.17],
        ],
        9,
      ),
    ),
  );
  const brow = prep(new THREE.BoxGeometry(0.31, 0.1, 0.17))
    .rotateX(-0.16)
    .translate(0, 0.295, -0.07);
  const cheeks = [-1, 1].map((sx) =>
    prep(new THREE.BoxGeometry(0.06, 0.27, 0.15))
      .rotateZ(-sx * 0.1)
      .translate(sx * 0.158, 0.13, -0.05),
  );
  const hood = rough(merge(back, brow, ...cheeks), 1);
  for (const part of [PART.Fur, PART.Beanie, PART.Helmet]) geos[part] = hood;

  geos[PART.UArm] = sleeve([
    [-UARM - 0.03, 0.09, 0.1],
    [-UARM * 0.5, 0.1, 0.105],
    [0.06, 0.095, 0.1],
  ]);
  const stripe = fixed(
    flat(
      slab(
        [
          [-0.13, 0.108, 0.118],
          [-0.05, 0.11, 0.117],
        ],
        7,
      ),
    ),
    TAR,
    CLOTH,
  );
  geos[PART.FArm] = rough(
    merge(
      sleeve([
        [-FARM, 0.092, 0.105],
        [-0.06, 0.106, 0.112],
        [0.04, 0.088, 0.095],
      ]),
      stripe,
    ),
    1,
  );
  geos[PART.Glove] = sleeve([
    [-FARM - 0.24, 0.05, 0.118, -0.03],
    [-FARM - 0.1, 0.062, 0.112, -0.015],
    [-FARM + 0.03, 0.088, 0.1],
  ]);
  geos[PART.Pelvis] = rough(
    prep(
      flat(
        slab(
          [
            [-0.17, 0.2, 0.17],
            [0.08, 0.24, 0.2],
          ],
          8,
        ),
      ),
    ),
    1,
  );
  geos[PART.Thigh] = sleeve([
    [-THIGH - 0.03, 0.125, 0.13],
    [-0.1, 0.115, 0.125],
    [0.05, 0.12, 0.13],
  ]);
  geos[PART.Shin] = sleeve([
    [-SHIN - 0.05, 0.15, 0.165],
    [-SHIN + 0.03, 0.118, 0.125],
    [-SHIN + 0.09, 0.145, 0.155],
    [-SHIN + 0.16, 0.112, 0.12],
    [0.04, 0.125, 0.13],
  ]);
  geos[PART.Boot] = rough(
    prep(
      flat(
        slab(
          [
            [-0.1, 0.088, 0.17, -0.075],
            [-0.03, 0.08, 0.15, -0.06],
            [0.04, 0.06, 0.08, -0.01],
          ],
          8,
        ),
      ),
    ),
    1,
  );
  for (const part of [PART.Torso, PART.Scarf, PART.Head, PART.Fur, PART.UArm, PART.FArm, PART.Glove, PART.Pelvis, PART.Thigh, PART.Shin, PART.Boot])
    geos[part].computeBoundingSphere();
  return geos;
}
