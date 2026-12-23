import * as THREE from "three";

let beamTex: THREE.Texture | null = null;
export function beamTexture(): THREE.Texture {
  if (beamTex) return beamTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 64; x++) {
      const v = y / 127;
      const spread = 0.25 + 0.75 * (1 - v);
      const u = (Math.abs(x / 63 - 0.5) * 2) / spread;
      const a = Math.max(0, 1 - u * u) * Math.pow(Math.max(0, Math.sin(v * Math.PI)), 0.8) * (0.25 + 0.75 * v);
      const i = (y * 64 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 240;
      img.data[i + 2] = 205;
      img.data[i + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  beamTex = new THREE.CanvasTexture(c);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}
