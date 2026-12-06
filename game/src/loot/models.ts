/**
 * (loot) Little procedural meshes for the found things: the new weapons (WeaponModel, through
 * src/player/weaponView.ts weaponModel, so they are held, thrown and lie about like the shovel) and the pocket
 * things as they lie in the snow, plus the sparkle that gives a find away from a few metres. Built in code like
 * every other model; no assets.
 */
import * as THREE from "three";
import type { LootWeaponId, PocketId } from "./defs";
import type { WeaponModel } from "../player/weaponView";

const mats = new Map<string, THREE.Material>();
const mat = (c: string, o?: { opacity?: number; basic?: boolean }): THREE.Material => {
  const k = c + (o?.opacity ?? "") + (o?.basic ? "b" : "");
  let m = mats.get(k);
  if (!m) {
    m = o?.basic
      ? new THREE.MeshBasicMaterial({ color: c })
      : new THREE.MeshLambertMaterial({ color: c, transparent: o?.opacity !== undefined, opacity: o?.opacity ?? 1 });
    mats.set(k, m);
  }
  return m;
};
const mesh = (g: THREE.BufferGeometry, c: string, x = 0, y = 0, z = 0, o?: { opacity?: number; basic?: boolean }): THREE.Mesh => {
  const m = new THREE.Mesh(g, mat(c, o));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
};
const Y = new THREE.Vector3(0, 1, 0);

/** A found weapon (grip at `grip`, pointing along +y). Unknown ids get a plain stick. */
export function lootWeaponModel(id: string): WeaponModel {
  const g = new THREE.Group();
  switch (id as LootWeaponId) {
    case "hockey": {
      g.add(mesh(new THREE.BoxGeometry(0.032, 1.42, 0.022), "#c9a36a", 0, 0.71));
      g.add(mesh(new THREE.BoxGeometry(0.036, 0.22, 0.026), "#1b1b1f", 0, 0.12)); // grip tape
      const blade = mesh(new THREE.BoxGeometry(0.3, 0.075, 0.016), "#1b1b1f", 0.13, 1.44);
      blade.rotation.z = -0.15;
      g.add(blade);
      return { obj: g, grip: new THREE.Vector3(0, 0.1, 0), axis: Y, rest: "flat" }; // (loot) lying down: leaning put the blade in the air
    }
    case "pan": {
      g.add(mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.3, 6), "#2b2b30", 0, 0.15));
      const pan = mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.04, 14), "#26262a", 0, 0.42);
      pan.rotation.x = Math.PI / 2;
      const inner = mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.005, 14), "#3c3c42", 0, 0.42, -0.021);
      inner.rotation.x = Math.PI / 2;
      g.add(pan, inner);
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
    }
    case "pike": {
      const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#6f7f4a", 0, 0.42);
      body.scale.set(0.055, 0.36, 0.035);
      const belly = mesh(new THREE.SphereGeometry(1, 8, 6), "#d9d4b0", 0, 0.42, 0.006);
      belly.scale.set(0.04, 0.3, 0.032);
      const tail = mesh(new THREE.ConeGeometry(0.07, 0.1, 4), "#5d6c3c", 0, 0.05);
      tail.rotation.x = Math.PI;
      tail.scale.z = 0.3;
      const jaw = mesh(new THREE.BoxGeometry(0.05, 0.1, 0.02), "#6f7f4a", 0, 0.8);
      g.add(body, belly, tail, jaw, mesh(new THREE.SphereGeometry(0.009, 6, 4), "#111", 0.03, 0.72, 0.02));
      for (let i = 0; i < 4; i++) g.add(mesh(new THREE.SphereGeometry(0.008, 5, 3), "#e5e0a8", (i % 2 ? 1 : -1) * 0.05, 0.3 + i * 0.09, 0.012));
      return { obj: g, grip: new THREE.Vector3(0, 0.06, 0), axis: Y, rest: "flat" };
    }
    case "log": {
      g.add(mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.52, 9), "#e8e4da", 0, 0.26));
      for (const [y, h] of [
        [0.12, 0.03],
        [0.3, 0.02],
        [0.41, 0.035],
      ])
        g.add(mesh(new THREE.CylinderGeometry(0.073, 0.073, h, 9), "#2b2622", 0, y));
      g.add(mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.006, 9), "#c79a5c", 0, 0.523));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
    }
    case "cone": {
      // held by the tip, the base out
      const c = mesh(new THREE.ConeGeometry(0.14, 0.5, 12, 1, true), "#ff6a13", 0, 0.25);
      c.rotation.x = Math.PI;
      const band = mesh(new THREE.CylinderGeometry(0.068, 0.095, 0.08, 12, 1, true), "#f4f4f4", 0, 0.25);
      band.rotation.x = Math.PI;
      g.add(c, band, mesh(new THREE.BoxGeometry(0.32, 0.025, 0.32), "#ff6a13", 0, 0.51));
      return { obj: g, grip: new THREE.Vector3(0, 0.04, 0), axis: Y, rest: "flat" };
    }
    case "auger": {
      g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 6), "#9aa0a6", 0, 0.62));
      const t = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6), "#1f6fd8", 0, 0.04);
      t.rotation.z = Math.PI / 2;
      g.add(t);
      for (let i = 0; i < 9; i++) {
        const fl = mesh(new THREE.BoxGeometry(0.15, 0.012, 0.05), "#c0c4c8", 0, 0.9 + i * 0.045);
        fl.rotation.y = i * 0.75;
        g.add(fl);
      }
      g.add(mesh(new THREE.CylinderGeometry(0.06, 0.02, 0.06, 8), "#d21a1a", 0, 1.33));
      return { obj: g, grip: new THREE.Vector3(0, 0.04, 0), axis: Y, rest: "flat" }; // (loot) lying down, not cutter-up
    }
    case "mug": {
      g.add(mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.085, 10), "#b8bcc0", 0, 0.05));
      const h = mesh(new THREE.TorusGeometry(0.025, 0.006, 4, 8, Math.PI), "#9aa0a6", 0.045, 0.05);
      h.rotation.z = -Math.PI / 2;
      g.add(h, mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.008, 10), "#5a6a8a", 0, 0.088));
      return { obj: g, grip: new THREE.Vector3(0, 0.04, 0), axis: Y, rest: "flat" };
    }
    case "ice": {
      const c = mesh(new THREE.IcosahedronGeometry(0.09, 0), "#cfe8ff", 0, 0.08, 0, { opacity: 0.85 });
      c.scale.set(1.2, 0.8, 1);
      g.add(c);
      return { obj: g, grip: new THREE.Vector3(0, 0.02, 0), axis: Y, rest: "flat" };
    }
    case "slingshot": {
      g.add(mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.12, 6), "#7a4a22", 0, 0.06));
      for (const sd of [-1, 1]) {
        const arm = mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.1, 6), "#7a4a22", sd * 0.03, 0.16);
        arm.rotation.z = -sd * 0.55;
        g.add(arm);
      }
      g.add(mesh(new THREE.BoxGeometry(0.11, 0.006, 0.006), "#2a2a2a", 0, 0.2));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
    }
    case "pebble":
      g.add(mesh(new THREE.DodecahedronGeometry(0.022, 0), "#8a8580"));
      return { obj: g, grip: new THREE.Vector3(0, 0, 0), axis: Y, rest: "flat" };
    default:
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), "#7a5a3a", 0, 0.4));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "lean" };
  }
}

/** A pocket thing / card pack lying in the snow (bottom at y = 0). */
export function pocketModel(id: PocketId | "cards"): THREE.Group {
  const g = new THREE.Group();
  switch (id) {
    case "thermos": {
      const b = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.28, 10), "#8a9aa6", 0, 0.045);
      b.rotation.z = Math.PI / 2;
      const cap = mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.07, 10), "#c8202a", 0.17, 0.045);
      cap.rotation.z = Math.PI / 2;
      g.add(b, cap);
      break;
    }
    case "sausage": {
      const st = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 5), "#8a6a44", 0, 0.01);
      st.rotation.z = Math.PI / 2;
      const s = mesh(new THREE.CapsuleGeometry(0.022, 0.13, 3, 8), "#9a4a2a", 0.2, 0.025);
      s.rotation.z = Math.PI / 2;
      g.add(st, s);
      break;
    }
    case "pulla": {
      g.add(mesh(new THREE.BoxGeometry(0.14, 0.12, 0.09), "#c8a878", 0, 0.06));
      const bun = mesh(new THREE.SphereGeometry(0.06, 10, 6), "#d99a3e", 0, 0.13);
      bun.scale.y = 0.55;
      g.add(bun);
      break;
    }
    case "headlamp": {
      const strap = mesh(new THREE.TorusGeometry(0.08, 0.012, 4, 16), "#222", 0, 0.012);
      strap.rotation.x = Math.PI / 2;
      g.add(strap, mesh(new THREE.BoxGeometry(0.05, 0.035, 0.03), "#d8d020", 0, 0.03, 0.085));
      g.add(mesh(new THREE.CircleGeometry(0.012, 8), "#fffbe0", 0, 0.03, 0.101, { basic: true }));
      break;
    }
    case "binoculars": {
      for (const sd of [-1, 1]) {
        const t = mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.14, 10), "#1d1f24", sd * 0.04, 0.032);
        t.rotation.x = Math.PI / 2;
        g.add(t);
      }
      g.add(mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), "#2d3038", 0, 0.035));
      break;
    }
    case "firecrackers": {
      for (let i = 0; i < 6; i++) {
        const c = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 6), i % 2 ? "#d21a1a" : "#e8b020", (i - 2.5) * 0.022, 0.01);
        c.rotation.x = Math.PI / 2;
        g.add(c);
      }
      g.add(mesh(new THREE.BoxGeometry(0.14, 0.004, 0.004), "#333", 0, 0.012, 0.045));
      break;
    }
    case "wallet":
      g.add(mesh(new THREE.BoxGeometry(0.11, 0.02, 0.08), "#5a3a22", 0, 0.01));
      g.add(mesh(new THREE.BoxGeometry(0.06, 0.004, 0.04), "#e8e2d0", 0.02, 0.022, 0)); // a card sticking out
      break;
    case "skipass":
      g.add(mesh(new THREE.BoxGeometry(0.085, 0.004, 0.055), "#f4f4f4", 0, 0.003));
      g.add(mesh(new THREE.BoxGeometry(0.085, 0.0045, 0.015), "#1f6fd8", 0, 0.004, -0.02));
      g.add(mesh(new THREE.TorusGeometry(0.05, 0.003, 3, 12), "#d21a1a", 0, 0.003, 0.07).rotateX(Math.PI / 2));
      break;
    case "warmers":
      g.add(mesh(new THREE.BoxGeometry(0.1, 0.016, 0.07), "#f08a10", 0, 0.008));
      g.add(mesh(new THREE.BoxGeometry(0.1, 0.016, 0.07), "#f08a10", 0.02, 0.024, 0.01).rotateY(0.4));
      break;
    case "sled": {
      g.add(mesh(new THREE.BoxGeometry(0.46, 0.03, 0.7), "#d8262a", 0, 0.03));
      const lip = mesh(new THREE.BoxGeometry(0.46, 0.03, 0.16), "#d8262a", 0, 0.08, -0.4);
      lip.rotation.x = 0.7;
      g.add(lip);
      for (const sd of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.07, 0.62), "#b81e22", sd * 0.22, 0.06));
      break;
    }
    case "cards":
      g.add(mesh(new THREE.BoxGeometry(0.07, 0.016, 0.1), "#2bb673", 0, 0.008));
      g.add(mesh(new THREE.BoxGeometry(0.05, 0.017, 0.03), "#f5d21a", 0, 0.009, -0.02));
      break;
  }
  return g;
}

// ---------------------------------------------------------------- sparkle

let sparkTex: THREE.Texture | null = null;
function sparkTexture(): THREE.Texture {
  if (sparkTex) return sparkTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,245,200,0.55)");
  gr.addColorStop(1, "rgba(255,240,200,0)");
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  // a four-point star
  x.fillStyle = "rgba(255,255,255,0.9)";
  x.beginPath();
  x.moveTo(32, 2);
  x.lineTo(35, 29);
  x.lineTo(62, 32);
  x.lineTo(35, 35);
  x.lineTo(32, 62);
  x.lineTo(29, 35);
  x.lineTo(2, 32);
  x.lineTo(29, 29);
  x.closePath();
  x.fill();
  sparkTex = new THREE.CanvasTexture(c);
  return sparkTex;
}

/** A small twinkle (additive sprite); the caller sets scale / opacity each frame. */
export function sparkle(): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: sparkTexture(), color: "#fff6d8", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }),
  );
  s.renderOrder = 4;
  return s;
}

/** A soft round additive disc lying flat (headlamp / flare light on the snow). */
export function glowDisc(color: string): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!;
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,0.9)");
  gr.addColorStop(0.5, "rgba(255,255,255,0.35)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }),
  );
  m.renderOrder = 3;
  m.frustumCulled = false;
  return m;
}
