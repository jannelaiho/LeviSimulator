import type * as THREE from "three";
import type { SimState } from "../sim";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { keyLayout, keyText } from "../ui/keyLayout";
import { racePanel } from "../ui/racePanel";
import { stripEmoji } from "../ui/theme";
import { onTouch } from "../ui/touchTexts";
import type { Beacons } from "./beacons";
import { DERBY_LAPS, derbyHeat, derbyNpcS } from "./derbyRun";
import type { KaraokeGame } from "./karaoke";
import { AIR_TRIES, JUDGES, RAMP_H, type AirRun, type Rules } from "./rules";
import { karaokeField, mmToClock, type Happening } from "./schedule";
import { byKicker, ShownFor } from "./shownFor";
import type { Stage } from "./stage";
import type { ArrowTarget } from "./ui";

/** The slope moves the skier off by itself, so the help stays by the clock. */
const AIR_HELP_S = 4;
const titleHtml = (h: string): string => `<div style="font-size:18px;font-weight:700">${h}</div>`;

/** The panel of the contest the player is in, and the mark on the next place to go in it. */
export class ContestHud {
  private raceEl: HTMLDivElement | null = null;
  private raceHtml = "";
  private raceKeys = keyLayout();
  private readonly airResult = new ShownFor(30, 60);
  private readonly karaokeRows = new ShownFor(3, 6);

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly stage: Stage,
    private readonly rules: Rules,
    private readonly karaoke: KaraokeGame,
    private readonly karaokeSpot: { x: number; z: number } | null,
    private readonly beacons: Beacons,
    private readonly targets: ArrowTarget[],
  ) {}

  /** `help`: a phone shows the small print too. */
  private hudPanel(html: string | null, help = false): void {
    if (html === null || this.karaoke.visible) {
      if (this.raceEl) this.raceEl.style.display = "none";
      return;
    }
    this.raceEl ??= racePanel(this.hudRoot);
    this.raceEl.style.display = "";
    this.raceEl.classList.toggle("help", help);
    if (this.raceHtml !== html || this.raceKeys !== keyLayout()) {
      this.raceEl.innerHTML = keyText(onTouch(stripEmoji(html)));
      this.raceHtml = html;
      this.raceKeys = keyLayout();
    }
  }

  slalom(r: { next: number; total: number; t: number; missed: number; started: boolean } | null): void {
    if (!r) return this.hudPanel(null);
    const gate = r.next < r.total ? `Gate <b>${r.next + 1}</b> / ${r.total}` : "<b>FINISH!</b>";
    const html = r.started
      ? `<div style="font-size:20px;font-weight:700">⛷️ ${r.t.toFixed(1)} s${r.missed ? ` <span style="color:#ff7a6a">+${r.missed * 2} s</span>` : ""}</div><div>${gate}</div>`
      : `<div style="font-size:18px;font-weight:700">⛷️ SLALOM: get ready!</div><div>Push off (W) and ski through each gate at the <b>green pillar</b>. Missed gate = +2 s.</div>`;
    this.hudPanel(html);
  }

  contest(s: SimState, cam: THREE.Vector3): void {
    const w = this.stage.world;
    const a = this.rules.airStatus(s);
    const airSeen = this.airSeen(s, a);
    if (a) {
      const K = this.stage.places.kicker;
      const h = this.rules.active(s.time, "bigair");
      let html: string;
      if (a.phase === "ready") {
        const gy = w.heightAt(K.lip[0], K.lip[1]);
        this.beacons.add(K.lip[0], gy + RAMP_H, K.lip[1], "🎿", "quest", cam, true);
        this.targets.push({ key: "race", x: K.lip[0], y: gy, z: K.lip[1], label: "🎿 Kicker", kind: "quest" });
        const kmh = Math.round(Math.hypot(s.player.vx, s.player.vz) * 3.6);
        html = `${titleHtml(`🎿 BIG AIR · jump ${a.tries + 1}/${AIR_TRIES} · ${kmh} km/h`)}<div class="more">Push off (<b>W</b>), straight over the kicker at the <b>green pillar</b>.<br>In the air: let go of W, then hold <b>S</b> backflip · <b>W</b> frontflip · <b>A</b>/<b>D</b> spin</div>`;
      } else if (a.phase === "air") {
        const t = s.player.trick;
        const deg = (v: number) => Math.round((Math.abs(v) * 180) / Math.PI);
        html = `<div style="font-size:24px;font-weight:800;color:#7dff9a">AIR ${a.airT.toFixed(1)} s</div><div>flip ${deg(t?.flip ?? a.flip)}° · spin ${deg(t?.spin ?? a.spin)}°</div>`;
      } else {
        html = airSeen ? this.airResultHtml(a, h) : "";
        if (a.tries < AIR_TRIES) {
          const near = Math.hypot(s.player.x - K.land[0], s.player.z - K.land[1]) < 250 || Math.hypot(s.player.x - K.table[0], s.player.z - K.table[1]) < 30;
          if (!near) {
            const gy = w.heightAt(K.table[0], K.table[1]);
            this.beacons.add(K.table[0], gy, K.table[1], "🎿", "quest", cam, true);
            this.targets.push({ key: "race", x: K.table[0], y: gy, z: K.table[1], label: "🎿 Judges' table", kind: "quest" });
          }
        }
      }
      if (airSeen) return this.hudPanel(html, a.phase === "ready" && a.t < AIR_HELP_S);
    }
    const r = this.rules.sledStatus(s);
    if (r) {
      let html: string;
      if (r.done) {
        html = `${titleHtml(`🏁 ${r.t.toFixed(2)} s${r.place ? ` · place ${r.place}/${r.of ?? 4}` : ""}`)}<div>${!r.place ? "The herder looks at the watch…" : r.place === 1 ? "Heat winner! Your reindeer demands lichen." : "Your reindeer is proud of you anyway. Probably."}</div>`;
      } else if (r.wait > 0) {
        html = `${titleHtml(`🛷 REINDEER DERBY · heat starts in ${Math.ceil(r.wait)} s`)}<div><b>W</b> = "Hyvä poro!" (faster, tires it) · <b>S</b> = brake · <b>A</b>/<b>D</b> = steer<br>${r.laps} laps through the <b>green pillars</b>. It's ice, steer early!</div>`;
      } else {
        const c = this.rules.derbyCp(r.next);
        const gy = w.heightAt(c[0], c[1]);
        const last = r.next === r.laps * r.cps - 1;
        this.beacons.add(c[0], gy, c[1], last ? "🏁" : "🚩", "quest", cam, true);
        this.targets.push({ key: "race", x: c[0], y: gy, z: c[1], label: last ? "🏁 FINISH" : `🚩 Marker ${(r.next % r.cps) + 1}/${r.cps}`, kind: "quest" });
        const lap = this.stage.places.derby.loop.total;
        const me = (r.next / r.cps) * lap;
        const pos = 1 + derbyHeat(r.heat, lap).filter((n) => derbyNpcS(n, r.t, lap * DERBY_LAPS) > me + 2).length + this.rules.friendsAhead(r.heat);
        const sp = Math.round(Math.hypot(r.vx, r.vz) * 3.6);
        const bar = `<span style="display:inline-block;width:120px;height:8px;border-radius:4px;background:#333;vertical-align:middle"><span style="display:block;height:8px;border-radius:4px;width:${Math.round(r.stam * 1.2)}px;background:${r.stam > 30 ? "#7dff6a" : "#ff6a4a"}"></span></span>`;
        html = `<div style="font-size:20px;font-weight:700">🛷 ${r.t.toFixed(1)} s · P${pos}/${4 + this.rules.friendsIn(r.heat)}${r.missed ? ` <span style="color:#ff7a6a">+${r.missed * 3} s</span>` : ""}</div><div>Lap <b>${r.lap}</b>/${r.laps} · marker ${(r.next % r.cps) + 1}/${r.cps} · ${sp} km/h</div><div>Reindeer stamina ${bar}${r.stop > 0 ? ' <b style="color:#ff7a6a">eating lichen…</b>' : ""}</div>`;
      }
      return this.hudPanel(html);
    }
    const kh = this.rules.karaokeHere(s);
    const stageAway = s.interior && this.karaokeSpot ? Math.hypot(s.interior.x - this.karaokeSpot.x, s.interior.z - this.karaokeSpot.z) : Infinity;
    const karaokeSeen = this.karaokeRows.shows(this.stage.time, kh && !this.karaoke.visible ? kh.id : null, stageAway);
    if (kh && this.stage.places.karaoke && karaokeSeen) {
      const hs = (s as SimState & { happenings?: { kara?: { id: string; best: number } | null } }).happenings?.kara;
      const best = hs && hs.id === kh.id && hs.best > 0 ? hs.best : 0;
      const rows = [...karaokeField(kh).map((f) => ({ n: f.name, v: f.score, me: false })), ...(best ? [{ n: "YOU", v: best, me: true }] : [])]
        .sort((x, y) => y.v - x.v)
        .slice(0, 4);
      return this.hudPanel(
        `${titleHtml(`🎤 KARAOKE NIGHT at ${this.stage.places.karaoke.name}`)}<div>Press <b>E</b> at the <b>KARAOKE</b> sign on the stage to sing.</div><div class="more" style="margin-top:4px;font-size:13px">${rows.map((r, i) => `<span style="${r.me ? "color:#7dff9a;font-weight:700" : ""}">${i + 1}. ${r.n} ${r.v}</span>`).join(" · ")}</div>`,
      );
    }
    this.hudPanel(null);
  }

  private airResultHtml(a: AirRun, h: Happening | null): string {
    const L = a.last;
    let html = L
      ? `${titleHtml(`${L.landed ? "🎿" : "💥"} ${L.name} · ${L.air.toFixed(1)} s air`)}<div>${JUDGES.map((j, i) => `${j} <b>${L.judges[i].toFixed(1)}</b>`).join(" · ")}<br>= <b style="font-size:18px">${L.total.toFixed(1)}</b> / 30</div>`
      : titleHtml("🎿 BIG AIR");
    if (h) {
      const rows = [
        ...this.rules.bigairScores(h).map((f) => ({ n: escapeHtml(f.name), v: f.score, me: false })),
        ...(a.best > 0 ? [{ n: "YOU", v: a.best, me: true }] : []),
      ]
        .sort((x, y) => y.v - x.v)
        .slice(0, 5);
      html += `<div class="more" style="margin-top:4px;font-size:13px">${rows.map((r, i) => `<span style="${r.me ? "color:#7dff9a;font-weight:700" : ""}">${i + 1}. ${r.n} ${r.v.toFixed(1)}</span>`).join(" · ")}</div>`;
    }
    const left = AIR_TRIES - a.tries;
    if (left > 0)
      html += `<div${L ? ' class="more"' : ""} style="margin-top:4px"><b>E</b> at the landing or the judges' table: tow back up (${left} jump${left > 1 ? "s" : ""} left)</div>`;
    else if (h) html += `<div class="more" style="margin-top:4px">No jumps left · final results at ${mmToClock(h.end)}</div>`;
    return html;
  }

  private airSeen(s: SimState, a: AirRun | null): boolean {
    const p = s.player;
    const { land, table } = this.stage.places.kicker;
    const about = byKicker(s, this.stage.places.kicker);
    const away = about ? Math.min(Math.hypot(p.x - land[0], p.z - land[1]), Math.hypot(p.x - table[0], p.z - table[1])) : Infinity;
    const fresh = this.airResult.shows(this.stage.time, a?.phase === "result" ? a.tries : null, away);
    return !!a && about && (a.phase !== "result" || fresh);
  }

  markGate(race: { next: number; total: number } | null, cam: THREE.Vector3): void {
    if (!race) return;
    const w = this.stage.world;
    const sl = this.stage.places.slalom;
    const g = race.next < sl.gates.length ? sl.gates[race.next] : null;
    const side = race.next % 2 ? 1 : -1;
    const tx = g ? g.x + g.ox * side * 0.5 : sl.finish[0];
    const tz = g ? g.z + g.oz * side * 0.5 : sl.finish[1];
    const gy = w.heightAt(tx, tz);
    this.beacons.add(tx, gy, tz, g ? "🚩" : "🏁", "quest", cam, true);
    this.targets.push({ key: "race", x: tx, y: gy, z: tz, label: g ? `🚩 Gate ${race.next + 1}/${race.total}` : "🏁 FINISH", kind: "quest" });
  }
}
