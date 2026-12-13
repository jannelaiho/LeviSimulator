/**
 * Screen sharing in the meeting room. One player shares a screen, window or tab (the browser's own picker asks, and
 * shows its own "sharing" indicator) and everyone in the room sees it on the wall screen.
 *
 * Privacy: the picture goes only over the voice links to players who are in the meeting room right now (the same
 * relay-only, end-to-end encrypted links as the voices: no IP address reaches anyone, the server relays signalling
 * only and sees no pixels), is never recorded or stored, and stops when the sharer stops, leaves the room, goes
 * to another tab or after SCREEN_MAX_MS. A viewer shows it only while standing in the room too. One share at a time.
 * Low rate on purpose (SCREEN_KBPS, SCREEN_FPS): relay egress is the one cost voice has to watch.
 */
import { SCREEN_FPS, SCREEN_KBPS, SCREEN_MAX_MS, SCREEN_MAX_W } from "./proto";
import { SCREEN_SHARE_ENABLED } from "../flags";

/** what the share needs of a voice link (Peer in index.ts) */
export interface ShareLink {
  readonly id: number;
  readonly pc: RTCPeerConnection;
  connected: boolean;
  /** the video transceiver, once the link has one */
  vtx: RTCRtpTransceiver | null;
  /** we are sending our screen on this link */
  vsent: boolean;
  /** times the other side did not take our picture (gives up at SHARE_TRIES) */
  vfail: number;
}

export interface ScreenHost {
  links(): Iterable<ShareLink>;
  /** send a fresh offer on an existing link */
  renegotiate(id: number): void;
  /** we stand in the meeting room */
  inMeet(): boolean;
  /** that player's client can show a shared screen */
  canView(id: number): boolean;
  /** that player stands in the meeting room */
  inRoomWith(id: number): boolean;
  nick(id: number): string;
  selfId(): number;
  /** voice is on and linked, so a share has someone to reach */
  ready(): boolean;
  toast(text: string): void;
  /** the sharing state changed: redraw the voice panel and badge */
  changed(): void;
}

const SELF = -1;
const SHARE_TRIES = 3;

export class ScreenShare {
  /** 0 nobody, SELF us, else the sharer's player id */
  from = 0;
  readonly video = document.createElement("video");
  private stream: MediaStream | null = null;
  private stopT = 0;
  private checkT = 0;

  constructor(private h: ScreenHost) {
    this.video.muted = true;
    this.video.playsInline = true;
  }

  get sharing(): boolean {
    return this.from === SELF;
  }
  get viewing(): boolean {
    return this.from > 0;
  }
  get supported(): boolean {
    return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
  }
  /** a share can be offered here: the flag is on, supported, voice on, standing in the meeting room (watching needs no flag) */
  get canStart(): boolean {
    return SCREEN_SHARE_ENABLED && this.supported && this.h.ready() && this.h.inMeet();
  }
  /** players our screen reaches right now */
  get viewers(): number {
    let n = 0;
    if (this.from === SELF) for (const l of this.h.links()) if (l.vsent && l.connected && l.vtx?.currentDirection === "sendonly") n++;
    return n;
  }
  /** the picture for the wall screen, or null when nothing is being shared (or it has not produced a frame yet) */
  frame(): HTMLVideoElement | null {
    return this.from !== 0 && this.video.readyState >= 2 ? this.video : null;
  }
  who(): string {
    return this.from === SELF ? "You" : this.from > 0 ? this.h.nick(this.from) : "";
  }

  /** the caption for whoever presents: "You are presenting", "Mika is presenting" */
  presenting(): string {
    return `${this.who()} ${this.from === SELF ? "are" : "is"} presenting`;
  }

  async start(): Promise<void> {
    if (!SCREEN_SHARE_ENABLED || !this.supported || !this.h.inMeet()) return;
    if (this.from !== 0) return this.h.toast(this.from === SELF ? "You are already sharing." : `${this.who()} is presenting. Wait for them to finish.`);
    let s: MediaStream;
    try {
      // the game tab must stay in front, or the browser hides it and the voice links go with it
      const Ctl = (globalThis as { CaptureController?: new () => { setFocusBehavior?(b: string): void } }).CaptureController;
      const ctl = Ctl ? new Ctl() : undefined;
      ctl?.setFocusBehavior?.("no-focus-change");
      s = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: SCREEN_FPS }, width: { ideal: SCREEN_MAX_W, max: SCREEN_MAX_W } },
        audio: false,
        ...(ctl ? { controller: ctl } : {}),
      } as DisplayMediaStreamOptions);
    } catch (e) {
      // closing the picker is the player's choice; anything else (a system permission, a policy) they should hear about
      const n = (e as DOMException)?.name;
      if (n !== "AbortError" && n !== "NotAllowedError") this.h.toast("Could not share your screen: the browser or system blocked screen capture.");
      return;
    }
    const track = s.getVideoTracks()[0];
    if (!track || this.from !== 0 || !this.h.inMeet()) {
      for (const t of s.getTracks()) t.stop();
      return;
    }
    // "text" keeps slides and code crisp at the cost of motion; the stream is a few frames a second anyway
    track.contentHint = "text";
    track.addEventListener("ended", () => this.stop());
    this.stream = s;
    this.from = SELF;
    for (const l of this.h.links()) l.vfail = 0;
    this.video.srcObject = s;
    void this.video.play().catch(() => undefined);
    this.stopT = window.setTimeout(() => {
      this.h.toast("Screen sharing stopped: ten minutes is the limit.");
      this.stop();
    }, SCREEN_MAX_MS);
    this.sync();
    this.h.changed();
  }

  /** the voice links are gone (voice off, trip over, tab hidden): end whatever we share or watch */
  reset(): void {
    this.stop();
    if (this.from > 0) this.clear();
  }

  stop(): void {
    if (this.from !== SELF) return;
    clearTimeout(this.stopT);
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.from = 0;
    for (const l of this.h.links()) if (l.vsent) this.unsend(l);
    this.h.changed();
  }

  /** a video track arrived on a link */
  onTrack(l: ShareLink, tx: RTCRtpTransceiver): void {
    if (this.from === SELF) {
      // two players started together: the lower id keeps the wall
      if (this.h.selfId() < l.id) return;
      this.stop();
      this.h.toast(`${this.h.nick(l.id)} started presenting first.`);
    }
    l.vtx = tx;
    this.afterAnswer(l);
  }

  /**
   * after a negotiation on a link: show the sharer's picture when it is live and they stand in the room with us,
   * clear it when the share ended (the video went inactive). A restarted share reuses the transceiver, so no new
   * track event comes.
   */
  afterAnswer(l: ShareLink, rival = false): void {
    const dir = l.vtx?.currentDirection;
    if (this.from === SELF && (rival || (l.vsent && dir === "recvonly"))) {
      // the other side is presenting too (its offer sent video; on a line that carried a share before, no track
      // event says so). The lower id keeps the wall, as in onTrack.
      if (this.h.selfId() > l.id) {
        this.stop();
        this.h.toast(`${this.h.nick(l.id)} started presenting first.`);
        return this.afterAnswer(l);
      }
      if (l.vtx && l.vfail + 1 < SHARE_TRIES) {
        l.vfail++;
        return this.send(l);
      }
    }
    if (this.from === SELF && l.vsent) {
      if (dir === "sendonly" || dir === "sendrecv") {
        l.vfail = 0;
        this.capRate(l);
        // the panel counts who sees the share
        return this.h.changed();
      }
      // an earlier negotiation finishing before ours is not a refusal
      if (!dir) return;
      // the other side did not take the picture: try again a couple of times, then say so
      l.vsent = false;
      // recvonly, so a later presenter on this line is not read as a rival
      if (l.vtx) l.vtx.direction = "recvonly";
      if (++l.vfail === SHARE_TRIES) this.h.toast(`${this.h.nick(l.id)} could not receive your screen.`);
      return;
    }
    if (this.from === l.id && dir !== "recvonly") this.clear();
    else if (this.from === 0 && l.vtx && dir === "recvonly" && this.h.inMeet() && this.h.inRoomWith(l.id)) {
      this.from = l.id;
      this.video.srcObject = new MediaStream([l.vtx.receiver.track]);
      void this.video.play().catch(() => undefined);
      this.h.changed();
    }
  }

  linkGone(id: number): void {
    if (this.from === id) this.clear();
  }

  /** about once a second: carry the share to links that joined or left the room, drop it when we leave */
  tick(now: number): void {
    if (now < this.checkT) return;
    this.checkT = now + 1000;
    if (!this.h.inMeet()) {
      if (this.from === SELF) {
        this.stop();
      } else if (this.from > 0) this.clear();
      return;
    }
    if (this.from > 0 && !this.h.inRoomWith(this.from)) this.clear();
    if (this.from === SELF) this.sync();
    else if (this.from === 0) for (const l of this.h.links()) this.afterAnswer(l);
  }

  private clear(): void {
    this.from = 0;
    this.video.srcObject = null;
    this.h.changed();
  }

  /** carry the share to a link now (a link just connected) */
  syncNow(): void {
    if (this.from === SELF) this.sync();
  }

  /** the other side cannot take our offer (it is over the signalling size cap): stop trying on this link */
  giveUp(l: ShareLink): void {
    l.vfail = SHARE_TRIES;
    l.vsent = false;
    if (l.vtx) l.vtx.direction = "recvonly";
    this.h.toast(`Could not show your screen to ${this.h.nick(l.id)}.`);
  }

  private capRate(l: ShareLink): void {
    const sender = l.vtx?.sender;
    if (!sender) return;
    try {
      const prm = sender.getParameters();
      if (!prm.encodings?.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = SCREEN_KBPS * 1000;
      prm.encodings[0].maxFramerate = SCREEN_FPS;
      // under pressure drop frames, never resolution: a blurry slide is unreadable, a slow one is fine
      prm.degradationPreference = "maintain-resolution";
      void sender.setParameters(prm).catch((e) => console.warn("[screen] rate cap", e));
    } catch (e) {
      console.warn("[screen] rate cap", e);
    }
  }

  private sync(): void {
    for (const l of this.h.links()) {
      const want = l.connected && this.h.canView(l.id) && this.h.inRoomWith(l.id) && l.vfail < SHARE_TRIES;
      if (want && !l.vsent) this.send(l);
      else if (!want && l.vsent) this.unsend(l);
    }
  }

  private send(l: ShareLink): void {
    const track = this.stream?.getVideoTracks()[0];
    if (!track || !this.stream) return;
    try {
      if (l.vtx) {
        l.vtx.direction = "sendonly";
        void l.vtx.sender.replaceTrack(track).catch((e) => console.warn("[screen] replaceTrack", e));
      } else {
        l.vtx = l.pc.addTransceiver(track, {
          direction: "sendonly",
          streams: [this.stream],
          sendEncodings: [{ maxBitrate: SCREEN_KBPS * 1000, maxFramerate: SCREEN_FPS }],
        });
        const vp8 = RTCRtpSender.getCapabilities?.("video")?.codecs.filter((c) => c.mimeType.toLowerCase() === "video/vp8");
        if (vp8?.length) l.vtx.setCodecPreferences(vp8);
      }
      l.vsent = true;
      this.h.renegotiate(l.id);
    } catch (e) {
      console.warn("[screen] send", e);
      l.vsent = false;
      if (++l.vfail === SHARE_TRIES) this.h.toast(`Could not show your screen to ${this.h.nick(l.id)}.`);
    }
  }

  private unsend(l: ShareLink): void {
    l.vsent = false;
    this.h.changed();
    if (!l.vtx) return;
    try {
      void l.vtx.sender.replaceTrack(null).catch((e) => console.warn("[screen] replaceTrack", e));
      // recvonly, not inactive: the link must stay able to carry the next presenter, whoever it is
      l.vtx.direction = "recvonly";
      this.h.renegotiate(l.id);
    } catch (e) {
      console.warn("[screen] unsend", e);
    }
  }
}
