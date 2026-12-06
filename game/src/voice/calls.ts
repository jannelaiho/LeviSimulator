/**
 * (call) Phone calls between two players in the same room, on top of voice chat (src/voice/index.ts).
 *
 *  - WhatsSnow (the phone's friends app) gets a Calls section: every player in the room, tap to call, and a
 *    "Do not disturb" toggle (saved per character). Muted players (voice mute list) cannot call you.
 *  - The callee's phone opens on an incoming-call screen with a ringtone; the caller hears a ring-back tone.
 *    Unanswered after 20 s = missed. Answer: Enter / the button; decline or hang up: Backspace / the button;
 *    mute: M / the button.
 *  - An accepted call is a voice connection between exactly the two, at any distance, over the same relay-only
 *    path (the server lets their signalling skip the range check only while both sides are in that live call).
 *    Open mic between the two by default; the audio is band-passed like a phone and not positional. If the
 *    microphone is refused the call still connects one way, and the screen says so.
 *  - Nothing is recorded. A call ends when either side hangs up, leaves the room or turns voice off.
 * Wire: proto.ts ("z" / "Z", callOp).
 */
import { notify } from "../ui/notif"; // (notif)
import { audio } from "../audio";
import type { VoiceSystem } from "./index";

export interface PhoneLike {
  open(): void;
  readonly isOpen: boolean;
  calls?: (el: HTMLElement) => void;
}

type St = "idle" | "out" | "in" | "live";
const RING_S = 20;

const CSS = `
.vc-call{position:absolute;left:12px;right:12px;top:34px;bottom:12px;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  background:#c6cfb0;box-shadow:inset 0 0 0 3px #0d1014;color:#1d2414;font:700 15px/1.3 var(--f-body,sans-serif);text-align:center;padding:14px}
.vc-call.show{display:flex}
.vc-call .who{font-size:22px}
.vc-call .st{font-weight:400;font-size:14px}
.vc-call .warn{font-weight:400;font-size:13px;color:#7a1d10}
.vc-call .btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:8px}
.vc-call button{font:700 14px/1 var(--f-body,sans-serif);padding:10px 14px;border:2px solid #1d2414;background:#dfe6c8;color:#1d2414;cursor:pointer;min-width:84px}
.vc-call button.go{background:#2e8b57;color:#fff}
.vc-call button.stop{background:#b3261e;color:#fff}
.vc-call .keys{font-weight:400;font-size:12px;opacity:.75}
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class CallManager {
  st: St = "idle";
  peer = 0;
  nick = "";
  muted = false;
  private t0 = 0;
  private line = "";
  private el: HTMLDivElement;
  private tone: number | null = null;
  private timer = 0;
  private listHtml = "";

  constructor(
    private v: VoiceSystem,
    private phone: () => PhoneLike | null,
    private profileId: () => string,
  ) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.el = document.createElement("div");
    this.el.className = "vc-call";
    for (const t of ["click", "mousedown", "keydown"]) this.el.addEventListener(t, (e) => e.stopPropagation());
    this.el.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.c;
      if (a === "answer") this.answer();
      else if (a === "decline" || a === "hangup") this.hangup();
      else if (a === "mute") this.toggleMute();
    });
    // keys while the call screen is up (capture: before the phone's own keys)
    addEventListener(
      "keydown",
      (e) => {
        if (!this.screenUp() || e.repeat) return;
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        let used = true;
        if ((e.code === "Enter" || e.code === "NumpadEnter") && this.st === "in") this.answer();
        else if (e.code === "Backspace") this.hangup();
        else if (e.code === "KeyM" && this.st === "live") this.toggleMute();
        else used = false;
        if (used) e.preventDefault(), e.stopPropagation();
      },
      true,
    );
    const hook = () => {
      const ph = this.phone();
      if (!ph) return void setTimeout(hook, 1000);
      ph.calls = (box) => this.fillList(box);
    };
    hook();
    setInterval(() => this.tick(), 500);
  }

  /** the partner of a live call (0 = none): index.ts connects to them at any distance and routes them as a phone */
  get livePeer(): number {
    return this.st === "live" ? this.peer : 0;
  }

  get dnd(): boolean {
    try {
      return localStorage.getItem(`levi.voice.dnd.${this.profileId() || "default"}`) === "1";
    } catch {
      return false;
    }
  }
  set dnd(on: boolean) {
    try {
      localStorage.setItem(`levi.voice.dnd.${this.profileId() || "default"}`, on ? "1" : "0");
    } catch {
      /* private mode */
    }
  }

  // ------------------------------------------------------------------ actions

  dial(id: number): void {
    if (this.st !== "idle" || !this.v.settings.on) return;
    const r = this.v.net.remotes.map.get(id);
    if (!r) return;
    this.v.callMic(); // a click: the microphone may be asked for now
    this.set("out", id, r.nick, "Calling…");
    this.v.net.client.send(["z", "ring", id]);
  }

  answer(): void {
    if (this.st !== "in") return;
    this.v.callMic();
    this.v.net.client.send(["z", "accept", this.peer]);
    this.line = "Connecting…";
    this.stopTone();
    this.render();
  }

  hangup(): void {
    if (this.st === "idle") return;
    const op = this.st === "out" ? "cancel" : this.st === "in" ? "decline" : "hangup";
    this.v.net.client.send(["z", op, this.peer]);
    this.end(this.st === "in" ? "Declined" : "Call ended");
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.render();
  }

  // ------------------------------------------------------------------ wire

  onMessage(m: unknown[]): void {
    const op = m[1],
      id = m[2];
    if (typeof op !== "string" || typeof id !== "number") return;
    switch (op) {
      case "ring": {
        // someone calls us: not while busy / do not disturb / muted / voice off / the phone cannot open
        const nick = String(m[3] ?? this.v.net.remotes.map.get(id)?.nick ?? "Someone").slice(0, 24);
        if (this.st !== "idle" || this.dnd || this.v.isMuted(id) || !this.v.settings.on) return void this.v.net.client.send(["z", "decline", id, "u"]);
        const ph = this.phone();
        if (ph && !ph.isOpen) ph.open();
        if (!ph?.isOpen) return void this.v.net.client.send(["z", "decline", id, "u"]);
        this.set("in", id, nick, "is calling you");
        this.startTone("ring");
        return;
      }
      case "ringing":
        if (this.st === "out" && id === this.peer) (this.line = "Ringing…"), this.startTone("back"), this.render();
        return;
      case "fail": {
        const why = String(m[3] ?? "");
        const txt: Record<string, string> = {
          busy: "Busy. Try again later.",
          unavailable: "Not available right now.",
          declined: "They just declined. Give it a moment.",
          rate: "Slow down: one call every few seconds.",
          off: "Turn on voice chat (Sound & settings) to call.",
        };
        if (this.st === "out") this.end(txt[why] ?? "Call failed.");
        return;
      }
      case "accept": // we called, they answered
      case "live": // we answered, the server confirms
        if ((this.st === "out" || this.st === "in") && id === this.peer) {
          this.stopTone();
          this.st = "live";
          this.t0 = performance.now();
          this.muted = false;
          this.line = "";
          this.render();
        }
        return;
      case "decline":
        if (this.st === "out" && id === this.peer) this.end(m[3] === "u" ? "Not available right now." : "Declined.");
        return;
      case "cancel":
        if (this.st === "in" && id === this.peer) this.end(`Missed call from ${this.nick}`), this.missed(); // (notif)
        return;
      case "hangup":
        if (this.st !== "idle" && id === this.peer) this.end("Call ended");
        return;
    }
  }

  // ------------------------------------------------------------------ internals

  private set(st: St, peer: number, nick: string, line: string): void {
    this.st = st;
    this.peer = peer;
    this.nick = nick;
    this.line = line;
    this.t0 = performance.now();
    this.render();
  }

  /** (notif) a missed call as a phone notification (opens WhatsSnow → Calls) */
  private missed(): void {
    notify({ app: "calls", key: "calls.missed", text: `Missed call from ${this.nick}`, many: (n) => `${n} missed calls` });
  }

  private end(line: string): void {
    this.stopTone();
    this.st = "idle";
    this.muted = false;
    this.line = line;
    this.render();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.st === "idle" && (this.el.classList.remove("show"), (this.line = "")), 2500);
  }

  private tick(): void {
    if (this.st === "idle") return;
    const age = (performance.now() - this.t0) / 1000;
    // the other side left the room / we went offline / voice went off
    if (!this.v.net.client.isOnline || !this.v.net.remotes.map.has(this.peer) || !this.v.settings.on || !this.v.inTrip) {
      if (this.v.net.client.isOnline) this.v.net.client.send(["z", this.st === "out" ? "cancel" : this.st === "in" ? "decline" : "hangup", this.peer]);
      return this.end("Call ended");
    }
    if (this.st === "out" && age > RING_S) {
      this.v.net.client.send(["z", "cancel", this.peer]);
      return this.end("No answer.");
    }
    if (this.st === "in" && age > RING_S) {
      this.v.net.client.send(["z", "decline", this.peer]);
      this.missed(); // (notif)
      return this.end(`Missed call from ${this.nick}`);
    }
    this.render();
  }

  private screenUp(): boolean {
    return this.el.classList.contains("show") && this.st !== "idle" && !!this.phone()?.isOpen;
  }

  private render(): void {
    const host = document.querySelector<HTMLElement>(".ph");
    if (host && this.el.parentElement !== host) host.append(this.el);
    const show = this.st !== "idle" || !!this.line;
    this.el.classList.toggle("show", show);
    if (!show) return;
    const age = Math.floor((performance.now() - this.t0) / 1000);
    const clock = `${Math.floor(age / 60)}:${String(age % 60).padStart(2, "0")}`;
    let st = this.line,
      btns = "",
      keys = "";
    if (this.st === "in")
      (btns = `<button class="go" data-c="answer">Answer</button><button class="stop" data-c="decline">Decline</button>`),
        (keys = "Enter answer · Backspace decline");
    else if (this.st === "out") (btns = `<button class="stop" data-c="hangup">Cancel</button>`), (keys = "Backspace cancel");
    else if (this.st === "live") {
      st = this.muted ? `${clock} · you are muted` : clock;
      btns = `<button data-c="mute">${this.muted ? "Unmute" : "Mute"}</button><button class="stop" data-c="hangup">Hang up</button>`;
      keys = "M mute · Backspace hang up";
    }
    const warn =
      (this.st === "live" || this.st === "out") && !this.v.callCanSend()
        ? `<div class="warn">No microphone: they can't hear you (you can still listen).</div>`
        : "";
    const html = `<div class="who">${esc(this.nick)}</div><div class="st">${esc(st)}</div>${warn}<div class="btns">${btns}</div><div class="keys">${keys}</div>`;
    if (this.el.innerHTML !== html) this.el.innerHTML = html;
  }

  /** WhatsSnow → Calls: everyone in the room, tap to call; Do not disturb */
  private fillList(box: HTMLElement): void {
    const v = this.v;
    let html = `<div class="ph-sec">Calls</div>`;
    if (!v.settings.on) html += `<div class="ph-card">Turn on voice chat in Sound &amp; settings to make and get calls.</div>`;
    else {
      const rows = [...v.net.remotes.map.values()]
        .sort((a, b) => a.nick.localeCompare(b.nick))
        .map((r) => {
          const can = v.voiceOn.has(r.id) && !v.isMuted(r.id) && this.st === "idle";
          return `<button class="ph-row" data-call="${r.id}" ${can ? "" : "disabled"}><span class="n"><b>${esc(r.nick)}</b></span><span class="m">${v.isMuted(r.id) ? "muted" : v.voiceOn.has(r.id) ? "Call" : "no voice"}</span></button>`;
        })
        .join("");
      html += rows || `<div class="ph-card">Nobody to call in this room yet.</div>`;
      html += `<label class="ph-row" style="justify-content:space-between"><span class="n">Do not disturb</span><input type="checkbox" data-dnd ${this.dnd ? "checked" : ""}></label>`;
    }
    if (html === this.listHtml && box.childElementCount) return;
    this.listHtml = html;
    box.innerHTML = html;
    box.querySelectorAll<HTMLButtonElement>("[data-call]").forEach((b) => (b.onclick = () => this.dial(Number(b.dataset.call))));
    const d = box.querySelector<HTMLInputElement>("[data-dnd]");
    if (d) d.onchange = () => (this.dnd = d.checked);
  }

  // ------------------------------------------------------------------ tones (synthesized, through the UI bus: follows the volume)

  private startTone(kind: "ring" | "back"): void {
    this.stopTone();
    const beat = () => {
      const e = audio.e;
      if (!e) return;
      const c = e.ctx,
        t = c.currentTime + 0.02;
      const note = (f: number, at: number, dur: number, vol: number) => {
        const o = c.createOscillator(),
          g = c.createGain();
        o.type = kind === "ring" ? "square" : "sine";
        o.frequency.value = f;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(vol, at + 0.01);
        g.gain.setValueAtTime(vol, at + dur - 0.02);
        g.gain.linearRampToValueAtTime(0, at + dur);
        o.connect(g).connect(e.ui);
        o.start(at);
        o.stop(at + dur + 0.02);
      };
      if (kind === "ring")
        for (let i = 0; i < 8; i++) note(i % 2 ? 1568 : 1318, t + i * 0.07, 0.065, 0.08); // a pocket-phone trill
      else note(425, t, 1, 0.12); // ring-back: 425 Hz, 1 s on, 4 s off
    };
    beat();
    this.tone = window.setInterval(beat, kind === "ring" ? 1600 : 5000);
  }

  private stopTone(): void {
    if (this.tone !== null) clearInterval(this.tone);
    this.tone = null;
  }
}
