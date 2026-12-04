// Prop builders for the intro: low-poly primitives only (plane, taxi van, characters, reindeer, cabins...).
// Convention: every prop faces +z (so Object3D.lookAt() points it at a target) and has its origin on the ground.
import * as THREE from "three";

const lambert = (color: THREE.ColorRepresentation, extra: THREE.MeshLambertMaterialParameters = {}) =>
  new THREE.MeshLambertMaterial({ color, ...extra });
const glow = (color: THREE.ColorRepresentation, fog = true) =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false, fog });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(rt: number, rb: number, h: number, mat: THREE.Material, seg = 10): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
}
function sphere(r: number, mat: THREE.Material, seg = 10): THREE.Mesh {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2)), mat);
}

/** Canvas texture with bold text (signs, neon). */
export function textTexture(
  text: string,
  o: { w?: number; h?: number; bg?: string; fg?: string; font?: string; glow?: string; stroke?: string } = {},
): THREE.CanvasTexture {
  const w = o.w ?? 256, h = o.h ?? 64;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  if (o.bg) {
    g.fillStyle = o.bg;
    g.fillRect(0, 0, w, h);
  }
  let fs = Math.round(h * 0.62);
  g.font = o.font ?? `900 ${fs}px Impact, "Arial Black", sans-serif`;
  // shrink long strings (real venue names) to fit
  while (!o.font && fs > 8 && g.measureText(text).width > w * 0.92) {
    fs -= 2;
    g.font = `900 ${fs}px Impact, "Arial Black", sans-serif`;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (o.glow) {
    g.shadowColor = o.glow;
    g.shadowBlur = h * 0.25;
  }
  if (o.stroke) {
    g.lineWidth = h * 0.08;
    g.strokeStyle = o.stroke;
    g.strokeText(text, w / 2, h / 2);
  }
  g.fillStyle = o.fg ?? "#fff";
  g.fillText(text, w / 2, h / 2);
  if (o.glow) g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Additive cone used as a fake light beam (headlights, club beams). Apex at origin, opens along +z. */
export function beam(length: number, radius: number, color: THREE.ColorRepresentation, opacity = 0.25): THREE.Mesh {
  const g = new THREE.ConeGeometry(radius, length, 16, 1, true);
  g.translate(0, -length / 2, 0);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  return new THREE.Mesh(g, m);
}

// ---------------------------------------------------------------- character

export interface Character {
  group: THREE.Group;
  body: THREE.Group; // everything above the feet; tilt this for leaning
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  handL: THREE.Object3D;
  handR: THREE.Object3D;
  skis?: THREE.Group;
}

export interface CharacterOpts {
  jacket?: THREE.ColorRepresentation;
  pants?: THREE.ColorRepresentation;
  beanie?: THREE.ColorRepresentation;
  silhouette?: boolean; // single dark material (dancers)
  backpack?: boolean;
  skiBag?: boolean;
  skis?: boolean;
  goggles?: boolean;
  beer?: "L" | "R" | "both";
  towel?: boolean; // sauna mode: bare skin + towel
  scale?: number;
}

export function buildCharacter(o: CharacterOpts = {}): Character {
  const sil = o.silhouette ? lambert("#120a14") : null;
  const skinC = o.towel ? "#f0b49a" : "#f2c4a8";
  const m = {
    jacket: sil ?? lambert(o.towel ? skinC : o.jacket ?? "#ff3b8d"),
    pants: sil ?? lambert(o.towel ? "#ffffff" : o.pants ?? "#1d2b6b"),
    skin: sil ?? lambert(skinC),
    beanie: sil ?? lambert(o.beanie ?? "#ffd400"),
    boot: sil ?? lambert("#222222"),
    pack: sil ?? lambert("#2fa86f"),
    bag: sil ?? lambert("#1b1b1b"),
  };
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const mkLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 0.95, 0);
    leg.add(box(0.17, 0.82, 0.19, m.pants, 0, -0.43, 0));
    leg.add(box(0.19, 0.16, 0.34, m.boot, 0, -0.88, 0.05));
    body.add(leg);
    return leg;
  };
  const legL = mkLeg(1), legR = mkLeg(-1);

  const torso = new THREE.Group();
  torso.position.set(0, 0.95, 0);
  body.add(torso);
  torso.add(box(0.48, 0.62, 0.3, m.jacket, 0, 0.31, 0));
  if (!o.silhouette && !o.towel) {
    // zip + collar for a bit of detail
    torso.add(box(0.03, 0.55, 0.01, lambert("#ffffff"), 0, 0.3, 0.155));
    torso.add(box(0.36, 0.08, 0.32, m.jacket, 0, 0.64, 0));
  }
  if (o.towel) torso.children[0].scale.set(0.95, 1, 0.9);
  if (o.backpack) torso.add(box(0.38, 0.46, 0.2, m.pack, 0, 0.32, -0.25));
  if (o.skiBag) {
    const bag = box(0.2, 1.9, 0.16, m.bag, 0, 0.35, -0.38);
    bag.rotation.z = 0.45;
    torso.add(bag);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.68, 0);
  torso.add(head);
  head.add(box(0.11, 0.08, 0.11, m.skin, 0, 0.03, 0));
  const skull = sphere(0.135, m.skin, 12);
  skull.position.y = 0.2;
  skull.scale.set(1, 1.1, 1);
  head.add(skull);
  if (!o.towel) {
    const hat = cyl(0.14, 0.145, 0.13, m.beanie, 12);
    hat.position.y = 0.3;
    head.add(hat);
    const pom = sphere(0.065, m.beanie, 8);
    pom.position.y = 0.41;
    head.add(pom);
  } else {
    const wet = sphere(0.14, lambert("#3a2516"), 10);
    wet.position.set(0, 0.25, -0.02);
    wet.scale.set(1, 0.6, 1);
    head.add(wet);
  }
  if (o.goggles && !o.silhouette) {
    head.add(box(0.26, 0.08, 0.06, lambert("#ff8a00", { emissive: "#552200" }), 0, 0.26, 0.11));
  }
  if (!o.silhouette) {
    // eyes, so close-ups read as a face
    head.add(box(0.03, 0.03, 0.01, lambert("#111"), 0.05, 0.21, 0.13));
    head.add(box(0.03, 0.03, 0.01, lambert("#111"), -0.05, 0.21, 0.13));
  }

  const mkArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.3, 0.56, 0);
    arm.add(box(0.13, 0.58, 0.14, m.jacket, 0, -0.27, 0));
    const hand = sphere(0.065, o.towel ? m.skin : sil ?? lambert("#1b1b1b"), 8);
    hand.position.y = -0.6;
    arm.add(hand);
    torso.add(arm);
    return { arm, hand };
  };
  const L = mkArm(1), R = mkArm(-1);
  if (o.towel) torso.add(box(0.5, 0.3, 0.33, lambert("#ffffff"), 0, -0.05, 0));

  const addBeer = (hand: THREE.Object3D) => {
    const mug = new THREE.Group();
    mug.add(cyl(0.06, 0.06, 0.16, glow(o.silhouette ? "#ffb52e" : "#f2a81d"), 10));
    const foam = cyl(0.065, 0.065, 0.04, glow("#fff6e0"), 10);
    foam.position.y = 0.09;
    mug.add(foam);
    mug.position.y = -0.06;
    hand.add(mug);
  };
  if (o.beer === "L" || o.beer === "both") addBeer(L.hand);
  if (o.beer === "R" || o.beer === "both") addBeer(R.hand);

  const c: Character = { group, body, torso, head, armL: L.arm, armR: R.arm, legL, legR, handL: L.hand, handR: R.hand };

  if (o.skis) {
    const skis = new THREE.Group();
    const sm = lambert("#e8202a");
    for (const s of [1, -1]) skis.add(box(0.09, 0.03, 1.75, sm, s * 0.12, 0.015, 0.1));
    group.add(skis);
    c.skis = skis;
    const pm = lambert("#cccccc");
    for (const arm of [L.arm, R.arm]) {
      const p = cyl(0.012, 0.012, 1.15, pm, 5);
      p.position.set(0, -0.95, 0.05);
      p.rotation.x = 0.25;
      p.name = "pole";
      arm.add(p);
    }
  }
  if (o.scale) group.scale.setScalar(o.scale);
  return c;
}

/** Reset all limb rotations. */
export function resetPose(c: Character): void {
  for (const p of [c.body, c.torso, c.head, c.armL, c.armR, c.legL, c.legR]) p.rotation.set(0, 0, 0);
  c.body.position.set(0, 0, 0);
}

export function walkPose(c: Character, phase: number, amount = 1): void {
  const s = Math.sin(phase) * 0.55 * amount;
  c.legL.rotation.x = s;
  c.legR.rotation.x = -s;
  c.armL.rotation.x = -s * 0.8;
  c.armR.rotation.x = s * 0.8;
  c.body.position.y = Math.abs(Math.cos(phase)) * 0.05 * amount;
}

/** Après-ski dance: bob on the beat, beer arm up. beatPhase in beats. */
export function dancePose(c: Character, beatPhase: number, style = 0): void {
  const b = beatPhase * Math.PI * 2;
  const bounce = Math.abs(Math.sin(b * 0.5));
  c.body.position.y = bounce * 0.12;
  c.torso.rotation.z = Math.sin(b * 0.5 + style) * 0.15;
  c.head.rotation.z = Math.sin(b * 0.5 + style + 1) * 0.2;
  c.armR.rotation.z = -2.6 + Math.sin(b + style) * 0.25; // beer up
  c.armL.rotation.z = style % 2 > 1 ? 2.4 + Math.sin(b) * 0.4 : 0.4 + Math.sin(b * 0.5) * 0.5;
  c.legL.rotation.x = Math.max(0, Math.sin(b * 0.5)) * 0.5;
  c.legR.rotation.x = Math.max(0, -Math.sin(b * 0.5)) * 0.5;
}

/** Compact ski stance; lean is a sideways carve tilt (radians). */
export function skiPose(c: Character, lean = 0, crouch = 0.3): void {
  c.body.rotation.z = lean;
  c.torso.rotation.x = 0.35 + crouch * 0.4;
  c.legL.rotation.x = -crouch * 0.6;
  c.legR.rotation.x = -crouch * 0.6;
  c.body.position.y = -crouch * 0.2;
  c.armL.rotation.set(-0.6, 0, 0.35);
  c.armR.rotation.set(-0.6, 0, -0.35);
}

// ---------------------------------------------------------------- vehicles

export interface Van {
  group: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Mesh[];
  brakeMat: THREE.MeshBasicMaterial;
  door: THREE.Mesh;
}

export function buildVan(): Van {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const paint = lambert("#f4f1e8");
  const dark = lambert("#0e1420", { emissive: "#05080e" });
  body.add(box(2.0, 1.25, 5.0, paint, 0, 1.05, 0));
  body.add(box(1.96, 0.75, 3.6, paint, 0, 2.0, -0.55));
  // windows (slightly proud of the body)
  body.add(box(2.02, 0.55, 3.3, dark, 0, 2.02, -0.6));
  const ws = box(1.8, 0.62, 0.1, dark, 0, 1.92, 1.25);
  ws.rotation.x = -0.45;
  body.add(ws);
  // checker stripe
  const stripeTex = (() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 8;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? "#111" : "#ffcc00";
        g.fillRect(i * 4, j * 4, 4, 4);
      }
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  body.add(box(2.03, 0.22, 4.9, lambert("#ffffff", { map: stripeTex }), 0, 1.15, 0));
  // sliding door seam (passenger side = +x when facing +z? we use -x = right side when looking forward)
  const door = box(0.02, 1.6, 1.2, lambert("#d8d4c8"), -1.01, 1.45, 0.2);
  body.add(door);
  // bumpers, lights
  body.add(box(2.05, 0.3, 0.2, lambert("#222"), 0, 0.55, 2.5));
  body.add(box(2.05, 0.3, 0.2, lambert("#222"), 0, 0.55, -2.5));
  const head = glow("#fff6d8");
  body.add(box(0.4, 0.2, 0.06, head, 0.7, 0.95, 2.52));
  body.add(box(0.4, 0.2, 0.06, head, -0.7, 0.95, 2.52));
  const brakeMat = glow("#ff2020");
  body.add(box(0.3, 0.3, 0.06, brakeMat, 0.8, 1.15, -2.52));
  body.add(box(0.3, 0.3, 0.06, brakeMat, -0.8, 1.15, -2.52));
  for (const s of [0.7, -0.7]) {
    const b = beam(12, 1.8, "#fff2c8", 0.035);
    b.position.set(s, 0.95, 2.55);
    b.rotation.x = 0.06;
    body.add(b);
  }
  // roof TAXI sign
  const signTex = textTexture("TAXI", { w: 256, h: 96, bg: "#ffd200", fg: "#111" });
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false });
  const sign = box(0.9, 0.3, 0.32, signMat, 0, 2.55, -0.3);
  sign.rotation.y = Math.PI / 2;
  body.add(sign);
  const sign2 = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), signMat);
  sign2.position.set(0, 2.55, -0.13);
  body.add(sign2);
  const sign3 = sign2.clone();
  sign3.position.z = -0.47;
  sign3.rotation.y = Math.PI;
  body.add(sign3);

  const wheels: THREE.Mesh[] = [];
  const wm = lambert("#151515");
  for (const [x, z] of [
    [0.95, 1.6],
    [-0.95, 1.6],
    [0.95, -1.6],
    [-0.95, -1.6],
  ]) {
    const w = cyl(0.38, 0.38, 0.28, wm, 14);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.38, z);
    group.add(w);
    wheels.push(w);
  }
  return { group, body, wheels, brakeMat, door };
}

export interface Plane {
  group: THREE.Group;
  props: THREE.Object3D[];
  strobe: THREE.Mesh;
}

export function buildPlane(): Plane {
  const group = new THREE.Group();
  const white = lambert("#f3f5f8");
  const teal = lambert("#11b5c9");
  const fus = cyl(1.35, 1.35, 20, white, 16);
  fus.rotation.x = Math.PI / 2;
  fus.position.y = 2;
  group.add(fus);
  const nose = sphere(1.35, white, 16);
  nose.scale.set(1, 0.9, 1.8);
  nose.position.set(0, 1.9, 10);
  group.add(nose);
  const tail = cyl(1.35, 0.3, 6, white, 16);
  tail.rotation.x = -Math.PI / 2;
  tail.position.set(0, 2.4, -13);
  group.add(tail);
  // livery stripe + cockpit + windows
  const stripe = cyl(1.37, 1.37, 20, teal, 16);
  stripe.rotation.x = Math.PI / 2;
  stripe.position.y = 1.55;
  stripe.scale.set(1, 1, 0.35);
  group.add(stripe);
  group.add(box(1.6, 0.4, 0.8, lambert("#0b1220"), 0, 2.85, 10.4));
  const win = glow("#ffd890");
  for (let i = 0; i < 12; i++) {
    for (const s of [1, -1]) group.add(box(0.05, 0.28, 0.28, win, s * 1.34, 2.4, 7 - i * 1.3));
  }
  // high wing with two turboprops
  group.add(box(27, 0.35, 2.8, white, 0, 3.35, 1.5));
  const props: THREE.Object3D[] = [];
  for (const s of [1, -1]) {
    const eng = cyl(0.55, 0.45, 3.6, white, 12);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(s * 4.3, 2.95, 2.6);
    group.add(eng);
    const hub = new THREE.Group();
    hub.position.set(s * 4.3, 2.95, 4.5);
    for (let k = 0; k < 3; k++) {
      const blade = box(0.18, 3.6, 0.05, lambert("#222"));
      blade.rotation.z = (k * Math.PI * 2) / 3;
      hub.add(blade);
    }
    // motion blur disc
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.8, 24),
      new THREE.MeshBasicMaterial({ color: "#888", transparent: true, opacity: 0.18, depthWrite: false }),
    );
    hub.add(disc);
    group.add(hub);
    props.push(hub);
  }
  // T-tail
  const fin = box(0.3, 4.2, 3, teal, 0, 5.3, -14);
  fin.rotation.x = -0.35;
  group.add(fin);
  group.add(box(9, 0.25, 1.8, white, 0, 7.2, -15.2));
  // nav lights
  group.add(box(0.3, 0.3, 0.3, glow("#ff2a2a"), 13.5, 3.35, 1.5));
  group.add(box(0.3, 0.3, 0.3, glow("#2aff5a"), -13.5, 3.35, 1.5));
  const strobe = sphere(0.35, glow("#ffffff"), 8);
  strobe.position.set(0, 7.5, -15.5);
  group.add(strobe);
  for (const s of [1, -1]) group.add(box(0.4, 0.25, 0.1, glow("#fff6d8"), s * 2.4, 3.1, 2.9)); // landing lights
  // landing gear (it's descending, gear down)
  for (const [x, z] of [
    [2.4, 0.5],
    [-2.4, 0.5],
    [0, 8.5],
  ]) {
    group.add(box(0.15, 1.2, 0.15, lambert("#444"), x, 0.4, z));
    const w = cyl(0.4, 0.4, 0.3, lambert("#111"), 10);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, -0.2, z);
    group.add(w);
  }
  return { group, props, strobe };
}

// ---------------------------------------------------------------- animals & things

export interface Reindeer {
  group: THREE.Group;
  legs: THREE.Group[];
  head: THREE.Group;
}

export function buildReindeer(): Reindeer {
  const group = new THREE.Group();
  const fur = lambert("#8a6a4e");
  const pale = lambert("#e8dccb");
  const dark = lambert("#2a1d14");
  const bodyM = box(0.55, 0.6, 1.4, fur, 0, 1.15, 0);
  group.add(bodyM);
  group.add(box(0.5, 0.25, 1.2, pale, 0, 0.92, 0));
  const tail = box(0.15, 0.18, 0.1, pale, 0, 1.3, -0.72);
  group.add(tail);
  const legs: THREE.Group[] = [];
  for (const [x, z] of [
    [0.18, 0.55],
    [-0.18, 0.55],
    [0.18, -0.55],
    [-0.18, -0.55],
  ]) {
    const l = new THREE.Group();
    l.position.set(x, 0.95, z);
    l.add(box(0.1, 0.9, 0.1, fur, 0, -0.45, 0));
    l.add(box(0.13, 0.1, 0.16, dark, 0, -0.92, 0.02));
    group.add(l);
    legs.push(l);
  }
  const neck = box(0.3, 0.7, 0.35, pale, 0, 1.5, 0.75);
  neck.rotation.x = 0.5;
  group.add(neck);
  const head = new THREE.Group();
  head.position.set(0, 1.85, 0.95);
  group.add(head);
  head.add(box(0.26, 0.28, 0.5, fur, 0, 0, 0.12));
  head.add(box(0.14, 0.12, 0.08, dark, 0, -0.04, 0.4));
  const eye = glow("#d8ff9a");
  head.add(box(0.05, 0.05, 0.05, eye, 0.13, 0.06, 0.18));
  head.add(box(0.05, 0.05, 0.05, eye, -0.13, 0.06, 0.18));
  for (const s of [1, -1]) {
    head.add(box(0.05, 0.14, 0.1, fur, s * 0.14, 0.15, -0.05));
    const ant = new THREE.Group();
    ant.position.set(s * 0.08, 0.14, -0.02);
    const am = lambert("#d9c9a6");
    const main = box(0.05, 0.75, 0.05, am, 0, 0.35, 0);
    main.rotation.set(-0.45, 0, s * 0.35);
    ant.add(main);
    for (let k = 0; k < 3; k++) {
      const tine = box(0.035, 0.28, 0.035, am, s * (0.06 + k * 0.09), 0.25 + k * 0.17, 0.08 - k * 0.12);
      tine.rotation.set(0.6, 0, -s * 0.3);
      ant.add(tine);
    }
    head.add(ant);
  }
  return { group, legs, head };
}

export function buildGondolaCabin(): THREE.Group {
  // origin at the cable grip; cabin hangs below
  const g = new THREE.Group();
  const red = lambert("#d4122b");
  const glass = new THREE.MeshLambertMaterial({ color: "#2a4a70", transparent: true, opacity: 0.3, depthWrite: false });
  g.add(box(0.12, 2.0, 0.12, lambert("#666"), 0, -1.0, 0));
  g.add(box(0.5, 0.25, 0.5, lambert("#444"), 0, 0, 0));
  g.add(box(2.0, 0.2, 2.0, red, 0, -2.0, 0));
  g.add(box(2.0, 0.9, 2.0, red, 0, -4.05, 0));
  g.add(box(1.96, 1.2, 1.96, glass, 0, -3.0, 0));
  const lamp = glow("#fff2c0");
  g.add(box(1.0, 0.05, 1.0, lamp, 0, -2.12, 0));
  return g;
}

export function buildKicker(width = 5): THREE.Mesh {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(5, 0);
  s.quadraticCurveTo(6.2, 0.6, 6.4, 1.9);
  s.lineTo(6.4, 0);
  s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false, curveSegments: 6 });
  g.translate(-6.4, 0, -width / 2);
  g.rotateY(-Math.PI / 2); // ramp rises along +z
  const m = new THREE.Mesh(g, lambert("#f4f8ff"));
  return m;
}

export function buildSaunaHut(): { group: THREE.Group; door: THREE.Object3D; chimney: THREE.Object3D } {
  const g = new THREE.Group();
  const log = lambert("#7a4a2a");
  const roofM = lambert("#2d2622");
  g.add(box(4.2, 2.6, 3.6, log, 0, 1.3, 0));
  for (let i = 0; i < 6; i++) g.add(box(4.3, 0.06, 3.7, lambert("#5c361c"), 0, 0.3 + i * 0.42, 0));
  for (const s of [1, -1]) {
    const r = box(2.6, 0.18, 4.2, roofM, s * 1.1, 3.05, 0);
    r.rotation.z = s * -0.55;
    g.add(r);
  }
  // snow on roof
  for (const s of [1, -1]) {
    const r = box(2.6, 0.12, 4.2, lambert("#ffffff"), s * 1.12, 3.2, 0);
    r.rotation.z = s * -0.55;
    g.add(r);
  }
  const door = box(0.9, 1.9, 0.1, glow("#ffb35a"), 0.6, 0.95, 1.81);
  g.add(door);
  g.add(box(0.6, 0.45, 0.1, glow("#ff9a3a"), -1.1, 1.6, 1.81));
  const chimney = box(0.4, 1.4, 0.4, lambert("#555"), -1.2, 3.6, -0.5);
  g.add(chimney);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, 0.45),
    new THREE.MeshBasicMaterial({ map: textTexture("SAUNA 90°C", { bg: "#3b2414", fg: "#ffd28a" }), toneMapped: false }),
  );
  sign.position.set(0, 2.35, 1.82);
  g.add(sign);
  return { group: g, door, chimney };
}

/** Lumpy snowbank. */
export function buildSnowbank(len = 6): THREE.Group {
  const g = new THREE.Group();
  const m = lambert("#ffffff");
  for (let i = 0; i < 6; i++) {
    const s = sphere(1, m, 10);
    s.scale.set(1.2 + (i % 3) * 0.3, 0.8 + (i % 2) * 0.3, 1.1);
    s.position.set(-len / 2 + (i * len) / 5, 0, (i % 2) * 0.4);
    g.add(s);
  }
  return g;
}

export function buildStringLights(a: THREE.Vector3, b: THREE.Vector3, n: number, sag: number, colors: string[]): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.07, 6, 4);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = a.clone().lerp(b, u);
    p.y -= Math.sin(u * Math.PI) * sag;
    const s = new THREE.Mesh(geo, glow(colors[i % colors.length]));
    s.position.copy(p);
    g.add(s);
  }
  return g;
}
