import { keyText } from "../ui/keyLayout";
import { ago, clearNews, notify } from "../ui/notif";
import { audio } from "../audio";
import type { VoiceSystem } from "./index";
import { FX_GROUPCALL } from "../net/protocol";
import { CALL_MAX } from "./proto";
import type { CallVideo } from "./video";
import { VIDEO_H, VIDEO_W } from "./selfie";
import { CallKeep, KEEP_MS } from "./callKeep";
import { escapeHtml } from "../ui/escapeHtml.ts";

export interface PhoneLike {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  readonly deadReason: string;
  calls?: (el: HTMLElement, opened: boolean) => boolean;
}

/** "back": the connection broke in a live call, which goes on when the friends are back */
type St = "idle" | "out" | "in" | "live" | "back";
const RING_S = 20;
const MISSED_MAX = 3;
/** the server answers at once, or not at all when it had too many messages from this player */
const JOIN_MS = 5_000;

const CSS = `
.vc-call{position:absolute;left:12px;right:12px;top:34px;bottom:12px;z-index:5;display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  background:#f2f4f6;box-shadow:inset 0 0 0 3px #171c23;color:#1d2414;font:700 15px/1.3 var(--f-body,sans-serif);text-align:center;padding:14px;border-radius:18px;overflow:hidden}
html:not(.touch) .vc-call{left:10px;right:10px;bottom:18px}
.vc-call.show{display:flex}
.vc-call .who{font-size:22px}
.vc-call .st{font-weight:400;font-size:14px}
.vc-call .warn{font-weight:400;font-size:13px;color:#7a1d10}
.vc-call .btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:8px}
.vc-call button{font:700 14px/1 var(--f-body,sans-serif);padding:10px 14px;border:2px solid transparent;border-radius:var(--r-sm);background:#d5dce3;color:#1d2414;cursor:pointer;min-width:84px;white-space:nowrap}
.vc-call button.go{background:#2e8b57;color:#fff}
.vc-call button.stop{background:#b3261e;color:#fff}
.vc-call .keys{font-weight:400;font-size:12px;opacity:.75}
html.touch .vc-call .keys{display:none}
.vc-call .note{font-weight:400;font-size:13px}
.ph-row .vc-miss{display:block;margin-top:2px;color:#b3261e;overflow:hidden;text-overflow:ellipsis}
.vc-call .pick{position:absolute;left:12px;right:12px;bottom:84px;z-index:2;display:none;flex-direction:column;gap:4px;max-height:150px;overflow:auto;padding:6px;box-sizing:border-box;background:#f2f4f6;border-radius:var(--r);box-shadow:0 0 0 3px #171c23}
.vc-call .pick.show{display:flex}
.vc-call .pick button{width:100%}
/* video: the picture fills the screen, the name and clock sit on a strip above it, the buttons on one below */
.vc-call.vid{padding:0;gap:0;justify-content:flex-start;background:#171c23}
.vc-call .vc-vid{display:none}
.vc-call.vid .vc-vid{display:block;flex:1;min-height:0;width:100%;object-fit:cover;background:#232a33}
.vc-call.vid .vc-info{display:contents}
.vc-call.vid .who,.vc-call.vid .st{position:absolute;top:0;padding:7px 10px 5px;color:#f2f4f6;font:600 15px/1 var(--f-display,sans-serif);}
.vc-call.vid .who{left:0;right:64px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#232a33d9}
.vc-call.vid .vc-info .note{color:#f2f4f6}
.vc-call.vid .st{right:0;width:64px;box-sizing:border-box;text-align:right;font-variant-numeric:tabular-nums;background:#232a33d9}
.vc-call.vid .warn{position:absolute;left:8px;right:8px;top:34px;padding:5px 7px;background:#f2f4f6;color:#7a1d10}
.vc-call.vid .btns{margin:0;padding:8px 6px;background:#232a33;width:100%;box-sizing:border-box;flex-wrap:nowrap}
.vc-call .btns.live{flex-wrap:nowrap;gap:6px}
.vc-call .btns.live button{flex:1;min-width:0;padding:10px 4px;font-size:13px}
html.touch .vc-call button{min-height:44px}
.vc-call.vid .keys{padding:0 6px 7px;background:#232a33;color:#f2f4f6;width:100%;box-sizing:border-box}
/* the phone put away mid-call: a small handset at the phone's place, out of the way of movement */
.vc-pip{position:absolute;right:16px;top:50%;transform:translateY(-50%);z-index:29;display:none;flex-direction:column;width:100px;padding:5px 5px 6px;box-sizing:border-box;
  border-radius:12px 12px 14px 14px;background:#171c23;border:2px solid #3a434f;pointer-events:auto;cursor:pointer;color:#f2f4f6;font:600 12px/1.15 var(--f-display,sans-serif)}
.vc-pip.show{display:flex}
.vc-pip canvas{display:block;width:100%;aspect-ratio:3/4;background:#232a33;box-shadow:inset 0 0 0 2px #171c23}
.vc-pip .ln{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:4px 1px 0}
.vc-pip .ln b{flex:1 0 100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.vc-pip .ln span{flex:1;font-variant-numeric:tabular-nums;opacity:.8}
.vc-pip .ln button{all:unset;width:22px;height:18px;display:grid;place-items:center;background:#b3261e;color:#fff;font:700 12px/1 var(--f-body,sans-serif);cursor:pointer}
html.touch .vc-pip .ln button{width:44px;height:32px}
.vc-pip .ln button[data-c=answer]{background:#2e8b57}
.vc-pip.ring canvas{display:none}
.vc-pip.ring .ln span{flex:1 0 100%;opacity:1;font-weight:500}
.vc-pip.ring .ln button{flex:1;height:26px}
html.touch .vc-pip.ring .ln button{height:44px}
.vc-pip .ln button:focus-visible{outline:2px solid #f2f4f6}
.vc-pip .hint{padding-top:3px;font:500 10.5px/1.1 var(--f-body,sans-serif);opacity:.65}
html.touch .vc-pip .hint{display:none}
html.phone .vc-pip{top:calc(50px + env(safe-area-inset-top));transform:none;right:calc(12px + env(safe-area-inset-right));width:92px}
`;

const videoCanvas = (cls: string): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = VIDEO_W;
  c.height = VIDEO_H;
  if (cls) c.className = cls;
  return c;
};

const NONE: ReadonlySet<number> = new Set();

/** The clock is written apart from the buttons beside it: a button replaced while it is being pressed gets no click. */
const setStatus = (el: Element, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

interface MissedCall {
  id: number;
  nick: string;
  n: number;
  t: number;
}

export class CallManager {
  st: St = "idle";
  peer = 0;
  nick = "";
  private members = new Set<number>();
  private adding = false;
  /** the call is in its small tile while the open phone shows another app */
  private aside = false;
  private nicks = new Map<number, string>();
  private pickEl: HTMLDivElement;
  private infoHtml = "";
  private pickHtml = "";
  private note = "";
  private noteT = 0;
  private t0 = 0;
  private line = "";
  private el: HTMLDivElement;
  private tone: number | null = null;
  private timer = 0;
  private listHtml = "";
  /** newest first */
  private missedCalls: MissedCall[] = [];
  private missedUnseen = false;
  private info: HTMLDivElement;
  private vid: HTMLCanvasElement | null = null;
  private pip: HTMLDivElement | null = null;
  private pipCanvas: HTMLCanvasElement | null = null;
  private pipLine: HTMLDivElement | null = null;
  private pipHtml = "";
  private pipHint: HTMLDivElement | null = null;
  private readonly keep = new CallKeep();
  /** whom this player rang, invited or answered by itself, until the server says how it went */
  private asked = 0;
  /** who rang to go on with the call before the server knew of this player's voice */
  private answers = 0;
  /** a friend whose group call this player goes into by itself, until the server says how it went */
  private joining = 0;
  private joinT = 0;
  private home = "";
  private links = 0;
  /** by the wall clock, because performance.now() can stand still while the device sleeps */
  private tickedAt = Date.now();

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
      this.pipHint = hint;
      this.pip.append(this.pipCanvas, this.pipLine, hint);
      for (const t of ["mousedown", "touchstart"]) this.pip.addEventListener(t, (e) => e.stopPropagation());
      this.pip.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = (e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.c;
        if (act === "hangup") return this.hangup();
        if (act === "answer") return this.answer();
        this.aside = false;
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
      else if (a === "mute") this.v.toggleMic();
      else if (a === "apps") this.stepAside();
      else if (a === "add") (this.adding = !this.adding), this.render();
      else if (a === "invite") this.invite(Number((e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.id));
    });
    addEventListener(
      "keydown",
      (e) => {
        if (!(this.screenUp() || (this.ringsInTile && !this.v.covered)) || e.repeat) return;
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
        let used = true;
        if ((e.code === "Enter" || e.code === "NumpadEnter") && this.st === "in") this.answer();
        else if (e.code === "Backspace") this.hangup();
        else if (e.code === "KeyM" && this.going) this.v.toggleMic();
        else if (e.code === "KeyA" && this.going) this.stepAside();
        else used = false;
        if (used) e.preventDefault(), e.stopPropagation();
      },
      true,
    );
    const hook = () => {
      const ph = this.phone();
      if (!ph) return void setTimeout(hook, 1000);
      ph.calls = (box, opened) => this.fillList(box, opened);
    };
    hook();
    setInterval(() => this.tick(), 500);
  }

  get videoFrames(): number {
    return this.video?.frames ?? 0;
  }

  get hasVideo(): boolean {
    return !!this.video;
  }

  /** a call is on, or waits for a lost connection to come back */
  get going(): boolean {
    return this.st === "live" || this.st === "back";
  }

  get livePeer(): number {
    return this.st === "live" ? this.peer : 0;
  }

  get livePeers(): ReadonlySet<number> {
    return this.st === "live" ? this.members : NONE;
  }

  invite(id: number): void {
    this.adding = false;
    if (this.st !== "live" || this.members.has(id) || this.members.size + 1 >= CALL_MAX || this.v.isMuted(id)) return this.render();
    const r = this.v.net.remotes.map.get(id);
    if (!r) return this.render();
    if (!(this.v.net.serverFx & FX_GROUPCALL)) return this.say("This server cannot do group calls yet.");
    this.v.net.client.send(["z", "invite", id]);
    this.asked = 0;
    this.keep.hold(Date.now());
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

  /** Ends the call with a player who is now muted; a group call goes on without their voice. */
  part(id: number): void {
    if (this.st === "back") return this.partMuted();
    if (this.st !== "idle" && id === this.peer && this.members.size <= 1) this.hangup();
  }

  /** Nobody waits for a friend who is muted, here now or not. */
  private partMuted(): void {
    const left = this.keep.leaveAll(this.mutedAs, Date.now());
    if (!this.keep.waiting) {
      this.withdraw();
      return this.end("Call ended");
    }
    // a group already on its way goes on without the muted friend's voice
    if (left.includes(this.asked) && (this.asked !== this.joining || this.answers)) this.withdraw();
  }

  private readonly mutedAs = (id: number, nick: string) => this.v.net.isMutedAs(id, nick);

  hangup(): void {
    if (this.st === "idle") return;
    const op = this.st === "out" ? "cancel" : this.st === "in" ? "decline" : "hangup";
    if (this.st === "back") this.withdraw();
    else this.v.net.client.send(["z", op, this.peer]);
    for (const id of this.members) this.keep.leave(id, this.nickOf(id), Date.now());
    this.members.clear();
    this.end(this.st === "in" ? "Declined" : "Call ended");
  }

  private stepAside(): void {
    this.aside = true;
    this.adding = false;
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
        this.noticeBreak();
        if (this.st === "idle" && m[5] === "u" && this.keep.hasLeft(id, nick, Date.now())) return void this.v.net.client.send(["z", "hangup", id]);
        if (this.st === "back" && this.keep.expects(id, nick, Date.now())) {
          this.asked = this.answers = id;
          this.joining = group ? id : 0;
          return this.answerFriend();
        }
        if (this.st !== "idle" || this.dnd || this.v.isMuted(id)) return void this.v.net.client.send(["z", "decline", id, "u"]);
        const ph = this.phone();
        const tile = !!ph && !!this.pip && !ph.isOpen && this.v.handsBusy && !ph.deadReason;
        if (ph && !tile && !ph.isOpen) ph.open();
        if (!tile && !ph?.isOpen) return void this.v.net.client.send(["z", "decline", id, "u"]);
        this.v.showPhone();
        const what = group ? "invites you to a group call" : "is calling you";
        this.set("in", id, nick, this.v.settings.on ? what : `${what}. Answering turns on voice chat.`);
        this.startTone("ring");
        return;
      }
      case "knock":
        if (
          this.st !== "live" ||
          (this.joining && Date.now() - this.joinT < JOIN_MS) ||
          this.members.has(id) ||
          this.v.isMuted(id) ||
          !this.keep.expects(id, this.nickOf(id), Date.now())
        )
          return;
        this.joining = id;
        this.joinT = Date.now();
        return void this.v.net.client.send(["z", "accept", id]);
      case "ringing":
        if (id === this.asked) this.keep.ringing(id, Date.now());
        if (this.st === "out" && id === this.peer) (this.line = "Ringing…"), this.startTone("back"), this.render();
        return;
      case "fail": {
        if (m[3] === "moved") {
          if (id === this.joining || !id) this.joining = 0;
          return;
        }
        // 0: the friend is not back yet
        if (this.st === "back" || (this.asked && (id === this.asked || !id))) return void (this.asked = 0);
        const why = String(m[3] ?? "");
        const txt: Record<string, string> = {
          busy: "Busy. Try again later.",
          full: "The call is full.",
          unavailable: "Not available right now.",
          declined: "They just declined. Give it a moment.",
          rate: "Slow down: one call every few seconds.",
          off: "Turn on voice chat (Settings, Online) to call.",
        };
        if (this.st === "out") this.end(txt[why] ?? "Call failed.");
        else if (this.st === "live") this.say(txt[why] ?? "Call failed.");
        return;
      }
      case "accept":
      case "live": {
        // a late answer to an earlier knock counts too: the server has taken the player over already
        const joins = id === this.joining || (this.st === "live" && op === "live" && !this.members.has(id));
        if (this.st === "live" && joins) {
          this.loseMembers();
          this.pause();
        }
        if (this.st === "back" ? joins || this.keep.expects(id, this.nickOf(id), Date.now()) : (this.st === "out" || this.st === "in") && id === this.peer) {
          const again = this.st === "back";
          this.stopTone();
          this.st = "live";
          if (again) (this.peer = id), (this.nick = this.nickOf(id));
          else this.t0 = performance.now();
          this.keep.resumed(id);
          this.asked = this.joining = 0;
          this.home = this.address;
          this.links = this.v.net.client.links;
          this.line = "";
          this.members = new Set([id]);
          this.v.linkNow(id);
          this.nicks.set(id, this.nick);
          this.settleMissed(this.nick);
          this.adding = false;
          this.note = "";
          this.startVideo(!again);
          this.render();
        } else if (this.st !== "live") this.v.net.client.send(["z", "hangup", id]);
        return;
      }
      case "join":
        if (this.st === "live" && !this.members.has(id) && this.members.size + 1 < CALL_MAX) {
          this.members.add(id);
          this.v.linkNow(id);
          this.keep.rejoined(id);
          if (id === this.asked) this.asked = 0;
          this.nicks.set(id, this.v.net.remotes.map.get(id)?.nick ?? "Someone");
          this.settleMissed(this.nickOf(id));
          this.say(`${this.nicks.get(id)} joined`);
        }
        return;
      case "decline":
        if (this.st === "back") return this.forget(id);
        if (id === this.asked) this.asked = 0;
        this.keep.gone(id);
        if (this.st === "live") this.say(`${this.v.net.remotes.map.get(id)?.nick ?? "They"} did not join`);
        else if (this.st === "out" && id === this.peer) this.end(m[3] === "u" ? "Not available right now." : "Declined.");
        return;
      case "cancel":
        if (id === this.asked) this.asked = 0;
        if (this.st === "in" && id === this.peer) this.end(`Missed call from ${this.nick}`), this.missed();
        return;
      case "hangup":
        if (this.st === "back") return m[3] === "lost" ? this.lose(id) : m[3] === "moved" ? undefined : this.forget(id);
        if (this.st === "live") this.leave(id, m[3] === "lost", m[3] === "moved");
        else if (this.st !== "idle" && id === this.peer) this.end("Call ended");
        return;
    }
  }

  private leave(id: number, lost = false, moved = false): void {
    if (!this.members.has(id)) {
      if (moved) return;
      if (!lost) this.keep.gone(id);
      else if (this.keep.expects(id, this.nickOf(id), Date.now())) this.lose(id);
      return;
    }
    const nick = this.nicks.get(id) ?? "Someone";
    if (lost) this.lose(id);
    if (moved) this.keep.lose(id, this.nickOf(id), Date.now());
    this.members.delete(id);
    if (!this.members.size) return this.keep.waiting ? this.pause() : this.end("Call ended");
    if (id === this.peer) this.repoint();
    this.say(lost || moved ? `${nick} is reconnecting…` : `${nick} left`);
  }

  private lose(id: number): void {
    if (id === this.asked) this.asked = 0;
    if (id === this.joining) this.joining = 0;
    this.keep.lose(id, this.nickOf(id), Date.now());
    this.v.lostTouch(id);
  }

  /** a friend the call waits for has ended it */
  private forget(id: number): void {
    if (id === this.asked) this.asked = 0;
    if (id === this.joining) this.joining = 0;
    this.keep.gone(id);
    if (!this.keep.waiting) this.end("Call ended");
  }

  private nickOf(id: number): string {
    return this.v.net.remotes.map.get(id)?.nick ?? this.nicks.get(id) ?? "Someone";
  }

  private get address(): string {
    return `${this.v.net.client.room}:${this.v.net.selfId}`;
  }

  private loseMembers(): void {
    for (const id of this.members) this.keep.lose(id, this.nickOf(id), this.tickedAt);
  }

  private noticeBreak(): void {
    const c = this.v.net.client;
    if (this.st !== "live" || (c.isOnline && c.links === this.links)) return;
    this.loseMembers();
    this.members.clear();
    this.pause();
  }

  private pause(): void {
    this.stopVideo();
    this.st = "back";
    this.asked = this.joining = 0;
    this.adding = false;
    this.note = "";
    this.line = "Reconnecting…";
    this.partMuted();
    this.render();
  }

  private withdraw(): void {
    if (this.asked) this.v.net.client.send(["z", "hangup", this.asked]);
    this.asked = this.answers = this.joining = 0;
  }

  private readonly here = (id: number, nick: string) => this.v.callable(id) && this.v.net.remotes.map.get(id)?.nick === nick;

  private answerFriend(): void {
    if (this.answers !== this.asked) this.answers = 0;
    if (!this.answers || !this.v.callable(this.answers)) return;
    this.v.net.client.send(["z", "accept", this.answers]);
    this.answers = 0;
  }

  private askBack(now: number): void {
    const { net } = this.v;
    if (this.st === "back" && this.asked && this.keep.rings(this.asked, now)) return;
    if (!this.keep.waiting || !net.client.isOnline || (this.st === "live" && !(net.serverFx & FX_GROUPCALL))) return;
    const id = this.keep.pick(net.selfId, this.members, this.here, now);
    if (!id) return;
    this.asked = id;
    net.client.send(["z", this.st === "live" ? "invite" : "ring", id, "u"]);
  }

  private tickBack(now: number): void {
    const { net } = this.v;
    const moved = net.client.isOnline ? this.address !== this.home : !net.remotes.map.size;
    if (moved || !this.keep.waiting || !this.v.settings.on || !this.v.inTrip) {
      this.withdraw();
      return this.end("Call ended");
    }
    this.answerFriend();
    if (!this.answers) this.askBack(now);
    this.render();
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
    const before = this.missedCalls.find((m) => m.nick === this.nick);
    const others = this.missedCalls.filter((m) => m !== before);
    this.missedCalls = [{ id: this.peer, nick: this.nick, n: (before?.n ?? 0) + 1, t: Date.now() }, ...others].slice(0, MISSED_MAX);
    this.missedUnseen = true;
    notify({ app: "calls", key: "calls.missed", text: `Missed call from ${this.nick}`, many: (n) => `${n} missed calls` });
  }

  private settleMissed(nick: string): void {
    if (!this.missedCalls.some((m) => m.nick === nick)) return;
    this.missedCalls = this.missedCalls.filter((m) => m.nick !== nick);
    if (!this.missedCalls.length) clearNews("calls");
  }

  private end(line: string): void {
    this.stopVideo();
    this.keep.quit(Date.now());
    this.asked = this.joining = 0;
    this.v.callEnded();
    this.stopTone();
    this.st = "idle";
    this.members.clear();
    this.adding = false;
    this.note = "";
    this.line = line;
    this.render();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.st === "idle" && (this.el.classList.remove("show"), (this.line = "")), 2500);
  }

  private tick(): void {
    const wall = Date.now();
    const slept = wall - this.tickedAt > KEEP_MS;
    if (this.st === "live" || this.st === "back") {
      this.noticeBreak();
      if (slept) this.hangup();
    }
    this.tickedAt = wall;
    if (this.st === "idle") return;
    const now = performance.now();
    const age = (now - this.t0) / 1000;
    this.keep.expire(wall);
    if (this.st === "back") return this.tickBack(wall);
    if (this.st === "live") for (const id of this.members) if (!this.v.net.remotes.map.has(id)) this.leave(id);
    if ((this.st as St) === "idle") return;
    if (!this.v.net.client.isOnline || !this.v.net.remotes.map.has(this.peer) || (!this.v.settings.on && this.st !== "in") || !this.v.inTrip) {
      if (this.v.net.client.isOnline) this.v.net.client.send(["z", this.st === "out" ? "cancel" : this.st === "in" ? "decline" : "hangup", this.peer]);
      return this.end("Call ended");
    }
    if (this.st === "live") this.askBack(wall);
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

  frame(dt: number): void {
    const video = this.video,
      pip = this.pip;
    if (!video || !pip || (this.st !== "live" && this.st !== "in" && this.st !== "back")) return;
    const ph = this.phone();
    if (!ph?.isOpen) this.aside = false;
    const tile = !ph?.isOpen || this.aside;
    if (tile !== pip.classList.contains("show")) {
      pip.classList.toggle("show", tile);
      if (tile) this.renderPip();
    }
    if (this.st !== "live") return;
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
    // the size of the open phone follows the window and the text size
    const beside = this.aside ? document.querySelector(".ph.show")?.getBoundingClientRect() : undefined;
    pip.style.right = beside ? `${Math.round(innerWidth - beside.left) + 12}px` : "";
    const ring = this.st === "in";
    pip.classList.toggle("ring", ring);
    if (this.pipHint) this.pipHint.textContent = ring ? "Enter answer · Backspace decline" : this.aside ? "Click: call screen" : "P call screen";
    const age = Math.floor((performance.now() - this.t0) / 1000);
    const buttons = `<button data-c="answer" aria-label="Answer">✓</button><button data-c="hangup" aria-label="Decline">✕</button>`;
    const clock = `${Math.floor(age / 60)}:${String(age % 60).padStart(2, "0")}`;
    const status = ring ? this.line : this.st === "back" ? "Waiting…" : this.v.micMuted ? "muted" : clock;
    const html = `<b>${escapeHtml(this.nick)}</b><span></span>${ring ? buttons : `<button data-c="hangup" aria-label="Hang up">✕</button>`}`;
    if (html !== this.pipHtml) line.innerHTML = this.pipHtml = html;
    setStatus(line.querySelector("span")!, status);
  }

  private get ringsInTile(): boolean {
    return this.st === "in" && !!this.pip?.classList.contains("show");
  }

  private screenUp(): boolean {
    return this.el.classList.contains("show") && this.st !== "idle" && !!this.phone()?.isOpen;
  }

  render(): void {
    const host = document.querySelector<HTMLElement>(".ph");
    if (host && this.el.parentElement !== host) host.append(this.el);
    if ((this.st !== "live" && this.st !== "back") || !this.phone()?.isOpen) this.aside = false;
    const show = !this.aside && (this.st !== "idle" || !!this.line);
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
      st = this.v.micMuted ? `${clock} · you are muted` : clock;
      const apps = `<button data-c="apps">Apps</button>`;
      const add = this.members.size + 1 < CALL_MAX ? `<button data-c="add">${this.adding ? "Back" : "Add"}</button>` : "";
      btns = `<button data-c="mute">${this.v.micMuted ? "Unmute" : "Mute"}</button>${add}${apps}<button class="stop" data-c="hangup">Hang up</button>`;
      keys = keyText("M mute · A apps · Backspace hang up");
    } else if (this.st === "back") {
      if (this.v.micMuted) st += " · you are muted";
      btns = `<button data-c="mute">${this.v.micMuted ? "Unmute" : "Mute"}</button><button data-c="apps">Apps</button><button class="stop" data-c="hangup">Hang up</button>`;
      keys = keyText("M mute · A apps · Backspace hang up");
    }
    const warn =
      (this.st === "live" || this.st === "out") && !this.v.callCanSend()
        ? `<div class="warn">No microphone: they can't hear you (you can still listen).</div>`
        : "";
    const group = this.st === "live" && this.members.size > 1;
    const note = this.st === "live" && this.note ? `<div class="note">${escapeHtml(this.note)}</div>` : "";
    const html = `<div class="who">${escapeHtml(group ? this.names() : this.nick)}</div><div class="st"></div>${warn}${note}<div class="btns${this.st === "live" || this.st === "back" ? " live" : ""}">${btns}</div><div class="keys">${keys}</div>`;
    if (html !== this.infoHtml) this.info.innerHTML = this.infoHtml = html;
    setStatus(this.info.querySelector(".st")!, st);
  }

  private renderPick(): void {
    const on = this.st === "live" && this.adding && this.members.size + 1 < CALL_MAX;
    this.pickEl.classList.toggle("show", on);
    const html = on ? this.pickList() : "";
    if (html === this.pickHtml) return;
    this.pickHtml = html;
    this.pickEl.innerHTML = html;
  }

  private pickList(): string {
    const rows = [...this.v.net.remotes.map.values()]
      .filter((r) => !this.members.has(r.id) && !this.v.isMuted(r.id))
      .sort((a, b) => a.nick.localeCompare(b.nick))
      .map((r) => `<button data-c="invite" data-id="${r.id}">${escapeHtml(r.nick)}</button>`)
      .join("");
    return rows || `<div class="note">Nobody else in this room.</div>`;
  }

  /** Fills the call list; true when the player just opened it and it has a missed call they have not seen there. */
  private fillList(box: HTMLElement, opened: boolean): boolean {
    const v = this.v;
    const on = v.settings.on;
    const here = [...v.net.remotes.map.values()].sort((a, b) => a.nick.localeCompare(b.nick));
    const missed = this.missedCalls.filter((m) => !v.net.mutes.hasName(m.nick));
    const row = (nick: string, id: number, miss?: MissedCall) => {
      const can = on && id > 0 && !v.isMuted(id) && this.st === "idle";
      const what = !id ? "Not here now" : v.isMuted(id) ? "muted" : !on ? "" : !v.voiceOn.has(id) ? "Call (voice off)" : miss ? "Call back" : "Call";
      const small = miss ? `<small class="vc-miss">${miss.n > 1 ? `${miss.n} missed calls` : "Missed call"} · <span class="ago"></span></small>` : "";
      return `<button class="ph-row" data-call="${id}" ${can ? "" : "disabled"}><span class="n"><b>${escapeHtml(nick)}</b>${small}</span><span class="m">${what}</span></button>`;
    };
    const back = new Set<number>();
    let html = `<div class="ph-sec">Calls</div>`;
    for (const m of missed) {
      const r = here.find((p) => p.id === m.id && p.nick === m.nick) ?? here.find((p) => p.nick === m.nick);
      if (r) back.add(r.id);
      html += row(m.nick, r?.id ?? 0, m);
    }
    if (!on) html += `<div class="ph-card">Turn on voice chat in Settings, under Online, to make calls.</div>`;
    else {
      const rows = here
        .filter((r) => !back.has(r.id))
        .map((r) => row(r.nick, r.id))
        .join("");
      html += here.length ? rows : `<div class="ph-card">Nobody to call in this room yet.</div>`;
      html += `<label class="ph-row" style="justify-content:space-between"><span class="n">Do not disturb</span><input type="checkbox" data-dnd ${this.dnd ? "checked" : ""}></label>`;
    }
    if (html !== this.listHtml || !box.childElementCount) {
      this.listHtml = html;
      box.innerHTML = html;
      box.querySelectorAll<HTMLButtonElement>("[data-call]").forEach((b) => (b.onclick = () => this.dial(Number(b.dataset.call))));
      const d = box.querySelector<HTMLInputElement>("[data-dnd]");
      if (d) d.onchange = () => (this.dnd = d.checked);
    }
    box.querySelectorAll(".ago").forEach((el, i) => setStatus(el, ago(missed[i].t)));
    const news = opened && this.missedUnseen && missed.length > 0;
    if (opened) this.missedUnseen = false;
    return news;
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
