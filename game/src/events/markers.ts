/**
 * Shared marker list for the trail map (M) and the HUD minimap: happenings (gold stars, pulsing while
 * on), multiplayer hotspots (👥) and "meet here" pings (📍). Filled by EventSystem every frame; the
 * maps only read it through drawEventMarkers().
 */
export interface EvMarker {
  x: number;
  z: number;
  icon: string;
  label: string;
  active: boolean;
  kind: "event" | "hotspot" | "ping" | "quest";
}

export const eventMarkers: EvMarker[] = [];

const TAU = Math.PI * 2;

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    if (i) c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
}

/**
 * Draw all markers. toXY maps world x/z to canvas pixels; px = canvas pixel scale (dpr);
 * labels = draw names next to markers; w/h = canvas size for culling.
 */
export function drawEventMarkers(
  c: CanvasRenderingContext2D,
  toXY: (x: number, z: number) => [number, number],
  px: number,
  labels: boolean,
  w: number,
  h: number,
): void {
  if (!eventMarkers.length) return;
  const t = performance.now() / 1000;
  c.save();
  c.textAlign = "left";
  c.textBaseline = "middle";
  for (const m of eventMarkers) {
    const [x, y] = toXY(m.x, m.z);
    if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
    const pulse = m.active ? 0.5 + 0.5 * Math.sin(t * 5) : 0;
    if (m.active) {
      c.globalAlpha = 0.5 * (1 - pulse);
      c.strokeStyle = m.kind === "ping" ? "#4fe0ff" : m.kind === "hotspot" ? "#ff6be0" : m.kind === "quest" ? "#7dff6a" : "#ffd21a";
      c.lineWidth = 2 * px;
      c.beginPath();
      c.arc(x, y, (7 + pulse * 9) * px, 0, TAU);
      c.stroke();
      c.globalAlpha = 1;
    }
    if (m.kind === "event") {
      star(c, x, y, (m.active ? 7 : 5.5) * px);
      c.fillStyle = m.active ? "#ffd21a" : "rgba(255,210,26,0.75)";
      c.strokeStyle = "#000";
      c.lineWidth = 1.2 * px;
      c.fill();
      c.stroke();
    } else {
      c.font = `${Math.round(13 * px)}px system-ui, sans-serif`;
      c.textAlign = "center";
      c.fillText(m.icon, x, y);
      c.textAlign = "left";
    }
    if (labels) {
      c.font = `600 ${Math.round(11 * px)}px system-ui, sans-serif`;
      const txt = m.kind === "event" ? `${m.icon} ${m.label}` : m.label;
      c.lineWidth = 3 * px;
      c.strokeStyle = "rgba(0,0,0,0.85)";
      c.strokeText(txt, x + 9 * px, y);
      c.fillStyle = m.kind === "event" ? "#ffe680" : "#fff";
      c.fillText(txt, x + 9 * px, y);
    }
  }
  c.restore();
}
