/**
 * Karaoke night mini-game (UI side): a 4-lane rhythm game on a canvas overlay. Notes fall onto the hit
 * line on the beat; press ← ↓ ↑ → (or D F J K) as they land. A tiny Web Audio backing track (kick, hat,
 * bass, chord stabs) plays on the UI bus and every hit "sings" a note, every miss squeaks.
 *
 * Plain timing from the audio clock (falls back to performance.now when audio is off). While a song
 * runs the overlay swallows the lane keys + WASD (capture listener), so the singer stays on stage.
 * The result goes back through a callback; EventSystem applies it to SimState in its tick().
 */
import { audio } from "../audio";
import { hash01 } from "../npc/rng";
import { makeLayout } from "../interiors/layout";
import type { VenueData, World } from "../types";
import type { Song } from "./schedule";

export interface KaraokeResult {
  score: number;
  acc: number;
  combo: number;
  song: string;
  quit: boolean;
}

interface Note {
  t: number;
  lane: number;
  line: number;
  word: number;
  hit: 0 | 1 | 2 | 3 | -1; // 0 = pending, 1 ok, 2 good, 3 perfect, -1 miss
}

const LANE_KEYS: Record<string, number> = { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3, KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 };
const SWALLOW = new Set([
  "ArrowLeft",
  "ArrowDown",
  "ArrowUp",
  "ArrowRight",
  "KeyD",
  "KeyF",
  "KeyJ",
  "KeyK",
  "KeyW",
  "KeyA",
  "KeyS",
  "Space",
  "KeyE",
  "KeyQ",
  "Escape",
]);
const LANE_COL = ["#ff4fa3", "#4fd8ff", "#7dff6a", "#ffd21a"];
const LANE_GLYPH = ["←", "↓", "↑", "→"];
const BEATS_PER_LINE = 8;
const COUNT_IN = 4;
const WIN = 0.17;
const FALL = 1.6; // seconds a note is visible before it lands

const CROWD = [
  { at: 0, face: "😴", line: "The crowd is waiting to be impressed." },
  { at: 0.35, face: "😬", line: "Somebody near the door is filming. Not in a good way." },
  { at: 0.55, face: "🙂", line: "Polite swaying. A lonkero is raised." },
  { at: 0.72, face: "😃", line: "They're clapping on the beat! (Mostly on 1 and 3. They're Finnish.)" },
  { at: 0.88, face: "🤩", line: "The whole bar is singing along! A ski instructor is crying." },
];

const CSS = `
.kar{position:absolute;left:50%;top:50%;transform:translate(-50%,-52%);width:520px;padding:12px 16px 14px;text-align:center;display:none;z-index:6;pointer-events:none;font-family:var(--f-body);border-top:6px solid #ff5ad8}
.kar.show{display:block}
.kar h3{margin:0;padding-top:3px;font:700 26px/1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;color:var(--paper)}
.kar .by{font:600 12px/1.2 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:3px 0 8px}
.kar canvas{display:block;margin:4px auto 6px;background:#14101c}
.kar .ly{font-size:19px;font-weight:700;min-height:26px;color:var(--paper)}
.kar .ly .on{color:#ff8fd0}
.kar .ly2{font-size:13px;color:var(--muted);min-height:18px}
.kar .row{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-top:6px}
.kar .row b{color:var(--sign)}
.kar .crowd{font-size:12px;color:var(--sign);min-height:16px;margin-top:4px}
.kar .help{font:600 12px/1.3 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-top:8px}
.kar .help b{color:var(--paper)}
.kar table{margin:6px auto 0;font-size:13px;border-collapse:collapse}
.kar td{padding:2px 8px;text-align:left;border-bottom:1px solid var(--rule)}
.kar tr.me td{color:var(--good);font-weight:700}
`;

/** Where the karaoke point (mic) is in the bar's interior (local coords), from the same deterministic layout. */
export function karaokeStage(world: World, v: VenueData): { x: number; z: number; r: number } | null {
  const b = world.features.buildings.find((q) => q.venueId === v.id);
  let area = 0;
  if (b) {
    const pts = b.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i],
        q = pts[(i + 1) % pts.length];
      area += p[0] * q[1] - q[0] * p[1];
    }
    area = Math.abs(area) / 2;
  }
  const lay = makeLayout({ id: v.id, kind: v.kind as never, name: v.name, area, own: /your hotel/i.test(v.name) });
  const pt = lay.points.find((p) => p.kind === "stage");
  return pt ? { x: pt.x, z: pt.z, r: pt.r } : null;
}

export class KaraokeGame {
  private el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private titleEl: HTMLElement;
  private byEl: HTMLElement;
  private lyEl: HTMLElement;
  private ly2El: HTMLElement;
  private scoreEl: HTMLElement;
  private crowdEl: HTMLElement;
  private helpEl: HTMLElement;
  private boardEl: HTMLElement;
  private notes: Note[] = [];
  private song: Song | null = null;
  private t0 = 0;
  private beat = 0.5;
  private len = 0;
  private pts = 0;
  private combo = 0;
  private maxCombo = 0;
  private hits = 0;
  private flash: { lane: number; q: number; at: number }[] = [];
  private judgeTxt = "";
  private judgeAt = -9;
  private nodes: AudioScheduledSourceNode[] = [];
  private onDone: ((r: KaraokeResult) => void) | null = null;
  private crowdIdx = -1;
  private missRow = 0;
  private closeAt = 0;
  private lastLy = "";
  /** song running (keys captured) */
  active = false;
  /** overlay visible (song or the result board) */
  get visible(): boolean {
    return this.el.classList.contains("show");
  }

  constructor(parent: HTMLElement) {
    if (!document.getElementById("kar-css")) {
      const st = document.createElement("style");
      st.id = "kar-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    const el = (this.el = document.createElement("div"));
    el.className = "panel kar";
    el.innerHTML = `<h3></h3><div class="by"></div><canvas width="480" height="250"></canvas><div class="ly"></div><div class="ly2"></div><div class="row"><span class="sc"></span><span class="cf"></span></div><div class="crowd"></div><div class="board"></div><div class="help"></div>`;
    this.titleEl = el.querySelector("h3")!;
    this.byEl = el.querySelector(".by")!;
    this.cv = el.querySelector("canvas")!;
    this.g = this.cv.getContext("2d")!;
    this.lyEl = el.querySelector(".ly")!;
    this.ly2El = el.querySelector(".ly2")!;
    this.scoreEl = el.querySelector(".sc")!;
    this.crowdEl = el.querySelector(".crowd")!;
    this.helpEl = el.querySelector(".help")!;
    this.boardEl = el.querySelector(".board")!;
    parent.append(el);
    window.addEventListener("keydown", this.onKey, true);
  }

  private now(): number {
    const c = audio.e?.ctx;
    return c && c.state === "running" ? c.currentTime : performance.now() / 1000;
  }

  /** Start a song; seed varies the note chart. */
  start(song: Song, seed: number, onDone: (r: KaraokeResult) => void): void {
    this.stopAudio();
    this.song = song;
    this.onDone = onDone;
    this.beat = 60 / song.bpm;
    this.notes = [];
    song.lyrics.forEach((line, li) => {
      const words = line.split(" ");
      // one note per word, spread over the line's 8 beats (half beats when the line is wordy)
      const n = words.length;
      const step = Math.max(0.5, Math.min(1, (BEATS_PER_LINE - 1) / n));
      let prev = -1;
      for (let w = 0; w < n; w++) {
        let lane = Math.floor(hash01(seed, li * 31 + w, 7) * 4);
        if (lane === prev && hash01(seed, li * 31 + w, 8) < 0.6) lane = (lane + 1 + Math.floor(hash01(seed, w, 9) * 3)) % 4;
        prev = lane;
        const b = COUNT_IN + li * BEATS_PER_LINE + Math.round(w * step * 2) / 2;
        this.notes.push({ t: b * this.beat, lane, line: li, word: w, hit: 0 });
      }
    });
    this.len = (COUNT_IN + song.lyrics.length * BEATS_PER_LINE + 1) * this.beat;
    this.t0 = this.now() + 0.25;
    this.pts = this.combo = this.maxCombo = this.hits = this.missRow = 0;
    this.flash = [];
    this.crowdIdx = -1;
    this.judgeTxt = "";
    this.closeAt = 0;
    this.lastLy = "";
    this.active = true;
    this.titleEl.textContent = song.title;
    this.byEl.textContent = `originally by ${song.by} · ${song.bpm} bpm`;
    this.helpEl.innerHTML = "Press <b>← ↓ ↑ →</b> (or <b>D F J K</b>) as each note hits the line · <b>Esc</b>: flee the stage";
    this.boardEl.innerHTML = "";
    this.el.classList.add("show");
    this.backing(song);
  }

  /** Show the leaderboard after the song (closes itself). */
  showBoard(rows: { name: string; score: number; me: boolean }[]): void {
    this.boardEl.innerHTML = `<table>${rows.map((r, i) => `<tr class="${r.me ? "me" : ""}"><td>${i + 1}.</td><td>${r.name}</td><td>${r.score}</td></tr>`).join("")}</table>`;
    this.helpEl.textContent = "Karaoke night leaderboard · Esc / E to close";
    this.closeAt = performance.now() / 1000 + 9;
  }

  hide(): void {
    this.el.classList.remove("show");
    this.active = false;
    this.stopAudio();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.visible) return;
    if (!this.active) {
      // result board: Esc / E closes it
      if (e.code === "Escape" || e.code === "KeyE") {
        this.hide();
        e.stopImmediatePropagation();
        e.preventDefault();
      }
      return;
    }
    if (!SWALLOW.has(e.code)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === "Escape") return this.finish(true);
    const lane = LANE_KEYS[e.code];
    if (lane === undefined) return;
    this.press(lane);
  };

  /** Lane key pressed. */
  press(lane: number): void {
    const t = this.now() - this.t0;
    let best: Note | null = null,
      bd = WIN;
    for (const n of this.notes) {
      if (n.hit !== 0 || n.lane !== lane) continue;
      const d = Math.abs(n.t - t);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    if (!best) {
      // off-key: nothing to sing here
      this.pts = Math.max(0, this.pts - 10);
      this.combo = 0;
      this.judge("off-key!");
      this.squeak();
      return;
    }
    best.hit = bd < 0.055 ? 3 : bd < 0.11 ? 2 : 1;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.hits++;
    this.missRow = 0;
    this.pts += [0, 40, 75, 100][best.hit] + Math.min(30, this.combo * 2);
    this.judge(["", "ok", "GOOD", "PERFECT!"][best.hit]);
    this.flash.push({ lane, q: best.hit, at: this.now() });
    this.sing(lane, best.word);
    if (this.combo === 8 || this.combo === 16 || this.combo === 24) audio.play("cheer", null, { bus: "ui", gain: 0.35 + this.combo / 60 });
  }

  private judge(t: string): void {
    this.judgeTxt = t;
    this.judgeAt = this.now();
  }

  /** Accuracy so far (hits / notes due). */
  private accNow(t: number): number {
    const due = this.notes.filter((n) => n.t < t - WIN).length;
    return due ? this.notes.filter((n) => n.t < t - WIN && n.hit > 0).length / due : 0.6;
  }

  /** Per-frame: draw, detect misses, end of song. */
  frame(): void {
    if (!this.visible) return;
    if (!this.active) {
      if (this.closeAt && performance.now() / 1000 > this.closeAt) this.hide();
      return;
    }
    const song = this.song!;
    const t = this.now() - this.t0;
    for (const n of this.notes)
      if (n.hit === 0 && t - n.t > WIN) {
        n.hit = -1;
        this.combo = 0;
        this.missRow++;
        this.judge("miss");
        if (this.missRow === 3) audio.play("laugh", null, { bus: "ui", gain: 0.4 });
      }
    // crowd mood
    const acc = this.accNow(t);
    let ci = 0;
    for (let i = 0; i < CROWD.length; i++) if (acc >= CROWD[i].at) ci = i;
    if (t < COUNT_IN * this.beat) ci = 0;
    if (ci !== this.crowdIdx) {
      if (ci > this.crowdIdx && this.crowdIdx >= 0) audio.play("cheer", null, { bus: "ui", gain: 0.25 });
      this.crowdIdx = ci;
      this.crowdEl.textContent = `${CROWD[ci].face} ${CROWD[ci].line}`;
    }
    // lyrics: current line, sung words highlighted
    const li = Math.max(0, Math.min(song.lyrics.length - 1, Math.floor((t / this.beat - COUNT_IN + 0.5) / BEATS_PER_LINE)));
    const words = song.lyrics[li].split(" ");
    const sung = this.notes.filter((n) => n.line === li && n.t <= t + 0.05).length;
    const ly =
      t < COUNT_IN * this.beat
        ? `${Math.max(1, Math.ceil(COUNT_IN - t / this.beat))}…`
        : words.map((w, i) => (i < sung ? `<span class="on">${esc(w)}</span>` : esc(w))).join(" ");
    if (ly !== this.lastLy) {
      this.lastLy = ly;
      this.lyEl.innerHTML = ly;
      this.ly2El.textContent = t < COUNT_IN * this.beat ? song.lyrics[0] : (song.lyrics[li + 1] ?? "");
    }
    this.scoreEl.innerHTML = `Score <b>${this.pts}</b> · combo <b>${this.combo}</b>`;
    this.draw(t);
    if (t > this.len) this.finish(false);
  }

  private draw(t: number): void {
    const g = this.g,
      W = this.cv.width,
      H = this.cv.height;
    g.clearRect(0, 0, W, H);
    const lw = 84,
      x0 = (W - lw * 4) / 2,
      hitY = H - 38;
    // beat pulse
    const ph = (((t / this.beat) % 1) + 1) % 1;
    g.fillStyle = `rgba(255,79,163,${0.12 * (1 - ph)})`;
    g.fillRect(0, 0, W, H);
    for (let l = 0; l < 4; l++) {
      const x = x0 + l * lw;
      g.fillStyle = l % 2 ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.07)";
      g.fillRect(x + 2, 0, lw - 4, H);
      // hit target
      const fl = this.flash.filter((f) => f.lane === l && this.now() - f.at < 0.18).length;
      g.strokeStyle = LANE_COL[l];
      g.lineWidth = fl ? 5 : 2;
      g.beginPath();
      g.arc(x + lw / 2, hitY, 20, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = "rgba(255,255,255,0.8)";
      g.font = "bold 16px system-ui,sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(LANE_GLYPH[l], x + lw / 2, H - 12);
    }
    for (const n of this.notes) {
      const dt = n.t - t;
      if (dt > FALL || n.hit > 0 || dt < -0.3) continue;
      const y = hitY - (dt / FALL) * (hitY + 20);
      const x = x0 + n.lane * lw + lw / 2;
      g.globalAlpha = n.hit < 0 ? 0.3 : 1;
      g.fillStyle = LANE_COL[n.lane];
      g.beginPath();
      g.arc(x, y, 16, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1a0f2a";
      g.font = "bold 15px system-ui,sans-serif";
      g.fillText(LANE_GLYPH[n.lane], x, y + 1);
      g.globalAlpha = 1;
    }
    this.flash = this.flash.filter((f) => this.now() - f.at < 0.3);
    // judgement text
    const ja = this.now() - this.judgeAt;
    if (ja < 0.6 && this.judgeTxt) {
      g.globalAlpha = 1 - ja / 0.6;
      g.fillStyle = this.judgeTxt.startsWith("PERF") ? "#7dff6a" : this.judgeTxt === "miss" || this.judgeTxt === "off-key!" ? "#ff6a6a" : "#ffe680";
      g.font = "bold 26px system-ui,sans-serif";
      g.fillText(this.judgeTxt, W / 2, 40 - ja * 20);
      g.globalAlpha = 1;
    }
  }

  private finish(quit: boolean): void {
    const n = this.notes.length || 1;
    const acc = this.hits / n;
    const score = Math.max(0, Math.min(1000, Math.round((900 * Math.min(this.pts, n * 115)) / (n * 115) + (100 * this.maxCombo) / n)));
    this.active = false;
    this.stopAudio();
    const song = this.song!;
    this.helpEl.textContent = quit ? "You fled the stage." : "";
    if (!quit) this.scoreEl.innerHTML = `Final score <b>${score}</b> / 1000 · ${Math.round(acc * 100)} % on beat · best combo <b>${this.maxCombo}</b>`;
    if (quit) this.closeAt = performance.now() / 1000 + 2;
    if (!quit) audio.play(acc > 0.5 ? "cheer" : "groan", null, { bus: "ui", gain: 0.7 });
    this.onDone?.({ score, acc, combo: this.maxCombo, song: song.title, quit });
    this.onDone = null;
  }

  // ------------------------------------------------------------------ audio
  private stopAudio(): void {
    for (const n of this.nodes)
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    this.nodes.length = 0;
  }

  private bus(): { c: BaseAudioContext; out: AudioNode } | null {
    const e = audio.e;
    if (!e || e.ctx.state !== "running") return null;
    return { c: e.ctx, out: e.ui };
  }

  private tone(c: BaseAudioContext, out: AudioNode, type: OscillatorType, f: number, at: number, dur: number, gain: number, vib = 0): void {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    const gn = c.createGain();
    gn.gain.setValueAtTime(0.0001, at);
    gn.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    if (vib) {
      const l = c.createOscillator();
      l.frequency.value = 5.5;
      const lg = c.createGain();
      lg.gain.value = vib;
      l.connect(lg).connect(o.frequency);
      l.start(at);
      l.stop(at + dur + 0.05);
      this.nodes.push(l);
    }
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = type === "sine" ? 8000 : 2600;
    o.connect(lp).connect(gn).connect(out);
    o.start(at);
    o.stop(at + dur + 0.02);
    this.nodes.push(o);
  }

  private backing(song: Song): void {
    const b = this.bus();
    if (!b) return;
    const { c, out } = b;
    const root = 110 * Math.pow(2, song.key / 12);
    const prog = [0, 5, 7, 0];
    const third = song.minor ? 3 : 4;
    const beats = Math.ceil(this.len / this.beat);
    for (let i = 0; i < beats; i++) {
      const at = this.t0 + i * this.beat;
      const bar = Math.floor(i / 4) % 4;
      const r = root * Math.pow(2, prog[bar] / 12);
      // kick on every beat (humppa-ish), hat on the off-beat
      const k = c.createOscillator();
      const kg = c.createGain();
      k.frequency.setValueAtTime(130, at);
      k.frequency.exponentialRampToValueAtTime(42, at + 0.12);
      kg.gain.setValueAtTime(0.5, at);
      kg.gain.exponentialRampToValueAtTime(0.001, at + 0.16);
      k.connect(kg).connect(out);
      k.start(at);
      k.stop(at + 0.18);
      this.nodes.push(k);
      if (i < COUNT_IN) {
        this.tone(c, out, "square", i === 0 ? 1760 : 1320, at, 0.06, 0.06);
        continue;
      }
      this.tone(c, out, "triangle", i % 2 ? r * 1.5 : r, at, this.beat * 0.8, 0.22);
      // off-beat chord stab
      for (const s of [12, 12 + third, 19]) this.tone(c, out, "sawtooth", r * Math.pow(2, s / 12), at + this.beat / 2, this.beat * 0.3, 0.025);
    }
  }

  private sing(lane: number, word: number): void {
    const b = this.bus();
    if (!b || !this.song) return;
    const s = this.song;
    const scale = s.minor ? [0, 3, 5, 7, 10, 12] : [0, 4, 5, 7, 9, 12];
    const deg = scale[(lane + word) % scale.length];
    const f = 220 * Math.pow(2, (s.key + deg) / 12);
    this.tone(b.c, b.out, "sawtooth", f, b.c.currentTime + 0.005, 0.32, 0.09, 6);
    this.tone(b.c, b.out, "sine", f * 2, b.c.currentTime + 0.005, 0.3, 0.05);
  }

  private squeak(): void {
    const b = this.bus();
    if (!b) return;
    this.tone(b.c, b.out, "square", 233 + Math.random() * 40, b.c.currentTime + 0.005, 0.22, 0.06, 30);
  }
}

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
}
