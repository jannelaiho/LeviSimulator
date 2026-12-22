import "../render/style";
import * as THREE from "three";
import { CharacterBatch, newPose } from "../npc/rig";
import { playerLook, makeLook } from "../npc/look";
import { idlePose, skiPose, walkPose } from "../npc/anim";
import { toonSpruceParts, toonTree } from "../world/cartoonWorld";
import { Rng } from "../npc/rng";

const r = new THREE.WebGLRenderer({ antialias: true, canvas: document.getElementById("c") as HTMLCanvasElement, preserveDrawingBuffer: true });
r.setSize(1400, 700);
const s = new THREE.Scene();
s.background = new THREE.Color("#8b9186");
s.add(new THREE.HemisphereLight("#d6d9cc", "#7c8078", 2));
const d = new THREE.DirectionalLight("#ffd9a0", 2.4);
d.position.set(-3, 4, -4);
s.add(d);
const g = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#c3c6ba" }));
s.add(g);
const b = new CharacterBatch(20);
s.add(b.group);
const cam = new THREE.PerspectiveCamera(28, 2, 0.1, 50);
const q = new URLSearchParams(location.search);
b.begin();
const P = () => newPose();
if (q.get("set") === "tree") {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const big = new THREE.Mesh(toonSpruceParts(2.6)[0]!.geo, mat);
  big.position.x = 2.6;
  s.add(big);
  [0, 1, 2, 3].forEach((t) => {
    const pos: number[] = [],
      col: number[] = [];
    toonTree(
      {
        tri(a, b, c, ca, cb = ca, cc = ca) {
          pos.push(...a, ...b, ...c);
          for (const k of [ca, cb, cc]) col.push(k.r, k.g, k.b);
        },
      },
      t,
      q.has("simple"),
    );
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g.scale(1.9, 1.9, 1.9), mat);
    m.position.x = 1 - t * 1.3;
    s.add(m);
  });
} else if (q.get("set") === "crowd") {
  const R = new Rng(Number(q.get("seed") ?? 5));
  for (let i = 0; i < 7; i++) {
    const p = P();
    idlePose(p, i, 5, i);
    b.add(-3 + i, 0, 0, 0.2 * (i % 3) - 0.2, p, makeLook(R, (["ski", "street", "local", "kid"] as const)[i % 4]!), i === 6 ? 1 : 0);
  }
} else if (q.get("set") === "strip") {
  const L = playerLook();
  const put = (x: number, y: number, yaw: number, p: ReturnType<typeof newPose>, stretch: number) => {
    (p as { stretch?: number }).stretch = stretch;
    b.add(x, y, 0, yaw, p, L);
  };
  [0, 1.1, 2.2].forEach((ph, i) => {
    const p = P();
    walkPose(p, ph, 4.5, {} as never);
    put(4.1 - i * 1.15, 0, 1.25, p, 0);
  });
  const j = [
    [0, 0.22, -0.2],
    [0.45, 0, 0.26],
    [0.85, 0, 0.04],
    [0, 0.25, -0.3],
  ];
  j.forEach(([y, c, st], i) => {
    const p = P();
    idlePose(p, 1, 5, 0);
    p.crouch = c!;
    p.hipL = p.hipR = c! * 2.6;
    p.kneeL = p.kneeR = c! * 5.2;
    if (y! > 0.1) {
      p.armOutL = p.armOutR = 1.3;
      p.shL = p.shR = 0.4;
      p.expr = 1;
    }
    put(0.35 - i * 1.3, y! * 0.8, 0.35, p, st!);
  });
} else {
  const L = playerLook();
  const p1 = P();
  idlePose(p1, 1, 5, 0);
  b.add(-2.4, 0, 0, 0.45, p1, L);
  const p2 = P();
  walkPose(p2, 1.2, 3.5, {} as never);
  b.add(-0.9, 0, 0, 0.9, p2, L);
  const p3 = P();
  walkPose(p3, 2.6, 6, {} as never);
  b.add(0.7, 0, 0, 1.3, p3, L);
  const p4 = P();
  skiPose(p4, 0.4, 0.3, 0, 0, 0, 0.3);
  b.add(2.4, 0, 0, 0.6, p4, L);
}
b.end();
const z = Number(q.get("zoom") ?? 1);
cam.position.set(Number(q.get("x") ?? 0), 1.25, -7.2 / z);
cam.lookAt(Number(q.get("x") ?? 0), z > 1.5 ? 1.35 : z < 1 ? 1.15 : 0.95, 0);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.render(s, cam);
document.title = "ready";
