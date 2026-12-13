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

/** what the share needs of a voice link (Peer in index.ts) */
export interface ShareLink {
  readonly id: number;
  readonly pc: RTCPeerConnection;
  connected: boolean;
  /** the video transceiver, once the link has one */
  vtx: RTCRtpTransceiver | null;
  /** we are sending our screen on this link */
  vsent: boolean;
}

export interface ScreenHost {
  links(): Iterable<ShareLink>;
  /** send a fresh offer on an existing link */
  renegotiate(id: number): void;
  /** we stand in the meeting room */
  inMeet(): boolean;
  /** that player stands in the meeting room */
  inRoomWith(id: number): boolean;
  nick(id: number): string;
  toast(text: string): void;
  /** the sharing state changed: redraw the voice panel and badge */
  changed(): void;
}

const SELF = -1;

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
  /** the picture for the wall screen, or null when nothing is being shared (or it has not produced a frame yet) */
  frame(): HTMLVideoElement | null {
    return this.from !== 0 && this.video.readyState >= 2 ? this.video : null;
  }
  who(): string {
    return this.from === SELF ? "You" : this.from > 0 ? this.h.nick(this.from) : "";
  }

  async start(): Promise<void> {
    if (!this.supported || !this.h.inMeet()) return;
    if (this.from !== 0) return this.h.toast(this.from === SELF ? "You are already sharing." : `${this.who()} is presenting. Wait for them to finish.`);
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: SCREEN_FPS }, width: { max: SCREEN_MAX_W } },
        audio: false,
      });
    } catch {
      return; // the player closed the picker, or the browser refused
    }
    const track = s.getVideoTracks()[0];
    if (!track || this.from !== 0 || !this.h.inMeet()) {
      for (const t of s.getTracks()) t.stop();
      return;
    }
    track.contentHint = "detail";
    track.addEventListener("ended", () => this.stop());
    this.stream = s;
    this.from = SELF;
    this.video.srcObject = s;
    void this.video.play().catch(() => undefined);
    this.stopT = window.setTimeout(() => {
      this.h.toast("Screen sharing stopped: ten minutes is the limit.");
      this.stop();
    }, SCREEN_MAX_MS);
    this.sync();
    this.h.changed();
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
    l.vtx = tx;
    this.afterAnswer(l);
  }

  /**
   * after a negotiation on a link: show the sharer's picture when it is live and they stand in the room with us,
   * clear it when the share ended (the video went inactive). A restarted share reuses the transceiver, so no new
   * track event comes.
   */
  afterAnswer(l: ShareLink): void {
    const dir = l.vtx?.currentDirection;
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
  }

  private clear(): void {
    this.from = 0;
    this.video.srcObject = null;
    this.h.changed();
  }

  private sync(): void {
    for (const l of this.h.links()) {
      const want = l.connected && this.h.inRoomWith(l.id);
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
        void l.vtx.sender.replaceTrack(track);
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
    } catch {
      l.vsent = false;
    }
  }

  private unsend(l: ShareLink): void {
    l.vsent = false;
    if (!l.vtx) return;
    try {
      void l.vtx.sender.replaceTrack(null);
      l.vtx.direction = "inactive";
      this.h.renegotiate(l.id);
    } catch {}
  }
}
