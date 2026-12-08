/**
 * (xc) Cross-country skiing glue (render side): feeds the avatar its XC technique / phase, the NPC XC skiers
 * (src/npc/xcSkiers.ts), the course + kota E actions, and a small HUD while on XC skis: technique, a rhythm cue
 * (a bar that fills towards the ideal moment for the next kick; flashes green on a good one, red on a mash),
 * stamina, cold / glide, and the course timer with Pappa's gap. Nothing here runs when XC_ENABLED is false.
 */
import type { PisteData, World } from "../types";
import type { Command, SimState } from "../sim";
import { onXc } from "../sim/xc";
import { fmtTime, KOTA_PRICE, pappaAt, glideMu, XT } from "../sim/xc";
import { tempC } from "../sim/pee";
import { xcNet, type XcNet, type XcHit } from "../sim/xcTrack";
import { PRIORITY, registerAction } from "./actions";
import type { Avatar } from "./avatar";
import type { NpcSystem } from "../npc";
import { XcSkiers } from "../npc/xcSkiers";
import { setGroomedHook } from "../fx/snowDepth";

const TECH_NAME = ["Gliding", "Diagonal stride", "Double-pole", "V-skate", "Herringbone", "Tuck", "Snowplough", "Deep snow"];
const IDEAL = [0.8, 0.72, 1.05, 0.82, 0.5, 1, 1, 0.75];

export interface XcGlueOpts {
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  getState: () => SimState;
  hudRoot: HTMLElement;
}

const CSS = `
.xc-hud{position:absolute;left:50%;bottom:134px;transform:translateX(-50%);display:none;gap:10px;align-items:center;
 background:rgba(17,22,28,.72);color:#eef3f8;padding:6px 12px;border-radius:3px;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
.xc-hud.on{display:flex}
.xc-hud .t{min-width:96px;color:#ffc400}
.xc-hud .bar{position:relative;width:90px;height:8px;background:rgba(255,255,255,.15);border-radius:4px;overflow:hidden}
.xc-hud .bar i{position:absolute;left:0;top:0;bottom:0;background:#7cc4ff;border-radius:4px}
.xc-hud .rh i{background:#9aa6bd}
.xc-hud .rh b{position:absolute;top:-2px;bottom:-2px;width:2px;background:#ffc400}
.xc-hud .rh.good i{background:#38d27a}.xc-hud .rh.bad i{background:#ff5a4a}
.xc-hud .st i{background:#38d27a}.xc-hud .st.low i{background:#ff9a2a}
.xc-hud .tm{color:#fff;min-width:60px;text-align:right}
.xc-hud .sm{opacity:.75;font-weight:500}
html.phone .xc-hud{bottom:150px;zoom:.85}
`;

export class XcGlue {
  readonly skiers: XcSkiers;
  private net: XcNet;
  private el: HTMLDivElement;
  private f: { t: HTMLElement; rh: HTMLElement; rhI: HTMLElement; st: HTMLElement; stI: HTMLElement; tm: HTMLElement; sm: HTMLElement };
  private hudT = 0;
  private P = { x: 0, z: 0, tx: 0, tz: 0 };

  constructor(private o: XcGlueOpts) {
    this.net = xcNet(o.world.features);
    this.skiers = new XcSkiers(o.world);
    o.npcs.setXcPlayerCollision(this.skiers);
    o.npcs.extras.push(this.skiers.update);
    const st = document.createElement("style");
    st.textContent = CSS;
    document.head.append(st);
    this.el = document.createElement("div");
    this.el.className = "xc-hud";
    this.el.innerHTML = `<span class="t"></span><span class="bar rh"><i></i><b style="left:72%"></b></span><span class="bar st"><i></i></span><span class="sm"></span><span class="tm"></span>`;
    o.hudRoot.prepend(this.el); // first child: the map / menu overlays paint over it
    const q = (s: string) => this.el.querySelector<HTMLElement>(s)!;
    this.f = { t: q(".t"), rh: q(".rh"), rhI: q(".rh i"), st: q(".st"), stI: q(".st i"), tm: q(".tm"), sm: q(".sm") };
    this.actions();
    // the groomed corridors are packed snow: no boots-in-powder sink / deep-snow gait on them
    const H = this.hit;
    setGroomedHook((x, z) => (this.net.at(x, z, H, 0) && H.lane > 0 ? 1 : 0));
  }
  private hit = {} as XcHit;

  private nearStart(s: SimState, r = 14): boolean {
    const c = this.net.course;
    return !!c && Math.hypot(s.player.x - c.start.x, s.player.z - c.start.z) < r;
  }

  private actions(): void {
    const len = this.net.course ? `${((2 * this.net.course.out) / 1000).toFixed(1)} km` : "";
    registerAction({
      id: "xc:course",
      priority: PRIORITY.event - 5,
      label: (s) => (this.nearStart(s) && !s.xc?.race ? (onXc(s) ? `Start the ${len} time trial` : "Latu time trial: put XC skis on first") : null),
      holdLabel: (s) => (this.nearStart(s) && !s.xc?.race && onXc(s) ? "Race Pappa Pertti (82)" : null),
      at: () => {
        // (prompt2) competing targets: the start line (a kota seat you face wins)
        const c = this.net.course;
        return c ? { x: c.start.x, z: c.start.z, r: 1.5 } : null;
      },
      run: (s, cmds: Command[]) => {
        if (!onXc(s)) return false;
        cmds.push({ type: "xc", cmd: { op: "start" } });
      },
      hold: (s, cmds: Command[]) => {
        if (onXc(s)) cmds.push({ type: "xc", cmd: { op: "start", pappa: true } });
      },
    });
    registerAction({
      id: "xc:kota",
      priority: PRIORITY.event - 6,
      label: (s) => {
        const k = this.net.kota;
        if (!k || s.player.mode === "drive" || s.player.mode === "inside") return null;
        return Math.hypot(s.player.x - k.x, s.player.z - k.z) < 7 ? `Hot blueberry juice by the fire (€${KOTA_PRICE})` : null;
      },
      at: () => {
        // (prompt2) the fire
        const k = this.net.kota;
        return k ? { x: k.x, z: k.z, r: 1 } : null;
      },
      run: (_s, cmds: Command[]) => {
        cmds.push({ type: "xc", cmd: { op: "drink" } });
      },
    });
  }

  /** Once per frame after the sim step (before avatar.update). */
  update(dt: number): void {
    const s = this.o.getState();
    const p = s.player;
    const on = onXc(s);
    const x = s.xc;
    this.o.avatar.xc = on && x ? { tech: x.tech, phase: x.phase, sink: x.sink, tired: x.stam < 40 ? (40 - x.stam) / 40 : 0 } : null;
    // NPC skiers: who's on the trail, and the race
    const sp = this.skiers.player;
    sp.x = p.x;
    sp.z = p.z;
    sp.v = p.speed;
    sp.solid = !s.interior && (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed");
    const r = x?.race;
    const c = this.net.course;
    const rv = this.skiers.race;
    rv.pappa = !!r?.pappa;
    if (r && c) {
      rv.pappaD = pappaAt(r.t, 2 * c.out);
      rv.playerD = this.progress(s);
    } else rv.pappaD = -1;

    // HUD (DOM writes ~12 Hz)
    this.hudT -= dt;
    const show = on || !!r;
    if (this.el.classList.contains("on") !== show) this.el.classList.toggle("on", show);
    if (!show || this.hudT > 0 || !x) return;
    this.hudT = 0.08;
    const f = this.f;
    setText(f.t, TECH_NAME[x.tech] ?? "");
    // rhythm cue: fill = time since the last stroke vs the ideal interval (the marker at 72% is "now")
    const pole = x.tech === XT.dpole;
    const since = pole ? x.sincePole : x.sinceKick;
    const ideal = IDEAL[x.tech] ?? 0.8;
    const fill = Math.min(1, since / (ideal / 0.72));
    f.rhI.style.width = `${Math.round(fill * 100)}%`;
    f.rh.classList.toggle("good", x.flash > 0.5);
    f.rh.classList.toggle("bad", x.flash < -0.5);
    f.stI.style.width = `${Math.round(x.stam)}%`;
    f.st.classList.toggle("low", x.stam < 30);
    const T = tempC(s);
    const slow = glideMu(T) > 0.04 ? (T > -5 ? " · sticky snow" : " · slow, dry cold snow") : "";
    const cold = x.chill > 0.35 ? " · 🥶 cold" : x.sweat > 0.4 ? " · 💦 sweaty" : "";
    setText(f.sm, `${T} °C${slow}${cold}${x.flow > 0.8 ? " · in rhythm" : ""}`);
    let tm = "";
    if (r && c) {
      tm = fmtTime(r.t);
      if (r.pappa) {
        const gap = rv.pappaD - rv.playerD;
        tm += gap > 0 ? ` · Pappa +${Math.round(gap)} m` : ` · Pappa −${Math.round(-gap)} m`;
      }
    } else if (x.last) tm = `${fmtTime(x.last.t)}${x.last.pb ? " PB" : ""}`;
    else if (x.pb !== undefined) tm = `PB ${fmtTime(x.pb)}`;
    setText(f.tm, tm);
  }

  private pd: PisteData = { id: "xc", name: "", type: "nordic", difficulty: "unknown", area: false, points: [] };
  private pdT = -1;
  /** HUD piste readout while on an XC trail (instead of "Off-piste"): null = not on a groomed corridor */
  trailPiste(s: SimState): PisteData | null {
    const H = this.hit;
    if (s.player.mode !== "ski" || !this.net.at(s.player.x, s.player.z, H, 0) || H.lane === 0) return null;
    if (this.pdT !== H.trail) {
      this.pdT = H.trail;
      const t = this.net.trails[H.trail];
      const c = this.net.course;
      this.pd.name =
        c && c.trail === H.trail
          ? `Latu · ${t.name || "lit trail"} (${((2 * c.out) / 1000).toFixed(1)} km course)`
          : `Latu${t.name ? ` · ${t.name}` : " (XC trail)"}`;
    }
    return this.pd;
  }

  /** player's course distance estimate: gates passed + distance along towards the next gate */
  private progress(s: SimState): number {
    const c = this.net.course;
    const r = s.xc?.race;
    if (!c || !r) return 0;
    const next = Math.min(r.next, c.gates.length - 1);
    const prev = next > 0 ? c.gates[next - 1] : 0;
    const g = c.gates[next];
    this.net.coursePoint(g, this.P);
    const d = Math.hypot(s.player.x - this.P.x, s.player.z - this.P.z);
    return Math.max(prev, g - d);
  }
}

function setText(el: HTMLElement, t: string): void {
  if (el.textContent !== t) el.textContent = t;
}
