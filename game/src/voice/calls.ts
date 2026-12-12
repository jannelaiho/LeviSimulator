/**
 * Phone calls between two players in the same room, on top of voice chat (src/voice/index.ts).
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
 *  - With video (voice/video.ts): the call screen shows the other player through their selfie camera, drawn
 *    from their synced pose. Once a call connects the phone goes away so both can keep moving, and a small call
 *    tile shows the picture instead; P or a tap on the tile brings the call screen back.
 *  - Group call: during a live call the Add button invites players from the room, who ring and join like for a normal
 *    call. Up to CALL_MAX players, every pair connected, and anyone can leave without ending it for the rest. The
 *    screen names everyone in it; the call tile shows the player who was first on the call.
 * Wire: proto.ts ("z" / "Z", callOp).
 */
import { notify } from "../ui/notif";
import { audio } from "../audio";
import type { VoiceSystem } from "./index";
import { FX_GROUPCALL } from "../net/protocol";
import { CALL_MAX } from "./proto";
import type { CallVideo } from "./video";
import { VIDEO_H, VIDEO_W } from "./selfie";

export interface PhoneLike {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  calls?: (el: HTMLElement) => void;
}

type St = "idle" | "out" | "in" | "live";
const RING_S = 20;

const CSS = `
.vc-call{position:absolute;left:12px;right:12px;top:34px;bottom:12px;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  background:#f2f4f6;box-shadow:inset 0 0 0 3px #171c23;color:#1d2414;font:700 15px/1.3 var(--f-body,sans-serif);text-align:center;padding:14px}
.vc-call.show{display:flex}
.vc-call .who{font-size:22px}
.vc-call .st{font-weight:400;font-size:14px}
.vc-call .warn{font-weight:400;font-size:13px;color:#7a1d10}
.vc-call .btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:8px}
.vc-call button{font:700 14px/1 var(--f-body,sans-serif);padding:10px 14px;border:2px solid #1d2414;background:#dfe6c8;color:#1d2414;cursor:pointer;min-width:84px}
.vc-call button.go{background:#2e8b57;color:#fff}
.vc-call button.stop{background:#b3261e;color:#fff}
.vc-call .keys{font-weight:400;font-size:12px;opacity:.75}
.vc-call .note{font-weight:400;font-size:13px}
.vc-call .pick{position:absolute;left:12px;right:12px;bottom:84px;z-index:2;display:none;flex-direction:column;gap:4px;max-height:150px;overflow:auto;padding:6px;box-sizing:border-box;background:#f2f4f6;box-shadow:0 0 0 3px #171c23}
.vc-call .pick.show{display:flex}
.vc-call .pick button{width:100%}
/* video: the picture fills the screen, the name and clock sit on a strip above it, the buttons on one below */
.vc-call.vid{padding:0;gap:0;justify-content:flex-start;background:#171c23}
.vc-call .vc-vid{display:none}
.vc-call.vid .vc-vid{display:block;flex:1;min-height:0;width:100%;object-fit:cover;background:#232a33}
.vc-call.vid .vc-info{display:contents}
.vc-call.vid .who,.vc-call.vid .st{position:absolute;top:0;padding:7px 10px 5px;color:#f2f4f6;font:600 15px/1 var(--f-display,sans-serif);}
.vc-call.vid .who{left:0;right:64px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#232a33d9}
.vc-call.vid .st{right:0;width:64px;box-sizing:border-box;text-align:right;font-variant-numeric:tabular-nums;background:#232a33d9}
.vc-call.vid .warn{position:absolute;left:8px;right:8px;top:34px;padding:5px 7px;background:#f2f4f6;color:#7a1d10}
.vc-call.vid .btns{margin:0;padding:8px 6px 4px;background:#232a33;width:100%;box-sizing:border-box;flex-wrap:nowrap}
.vc-call.vid .keys{padding:0 6px 7px;background:#232a33;color:#f2f4f6;width:100%;box-sizing:border-box}
/* the phone put away mid-call: a small handset at the phone's place, out of the way of movement */
.vc-pip{position:absolute;right:16px;top:50%;transform:translateY(-50%);z-index:29;display:none;flex-direction:column;width:100px;padding:5px 5px 6px;box-sizing:border-box;
  border-radius:12px 12px 14px 14px;background:#171c23;border:2px solid #3a434f;pointer-events:auto;cursor:pointer;color:#f2f4f6;font:600 12px/1.15 var(--f-display,sans-serif)}
.vc-pip.show{display:flex}
.vc-pip canvas{display:block;width:100%;aspect-ratio:3/4;background:#232a33;box-shadow:inset 0 0 0 2px #171c23}
.vc-pip .ln{display:flex;align-items:center;gap:4px;padding:4px 1px 0}
.vc-pip .ln b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.vc-pip .ln span{font-variant-numeric:tabular-nums;opacity:.8}
.vc-pip .ln button{all:unset;width:22px;height:18px;display:grid;place-items:center;background:#b3261e;color:#fff;font:700 12px/1 var(--f-body,sans-serif);cursor:pointer}
.vc-pip .ln button:focus-visible{outline:2px solid #f2f4f6}
.vc-pip .hint{padding-top:3px;font:500 10.5px/1.1 var(--f-body,sans-serif);opacity:.65}
html.touch .vc-pip .hint{display:none}
html.phone .vc-pip{top:calc(70px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));width:92px}
`;

const videoCanvas = (cls: string): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = VIDEO_W;
  c.height = VIDEO_H;
  if (cls) c.className = cls;
  return c;
};

const NONE: ReadonlySet<number> = new Set();

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export class CallManager {
  st: St = "idle";
  peer = 0;
  nick = "";
  /** live: everyone else in the call (peer is one of them) */
  private members = new Set<number>();
  private adding = false;
  private nicks = new Map<number, string>();
  /** the Add picker lives apart from the call text so the clock's redraw cannot reset its scroll or eat a tap */
  private pickEl: HTMLDivElement;
  private pickHtml = "";
  private note = "";
  private noteT = 0;
  muted = false;
  private t0 = 0;
  private line = "";
  private el: HTMLDivElement;
  private tone: number | null = null;
  private timer = 0;
  private listHtml = "";
  /** the call screen's text and buttons (the video canvas beside it is kept, not redrawn with the text) */
  private info: HTMLDivElement;
  private vid: HTMLCanvasElement | null = null;
  private pip: HTMLDivElement | null = null;
  private pipCanvas: HTMLCanvasElement | null = null;
  private pipLine: HTMLDivElement | null = null;
  private pipHtml = "";

  constructor(
    private v: VoiceSystem,
    private phone: () => PhoneLike | null,
    private profileId: () => string,
    private video: CallVideo | null = null,
  ) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.el = document.createElement("div");
    this.el.className = "vc-call";
    this.info = document.createElement("div");
    this.info.className = "vc-info";
    if (video) {
      this.vid = videoCanvas("vc-vid");
      this.el.append(this.vid);
      this.pip = document.createElement("div");
      this.pip.className = "vc-pip";
      this.pipCanvas = videoCanvas("");
      this.pipLine = document.createElement("div");
      this.pipLine.className = "ln";
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = "P call screen";
      this.pip.append(this.pipCanvas, this.pipLine, hint);
      for (const t of ["mousedown", "touchstart"]) this.pip.addEventListener(t, (e) => e.stopPropagation());
      this.pip.addEventListener("click", (e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest("[data-c=hangup]")) return this.hangup();
        this.phone()?.open();
        this.render();
      });
    }
    this.pickEl = document.createElement("div");
    this.pickEl.className = "pick";
    this.el.append(this.info, this.pickEl);
    for (const t of ["click", "mousedown", "keydown"]) this.el.addEventListener(t, (e) => e.stopPropagation());
    this.el.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.c;
      if (a === "answer") this.answer();
      else if (a === "decline" || a === "hangup") this.hangup();
      else if (a === "mute") this.toggleMute();
      else if (a === "add") (this.adding = !this.adding), this.render();
      else if (a === "invite") this.invite(Number((e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.id));
    });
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

  /** pictures drawn on this call so far (for the tests) */
  get videoFrames(): number {
    return this.video?.frames ?? 0;
  }

  /** calls show the other player's picture (voice/video.ts) */
  get hasVideo(): boolean {
    return !!this.video;
  }

  get livePeer(): number {
    return this.st === "live" ? this.peer : 0;
  }

  /** every other player in the live call (empty when there is none) */
  get livePeers(): ReadonlySet<number> {
    return this.st === "live" ? this.members : NONE;
  }

  /** Ask a player in the room to join the live call. */
  invite(id: number): void {
    this.adding = false;
    if (this.st !== "live" || this.members.has(id) || this.members.size + 1 >= CALL_MAX || this.v.isMuted(id)) return this.render();
    const r = this.v.net.remotes.map.get(id);
    if (!r) return this.render();
    if (!(this.v.net.serverFx & FX_GROUPCALL)) return this.say("This server cannot do group calls yet.");
    this.v.net.client.send(["z", "invite", id]);
    this.say(`Calling ${r.nick}…`);
  }

  private say(t: string): void {
    this.note = t;
    this.noteT = performance.now();
    this.render();
  }

  private names(): string {
    const n = [...this.members].map((id) => this.v.net.remotes.map.get(id)?.nick ?? "").filter(Boolean);
    return n.length > 2 ? `${n.slice(0, 2).join(", ")} +${n.length - 2}` : n.join(", ") || this.nick;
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
    } catch {}
  }

  dial(id: number): void {
    if (this.st !== "idle" || !this.v.settings.on) return;
    const r = this.v.net.remotes.map.get(id);
    if (!r) return;
    this.v.callMic();
    this.set("out", id, r.nick, "Calling…");
    this.v.net.client.send(["z", "ring", id]);
  }

  answer(): void {
    if (this.st !== "in") return;
    if (!this.v.settings.on) void this.v.enable();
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
    this.members.clear();
    this.end(this.st === "in" ? "Declined" : "Call ended");
  }

  toggleMute(): void {
    this.muted = !this.muted;
    this.render();
  }

  onMessage(m: unknown[]): void {
    const op = m[1],
      id = m[2];
    if (typeof op !== "string" || typeof id !== "number") return;
    switch (op) {
      case "ring": {
        // someone calls us: not while busy / do not disturb / muted / the phone cannot open
        const nick = String(m[3] ?? this.v.net.remotes.map.get(id)?.nick ?? "Someone").slice(0, 24);
        const group = m[4] === "g";
        if (this.st !== "idle" || this.dnd || this.v.isMuted(id)) return void this.v.net.client.send(["z", "decline", id, "u"]);
        const ph = this.phone();
        if (ph && !ph.isOpen) ph.open();
        if (!ph?.isOpen) return void this.v.net.client.send(["z", "decline", id, "u"]);
        const what = group ? "invites you to a group call" : "is calling you";
        this.set("in", id, nick, this.v.settings.on ? what : `${what}. Answering turns on voice chat.`);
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
          full: "The call is full.",
          unavailable: "Not available right now.",
          declined: "They just declined. Give it a moment.",
          rate: "Slow down: one call every few seconds.",
          off: "Turn on voice chat (Sound & settings) to call.",
        };
        if (this.st === "out") this.end(txt[why] ?? "Call failed.");
        else if (this.st === "live") this.say(txt[why] ?? "Call failed.");
        return;
      }
      case "accept":
      case "live":
        if ((this.st === "out" || this.st === "in") && id === this.peer) {
          this.stopTone();
          this.st = "live";
          this.t0 = performance.now();
          this.muted = false;
          this.line = "";
          this.members = new Set([id]);
          this.nicks.set(id, this.nick);
          this.adding = false;
          this.note = "";
          this.startVideo();
          this.render();
        }
        return;
      case "join":
        if (this.st === "live" && !this.members.has(id) && this.members.size + 1 < CALL_MAX) {
          this.members.add(id);
          this.nicks.set(id, this.v.net.remotes.map.get(id)?.nick ?? "Someone");
          this.say(`${this.nicks.get(id)} joined`);
        }
        return;
      case "decline":
        if (this.st === "live") this.say(`${this.v.net.remotes.map.get(id)?.nick ?? "They"} did not join`);
        else if (this.st === "out" && id === this.peer) this.end(m[3] === "u" ? "Not available right now." : "Declined.");
        return;
      case "cancel":
        if (this.st === "in" && id === this.peer) this.end(`Missed call from ${this.nick}`), this.missed();
        return;
      case "hangup":
        if (this.st === "live") this.leave(id);
        else if (this.st !== "idle" && id === this.peer) this.end("Call ended");
        return;
    }
  }

  /** a player left the live call (hung up, left the room, turned voice off): the call goes on while anyone is left */
  private leave(id: number): void {
    if (!this.members.delete(id)) return;
    const nick = this.nicks.get(id) ?? "Someone";
    if (!this.members.size) return this.end("Call ended");
    if (id === this.peer) this.repoint();
    this.say(`${nick} left`);
  }

  private repoint(): void {
    const next = this.members.values().next().value as number;
    this.stopVideo();
    this.peer = next;
    this.nick = this.v.net.remotes.map.get(next)?.nick ?? this.nick;
    this.startVideo(false);
  }

  private set(st: St, peer: number, nick: string, line: string): void {
    this.st = st;
    this.peer = peer;
    this.nick = nick;
    this.line = line;
    this.t0 = performance.now();
    this.render();
  }

  private missed(): void {
    notify({ app: "calls", key: "calls.missed", text: `Missed call from ${this.nick}`, many: (n) => `${n} missed calls` });
  }

  private end(line: string): void {
    this.stopVideo();
    this.stopTone();
    this.st = "idle";
    this.muted = false;
    this.members.clear();
    this.adding = false;
    this.note = "";
    this.line = line;
    this.render();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.st === "idle" && (this.el.classList.remove("show"), (this.line = "")), 2500);
  }

  private tick(): void {
    if (this.st === "idle") return;
    const age = (performance.now() - this.t0) / 1000;
    if (this.st === "live") for (const id of this.members) if (!this.v.net.remotes.map.has(id)) this.leave(id);
    if ((this.st as St) === "idle") return;
    if (!this.v.net.client.isOnline || !this.v.net.remotes.map.has(this.peer) || !this.v.settings.on || !this.v.inTrip) {
      if (this.v.net.client.isOnline) this.v.net.client.send(["z", this.st === "out" ? "cancel" : this.st === "in" ? "decline" : "hangup", this.peer]);
      return this.end("Call ended");
    }
    if (this.note && performance.now() - this.noteT > 4000) (this.note = ""), this.render();
    if (this.st === "out" && age > RING_S) {
      this.v.net.client.send(["z", "cancel", this.peer]);
      return this.end("No answer.");
    }
    if (this.st === "in" && age > RING_S) {
      this.v.net.client.send(["z", "decline", this.peer]);
      this.missed();
      return this.end(`Missed call from ${this.nick}`);
    }
    this.render();
  }

  /** The call has connected: put the phone away so both can keep moving; the call tile takes over. */
  private startVideo(first = true): void {
    const video = this.video;
    if (!video) return;
    video.reset();
    const r = this.v.net.remotes.map.get(this.peer);
    if (r) r.keepPosed = true;
    if (first) this.phone()?.close();
  }

  private stopVideo(): void {
    if (!this.video) return;
    const r = this.v.net.remotes.map.get(this.peer);
    if (r) r.keepPosed = false;
    this.pip?.classList.remove("show");
  }

  /** Every frame, before the game draws: the picture for whichever call view is on screen. */
  frame(dt: number): void {
    const video = this.video,
      pip = this.pip;
    if (!video || !pip || this.st !== "live") return;
    const ph = this.phone();
    const tile = !ph?.isOpen;
    if (tile !== pip.classList.contains("show")) {
      pip.classList.toggle("show", tile);
      if (tile) this.renderPip();
    }
    const r = this.v.net.remotes.map.get(this.peer);
    if (!r) return;
    const out = tile ? this.pipCanvas : this.screenUp() ? this.vid : null;
    if (out) video.frame(dt, r, out);
  }

  private renderPip(): void {
    const pip = this.pip,
      line = this.pipLine;
    if (!pip || !line) return;
    const host = document.querySelector<HTMLElement>(".ph")?.parentElement;
    if (host && pip.parentElement !== host) host.append(pip);
    if (!pip.classList.contains("show")) return;
    const age = Math.floor((performance.now() - this.t0) / 1000);
    const html =
      `<b>${esc(this.nick)}</b><span>${this.muted ? "muted" : `${Math.floor(age / 60)}:${String(age % 60).padStart(2, "0")}`}</span>` +
      `<button data-c="hangup" aria-label="Hang up">✕</button>`;
    if (html === this.pipHtml) return;
    this.pipHtml = html;
    line.innerHTML = html;
  }

  private screenUp(): boolean {
    return this.el.classList.contains("show") && this.st !== "idle" && !!this.phone()?.isOpen;
  }

  private render(): void {
    const host = document.querySelector<HTMLElement>(".ph");
    if (host && this.el.parentElement !== host) host.append(this.el);
    const show = this.st !== "idle" || !!this.line;
    this.el.classList.toggle("show", show);
    this.el.classList.toggle("vid", !!this.vid && this.st === "live");
    this.renderPip();
    this.renderPick();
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
      const add = this.members.size + 1 < CALL_MAX ? `<button data-c="add">${this.adding ? "Back" : "Add"}</button>` : "";
      btns = `<button data-c="mute">${this.muted ? "Unmute" : "Mute"}</button>${add}<button class="stop" data-c="hangup">Hang up</button>`;
      keys = "M mute · Backspace hang up";
    }
    const warn =
      (this.st === "live" || this.st === "out") && !this.v.callCanSend()
        ? `<div class="warn">No microphone: they can't hear you (you can still listen).</div>`
        : "";
    const group = this.st === "live" && this.members.size > 1;
    const note = this.st === "live" && this.note ? `<div class="note">${esc(this.note)}</div>` : "";
    const html = `<div class="who">${esc(group ? this.names() : this.nick)}</div><div class="st">${esc(st)}</div>${warn}${note}<div class="btns">${btns}</div><div class="keys">${keys}</div>`;
    if (this.info.innerHTML !== html) this.info.innerHTML = html;
  }

  private renderPick(): void {
    const on = this.st === "live" && this.adding && this.members.size + 1 < CALL_MAX;
    this.pickEl.classList.toggle("show", on);
    const html = on ? this.pickList() : "";
    if (html === this.pickHtml) return;
    this.pickHtml = html;
    this.pickEl.innerHTML = html;
  }

  /** the Add picker: players in the room who are not on the call */
  private pickList(): string {
    const rows = [...this.v.net.remotes.map.values()]
      .filter((r) => !this.members.has(r.id) && !this.v.isMuted(r.id))
      .sort((a, b) => a.nick.localeCompare(b.nick))
      .map((r) => `<button data-c="invite" data-id="${r.id}">${esc(r.nick)}</button>`)
      .join("");
    return rows || `<div class="note">Nobody else in this room.</div>`;
  }

  /** WhatsSnow → Calls: everyone in the room, tap to call; Do not disturb */
  private fillList(box: HTMLElement): void {
    const v = this.v;
    let html = `<div class="ph-sec">Calls</div>`;
    if (!v.settings.on) html += `<div class="ph-card">Turn on voice chat in Sound &amp; settings to make calls.</div>`;
    else {
      const rows = [...v.net.remotes.map.values()]
        .sort((a, b) => a.nick.localeCompare(b.nick))
        .map((r) => {
          const can = !v.isMuted(r.id) && this.st === "idle";
          return `<button class="ph-row" data-call="${r.id}" ${can ? "" : "disabled"}><span class="n"><b>${esc(r.nick)}</b></span><span class="m">${v.isMuted(r.id) ? "muted" : v.voiceOn.has(r.id) ? "Call" : "Call (voice off)"}</span></button>`;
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
      if (kind === "ring") for (let i = 0; i < 8; i++) note(i % 2 ? 1568 : 1318, t + i * 0.07, 0.065, 0.08);
      else note(425, t, 1, 0.12);
    };
    beat();
    this.tone = window.setInterval(beat, kind === "ring" ? 1600 : 5000);
  }

  private stopTone(): void {
    if (this.tone !== null) clearInterval(this.tone);
    this.tone = null;
  }
}
