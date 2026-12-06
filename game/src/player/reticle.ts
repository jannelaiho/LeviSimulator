/**
 * (shoot) The gun reticle (src/player/guns.ts): the only thing on screen while a gun is drawn besides the existing ammo
 * plate. Four ticks whose gap is the shot's real spread projected through the camera's field of view (wide from the hip,
 * tight aimed, blooming while you move), a centre dot, and states:
 *  - muzzle blocked: a small orange ring with a slash where the bullet would really stop (a trunk, a wall, a bank)
 *  - out of range: dashed and faded (the point under the reticle is past the gun's reach)
 *  - working the bolt / reloading: a ring that fills
 *  - hit: four yellow ticks for 0.2 s; down / kill: bigger red ticks for 0.5 s
 *  - scope (rifle, wheel up while aimed): a black ring round a thin cross-hair instead of the ticks
 * No legality hint: it never says whether a target may be shot.
 */
const NS = "http://www.w3.org/2000/svg";

export interface ReticleView {
  /** a gun is drawn */
  on: boolean;
  /** 0..1 shouldered */
  aim: number;
  /** half-gap of the ticks (px) */
  gap: number;
  dashed: boolean;
  /** -1 = no ring, else 0..1 filled */
  ring: number;
  /** where the bullet would stop instead (px from the screen centre), or null */
  blocked: { x: number; y: number } | null;
  /** 0..1 the scope is up */
  scope: number;
  /** the gun is lowered (the muzzle against a wall) */
  lowered: boolean;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent?.append(e);
  return e;
}

export class Reticle {
  private root: HTMLDivElement;
  private ticks: SVGLineElement[] = [];
  private tickG: SVGGElement;
  private dot: SVGCircleElement;
  private ringBg: SVGCircleElement;
  private ringArc: SVGPathElement;
  private blockG: SVGGElement;
  private hitG: SVGGElement;
  private hitL: SVGLineElement[] = [];
  private scopeEl: HTMLDivElement;
  private hitT = 0;
  private hitDur = 0;
  private hitKill = false;
  private last = "";

  constructor(parent: HTMLElement) {
    const st = document.createElement("style");
    st.textContent = `.gun-ret{position:fixed;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:30;opacity:0;transition:opacity .12s}
.gun-ret svg{position:absolute;left:-200px;top:-200px;width:400px;height:400px;overflow:visible;filter:drop-shadow(0 0 1.2px rgba(0,0,0,.85))}
.gun-scope{position:fixed;inset:0;pointer-events:none;z-index:29;opacity:0;display:none}
.gun-scope:before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 0 calc(min(46vh,46vw) - 2px),#000 min(46vh,46vw))}
.gun-scope i{position:absolute;background:#000}
.gun-scope .h{left:0;right:0;top:50%;height:1.5px;margin-top:-.75px}
.gun-scope .v{top:0;bottom:0;left:50%;width:1.5px;margin-left:-.75px}
.gun-scope .hl,.gun-scope .hr{top:50%;height:5px;margin-top:-2.5px;width:calc(50vw - min(18vh,18vw))}
.gun-scope .hl{left:0}.gun-scope .hr{right:0}
.gun-scope .vb{left:50%;width:5px;margin-left:-2.5px;top:calc(50% + min(18vh,18vw));bottom:0}`;
    document.head.append(st);
    this.root = document.createElement("div");
    this.root.className = "gun-ret gun-cross";
    const svg = el("svg", { viewBox: "-200 -200 400 400" });
    this.root.append(svg);
    this.tickG = el("g", { stroke: "#fff", "stroke-width": 2.5, "stroke-linecap": "butt" }, svg);
    for (let i = 0; i < 4; i++) this.ticks.push(el("line", {}, this.tickG));
    this.dot = el("circle", { r: 1.8, fill: "#fff" }, svg);
    this.ringBg = el("circle", { r: 20, fill: "none", stroke: "#fff", "stroke-opacity": 0.25, "stroke-width": 3 }, svg);
    this.ringArc = el("path", { fill: "none", stroke: "#ffd24a", "stroke-width": 3 }, svg);
    this.blockG = el("g", { stroke: "#ff9a3a", "stroke-width": 2.5, fill: "none" }, svg);
    el("circle", { r: 6 }, this.blockG);
    el("line", { x1: -4.2, y1: -4.2, x2: 4.2, y2: 4.2 }, this.blockG);
    this.hitG = el("g", { "stroke-linecap": "round" }, svg);
    for (let i = 0; i < 4; i++) this.hitL.push(el("line", {}, this.hitG));
    this.scopeEl = document.createElement("div");
    this.scopeEl.className = "gun-scope";
    for (const c of ["h", "v", "hl", "hr", "vb"]) {
      const i = document.createElement("i");
      i.className = c;
      this.scopeEl.append(i);
    }
    parent.append(this.scopeEl, this.root);
  }

  /** A hit (0.2 s) or a knock-down / kill (0.5 s), shown at the reticle. */
  hit(kill: boolean): void {
    if (this.hitT > 0 && this.hitKill && !kill) return; // a kill tick is not cut short by a plain hit
    this.hitKill = kill;
    this.hitDur = this.hitT = kill ? 0.5 : 0.2;
  }

  /** Upgrade the tick still showing to a kill (the knock-down is known a moment later). */
  killed(): void {
    if (this.hitKill) return;
    this.hitKill = true;
    this.hitDur = this.hitT = 0.5;
  }

  update(v: ReticleView, dt: number): void {
    this.hitT = Math.max(0, this.hitT - dt);
    const scoped = v.scope > 0.5;
    this.scopeEl.style.display = v.on && v.scope > 0.01 ? "block" : "none";
    if (v.on && v.scope > 0.01) this.scopeEl.style.opacity = String(Math.min(1, v.scope * 1.4));
    const op = !v.on ? 0 : scoped ? (this.hitT > 0 || v.ring >= 0 || v.blocked ? 1 : 0) : v.dashed ? 0.35 : v.lowered ? 0.3 : 0.7 + 0.3 * v.aim;
    const g = Math.max(3, Math.min(120, v.gap));
    const len = 9;
    const key = `${op.toFixed(2)}|${g.toFixed(1)}|${v.dashed ? 1 : 0}|${v.ring >= 0 ? v.ring.toFixed(2) : "-"}|${v.blocked ? `${v.blocked.x.toFixed(0)},${v.blocked.y.toFixed(0)}` : "-"}|${this.hitT > 0 ? `${this.hitKill ? "k" : "h"}${this.hitT.toFixed(2)}` : "-"}|${scoped ? 1 : 0}|${v.aim > 0.5 ? 1 : 0}`;
    if (key === this.last) return;
    this.last = key;
    this.root.style.opacity = String(op);
    // ticks (hidden in the scope: its own cross-hair)
    this.tickG.style.display = scoped ? "none" : "";
    const [t, b, l, r] = this.ticks;
    t.setAttribute("x1", "0"), t.setAttribute("x2", "0"), t.setAttribute("y1", String(-g - len)), t.setAttribute("y2", String(-g));
    b.setAttribute("x1", "0"), b.setAttribute("x2", "0"), b.setAttribute("y1", String(g)), b.setAttribute("y2", String(g + len));
    l.setAttribute("y1", "0"), l.setAttribute("y2", "0"), l.setAttribute("x1", String(-g - len)), l.setAttribute("x2", String(-g));
    r.setAttribute("y1", "0"), r.setAttribute("y2", "0"), r.setAttribute("x1", String(g)), r.setAttribute("x2", String(g + len));
    this.tickG.setAttribute("stroke-dasharray", v.dashed ? "3 3" : "none");
    this.tickG.setAttribute("stroke-width", v.dashed ? "2" : "2.5");
    this.dot.style.display = scoped ? "none" : "";
    this.dot.setAttribute("fill", v.aim > 0.5 && !v.dashed ? "#ff5a3a" : "#fff");
    // bolt / reload ring
    const ringOn = v.ring >= 0;
    this.ringBg.style.display = this.ringArc.style.display = ringOn ? "" : "none";
    if (ringOn) {
      const R = Math.max(20, g + len + 6);
      this.ringBg.setAttribute("r", String(R));
      const a = Math.min(0.9999, Math.max(0, v.ring)) * Math.PI * 2;
      const x = Math.sin(a) * R,
        y = -Math.cos(a) * R;
      this.ringArc.setAttribute("d", v.ring <= 0 ? "" : `M0 ${-R} A${R} ${R} 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    // where the bullet would really stop
    this.blockG.style.display = v.blocked ? "" : "none";
    if (v.blocked) {
      const bx = Math.max(-190, Math.min(190, v.blocked.x)),
        by = Math.max(-190, Math.min(190, v.blocked.y));
      this.blockG.setAttribute("transform", `translate(${bx.toFixed(1)} ${by.toFixed(1)})`);
    }
    // hit / kill ticks
    this.hitG.style.display = this.hitT > 0 ? "" : "none";
    if (this.hitT > 0) {
      const k = this.hitKill;
      const r0 = Math.max(12, g + 3),
        r1 = r0 + (k ? 10 : 8);
      this.hitG.setAttribute("stroke", k ? "#ff5a3a" : "#ffd24a");
      this.hitG.setAttribute("stroke-width", k ? "3.5" : "3");
      this.hitG.setAttribute("opacity", String(Math.min(1, (this.hitT / this.hitDur) * 3)));
      const d = Math.SQRT1_2;
      [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].forEach(([sx, sy], i) => {
        const L = this.hitL[i];
        L.setAttribute("x1", String(sx * r0 * d)), L.setAttribute("y1", String(sy * r0 * d));
        L.setAttribute("x2", String(sx * r1 * d)), L.setAttribute("y2", String(sy * r1 * d));
      });
    }
  }
}
