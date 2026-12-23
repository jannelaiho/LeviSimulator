import { mmToClock } from "./schedule";

export interface EvMarker {
  x: number;
  z: number;
  icon: string;
  label: string;
  active: boolean;
  kind: "event" | "hotspot" | "ping" | "quest";
  /** going on now and told to the player: the map names it at every zoom */
  news?: boolean;
}

export const eventMarkers: EvMarker[] = [];

/** The named marks of what is going on now, one object for each, reused from frame to frame. */
export class NewsMarks {
  private readonly marks = new Map<string, { title: string; end: number | undefined; mark: EvMarker }>();

  at(key: string, kind: EvMarker["kind"], icon: string, title: string, x: number, z: number, end?: number): EvMarker {
    let m = this.marks.get(key);
    if (!m) {
      m = { title: "", end: undefined, mark: { x, z, icon, label: "", active: true, kind, news: true } };
      this.marks.set(key, m);
    }
    if (m.title !== title || m.end !== end) {
      m.title = title;
      m.end = end;
      m.mark.label = end === undefined ? title : `${title} · until ${mmToClock(end)}`;
    }
    m.mark.icon = icon;
    m.mark.x = x;
    m.mark.z = z;
    return m.mark;
  }
}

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
