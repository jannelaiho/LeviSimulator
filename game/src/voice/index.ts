/**
 * Proximity voice chat between players. Lazy chunk, loaded by voice.feature.ts.
 *
 * Privacy (the hard requirement):
 *  - (voice2) Everyone listens by default (no microphone, no prompt); the microphone is only requested the first
 *    time the player tries to speak (hold T / the touch TALK pill / choosing open mic). Voice off in settings is remembered.
 *    Never for "Listen only". Push-to-talk by default (hold T; chat opens with Enter). Two listeners never connect.
 *  - No player's IP ever reaches another player: RTCPeerConnection runs with iceTransportPolicy "relay" (Cloudflare
 *    TURN), there is no trickle ICE, and every SDP passes filterSdp() before sending and after receiving (only
 *    `typ relay` candidates, raddr blanked, no address in c= / o=). If no relay candidate is gathered the
 *    connection is not made at all: there is no direct fallback. The server filters again (worker/voice.ts).
 *  - Audio is end-to-end DTLS-SRTP: neither Cloudflare's relay nor our server can hear it; nothing is recorded.
 *  - Voice off = every connection closed, microphone tracks stopped, the server refuses signalling to us.
 *  - Per-player mute (saved per character): a muted player gets no connection, no audio element, nothing.
 *
 * Connections: only to voice-on players within VOICE_CONNECT_M (dropped past VOICE_DROP_M), the 6 nearest, the
 * lower id offers. Spatial audio through the game's AudioContext (audio.e): distance falloff, panning, muffled
 * through a door (one inside, one out), silent across different interiors.
 */
import type * as THREE from "three";
import { audio } from "../audio";
import { voiceHook } from "../net/client";
import type { Net } from "../net";
import type { SimState } from "../sim";
import { registerAction } from "../player/actions";
import {
  tKeyAction,
  needsLink,
  filterSdp,
  pickPeers,
  tuneOpus,
  shrinkVideoSdp,
  videoSendonly,
  voiceGain,
  VOICE_CAP_SCREEN,
  VOICE_CAP_SHARE,
  VOICE_DROP_M,
  isMeetRoom,
  meetMicLive,
  meetMuteOnEntry,
  openMuteOnLeave,
  callHearsMic,
  voicePeerLimit,
  talkPill,
  type VoiceCand,
} from "./proto";
import { mountVoiceUi, type VoiceUi } from "./ui";
import { voiceApi } from "./flag";
import { SCREEN_SHARE_ENABLED } from "../flags";
import { ScreenShare, type ShareLink } from "./screen";
import { CallManager, type PhoneLike } from "./calls";
import type { CallVideo } from "./video";
import { SPEAK_LEVEL, newOnsetState, openMicStep } from "./speaking";
import { TalkIcons } from "./talkIcon";
import { voiceMutesKey } from "./mutes";

export type VoiceMode = "ptt" | "open" | "listen";
export type VoiceStatus = "off" | "starting" | "on" | "unavailable" | "resting" | "nomic" | "offline";

export interface VoiceOptions {
  net: Net;
  getState: () => SimState;
  active: () => boolean;
  /** outdoor door of an interior (world metres) */
  doorOf: (id: string) => { x: number; z: number } | null;
  camera: THREE.PerspectiveCamera;
  interiorTag: (id: number) => THREE.Sprite | null;
  profileId: () => string;
  phone?: () => PhoneLike | null;
  covered?: () => boolean;
  /** draws the other player on a phone call (voice/video.ts); absent = voice-only calls */
  video?: CallVideo;
}

interface Settings {
  on: boolean;
  off: boolean;
  mode: VoiceMode;
  deviceId: string;
  /** open-mic noise gate threshold (RMS 0..1) */
  gate: number;
  meetOpen: boolean;
}

const KEY = "levi.voice";
const OFFER_TIMEOUT_MS = 12_000;
const GATHER_MS = 4000;

function loadSettings(): Settings {
  const d: Settings = { on: true, off: false, mode: "ptt", deviceId: "", gate: 0.02, meetOpen: false };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const s = { ...d, ...raw };
    if (!["ptt", "open", "listen"].includes(s.mode)) s.mode = "ptt";
    s.off = raw.off ?? raw.on === false;
    s.on = !s.off;
    return s;
  } catch {
    return d;
  }
}

class Peer implements ShareLink {
  pc: RTCPeerConnection;
  tx: RTCRtpTransceiver | null = null;
  vtx: RTCRtpTransceiver | null = null;
  vsent = false;
  vfail = 0;
  /** a screen-share offer waits for the link to settle */
  redo = false;
  el: HTMLAudioElement | null = null;
  src: MediaStreamAudioSourceNode | null = null;
  lp: BiquadFilterNode | null = null;
  gain: GainNode | null = null;
  pan: PannerNode | null = null;
  ph: AudioNode[] = [];
  phGain: GainNode | null = null;
  sending = false;
  an: AnalyserNode | null = null;
  buf: Float32Array<ArrayBuffer> | null = null;
  speaking = 0;
  /** level of their voice as we hear it this frame (RMS 0..1), 0 when it does not reach us */
  level = 0;
  connected = false;
  sentAt = performance.now();
  closed = false;
  constructor(
    readonly id: number,
    ice: RTCIceServer[],
  ) {
    this.pc = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: "relay", bundlePolicy: "max-bundle", rtcpMuxPolicy: "require" });
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.pc.close();
    } catch {}
    for (const n of [this.src, this.lp, this.gain, this.pan, this.an, ...this.ph]) n?.disconnect();
    if (this.el) {
      this.el.pause();
      this.el.srcObject = null;
      this.el.remove();
    }
  }
}

export class VoiceSystem {
  readonly settings: Settings = loadSettings();
  status: VoiceStatus = "off";
  readonly voiceOn = new Set<number>();
  /** voice-on players whose client can show a shared screen (older clients are never sent video) */
  private screenCap = new Set<number>();
  readonly peers = new Map<number, Peer>();
  private mutes = new Set<string>();
  private mutesFor = "";
  private ice: RTCIceServer[] | null = null;
  private iceExp = 0;
  private iceAsked = 0;
  private iceWait = 0;
  private restT = 0;
  private mic: MediaStream | null = null;
  private micAn: AnalyserNode | null = null;
  private micSrc: MediaStreamAudioSourceNode | null = null;
  private micBuf: Float32Array<ArrayBuffer> | null = null;
  private readonly gate = newOnsetState();
  private ptt = false;
  readonly talkers = new Set<number>();
  private micAsking = false;
  micDenied = false;
  private hadMic = false;
  private sentTalker = -1;
  private sentTalkerT = 0;
  private touchTalk = false;
  meetMuted = false;
  openMuted = false;
  private wasInMeet = false;
  private selfVoiceT = 0;
  private talkingNow = false;
  private callOpen = false;
  private backoff = new Map<number, number>();
  private announcedFor = "";
  readonly share = new ScreenShare({
    links: () => this.peers.values(),
    renegotiate: (id) => void this.offer(id, false, true),
    inMeet: () => this.inMeet,
    canView: (id) => this.screenCap.has(id),
    inRoomWith: (id) => {
      const theirs = this.o.net.remotes.map.get(id)?.cur?.interior;
      return isMeetRoom(theirs) && theirs === this.o.getState().interior?.id;
    },
    selfId: () => this.o.net.selfId,
    ready: () => this.available(),
    nick: (id) => this.o.net.remotes.map.get(id)?.nick ?? `Player ${id}`,
    toast: (t) => this.ui.hint(t, true),
    changed: () => this.ui.refresh(),
  });
  private ui: VoiceUi;
  readonly icons: TalkIcons;
  private fakeLevels = new Map<number, number>();
  private fakeMicLevel: number | null = null;
  private tickT = 0;
  readonly wireLog: { dir: "out" | "in"; kind: string; sdp: string }[] = [];
  readonly calls: CallManager;

  constructor(private o: VoiceOptions) {
    voiceHook.on = (m) => this.onMessage(m);
    if (this.settings.on) this.status = "starting";
    this.icons = new TalkIcons({
      remotes: o.net.remotes.map,
      camera: o.camera,
      level: (id) => this.levelOf(id),
      interiorTag: o.interiorTag,
    });
    this.ui = mountVoiceUi(this);
    this.calls = new CallManager(this, () => o.phone?.() ?? null, o.profileId, o.video ?? null);
    this.bindKeys();
    document.addEventListener("visibilitychange", () => this.onVisibility());
    addEventListener("pagehide", () => this.disable(true));
    registerAction({
      id: "voice-mute",
      priority: 450,
      where: "both",
      focus: "mobile",
      label: (s) => {
        const t = this.facing(s);
        if (!t) return null;
        return this.isMuted(t.id) ? null : `Mute ${t.nick}'s voice`;
      },
      run: (s) => {
        const t = this.facing(s);
        if (!t) return false;
        this.setMuted(t.id, true);
      },
      aim: (s) => (this.facing(s) ? 1 : 0),
    });
    const loop = () => {
      requestAnimationFrame(loop);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  private caps(): number {
    // every client can watch a share; only one with the flag on can start one
    return VOICE_CAP_SCREEN | (SCREEN_SHARE_ENABLED ? VOICE_CAP_SHARE : 0);
  }

  available(): boolean {
    return this.settings.on && (this.status === "on" || this.status === "starting");
  }
  setTalking(on: boolean): void {
    if (this.meetOpenHere) {
      if (on) this.meetMuted = !this.meetMuted;
      return;
    }
    if (this.settings.mode === "open") {
      // open mic: a tap mutes and unmutes; before the microphone is open it asks for it, and never holds it open
      this.touchTalk = false;
      if (on) this.openMicPress();
      return;
    }
    this.touchTalk = on;
    if (on) this.tryTalk();
  }
  /** T, Talk or the chip with open mic: mute or unmute once the microphone is open, otherwise ask for it */
  private openMicPress(): void {
    if (this.mic) this.openMuted = !this.openMuted;
    else this.tryTalk();
  }
  /** a click or tap on the mic chip: mutes and unmutes the open mic, never opens the microphone */
  toggleOpenMute(): void {
    if (this.settings.on && this.settings.mode === "open" && this.mic && !this.meetOpenHere) this.openMuted = !this.openMuted;
  }
  get talkPill(): "talk" | "mute" | "unmute" {
    return talkPill(this.meetOpenHere, this.settings.mode, !!this.mic, this.openMuted);
  }
  get covered(): boolean {
    return this.o.covered?.() ?? false;
  }
  get isTalker(): boolean {
    return !!this.mic && this.settings.mode !== "listen";
  }
  /** links to nearby listeners are wanted: we speak, or we share a screen (a share needs links even without a mic) */
  private get wantsLinks(): boolean {
    return this.isTalker || this.share.sharing;
  }
  private tryTalk(): void {
    if (!this.settings.on || this.settings.mode === "listen" || this.mic || this.micAsking || this.micDenied) return;
    this.micAsking = true;
    audio.start();
    void this.openMic().then((ok) => {
      this.micAsking = false;
      if (!ok) {
        this.micDenied = true;
        this.ptt = this.touchTalk = false;
        this.ui.hint("No microphone: you can still listen. Sound & settings has the voice options.");
      }
      this.ui.refresh();
    });
  }
  private wasInRoom = false;
  get inMeet(): boolean {
    return this.o.active() && isMeetRoom(this.o.getState().interior?.id);
  }
  get touchHeld(): boolean {
    return this.touchTalk;
  }
  get meetOpenHere(): boolean {
    return this.inMeet && this.settings.meetOpen && this.settings.on && this.settings.mode !== "listen";
  }
  setMeetOpen(on: boolean): void {
    this.settings.meetOpen = on;
    this.save();
    this.meetMuted = false;
    if (on) {
      if (this.micDenied && !this.mic) this.micDenied = false;
      this.tryTalk();
    }
    this.ui.refresh();
  }
  /** everyone talking right now (~300 ms): remote ids, plus our own id while we transmit voice */
  speaking(): ReadonlySet<number> {
    const now = performance.now(),
      out = new Set<number>();
    for (const [id, p] of this.peers) if (now - p.speaking < 300) out.add(id);
    if (this.talkingNow && now - this.selfVoiceT < 300 && this.o.net.selfId) out.add(this.o.net.selfId);
    return out;
  }
  talking(id: number): boolean {
    const now = performance.now();
    if (id === this.o.net.selfId) return this.talkingNow && now - this.selfVoiceT < 300;
    const p = this.peers.get(id);
    return !!p && now - p.speaking < 300;
  }

  /** level of a player's voice as it reaches us this frame (RMS 0..1) */
  private levelOf(id: number): number {
    return this.fakeLevels.get(id) ?? this.peers.get(id)?.level ?? 0;
  }
  /** Tests only: pretend a player's voice reaches us at this level (RMS 0..1), or null to go back to the real audio. */
  simulateLevel(id: number, rms: number | null): void {
    if (rms === null) this.fakeLevels.delete(id);
    else this.fakeLevels.set(id, rms);
  }

  /** Tests only: pretend our own open microphone hears this level (RMS 0..1), or null to go back to the real one. */
  simulateMicLevel(rms: number | null): void {
    this.fakeMicLevel = rms;
  }

  get net(): Net {
    return this.o.net;
  }
  get inTrip(): boolean {
    return this.o.active();
  }
  callMic(): void {
    if (this.micDenied && !this.mic) this.micDenied = false;
    this.tryTalk();
  }
  callCanSend(): boolean {
    return this.isTalker || this.micAsking;
  }
  get transmitting(): boolean {
    return this.talkingNow;
  }
  get canTalk(): boolean {
    return this.settings.mode !== "listen";
  }

  /** Voice chat back on (settings tick: a user gesture). Open mic asks for the microphone now; otherwise it waits. */
  async enable(mode: VoiceMode = this.settings.mode): Promise<void> {
    this.settings.mode = mode;
    audio.start();
    this.status = "starting";
    this.micDenied = false;
    this.announcedFor = "";
    this.settings.on = true;
    this.settings.off = false;
    this.save();
    if (mode === "open") this.tryTalk();
    // announce now so a call accepted right after still finds us on the server's voice list
    this.tick(performance.now());
    this.ui.refresh();
  }

  disable(keepSetting = false): void {
    this.calls.hangup();
    this.share.reset();
    for (const p of this.peers.values()) p.close();
    this.peers.clear();
    this.closeMic();
    this.ice = null;
    this.iceExp = 0;
    if (this.announcedFor) this.o.net.client.send(["a", 0]);
    this.announcedFor = "";
    if (!keepSetting) {
      this.settings.on = false;
      this.settings.off = true;
      this.save();
    }
    this.talkers.clear();
    this.sentTalker = -1;
    this.status = "off";
    this.ui.live(false, false);
    this.ui.refresh();
  }

  async setMode(mode: VoiceMode): Promise<void> {
    if (mode === this.settings.mode) return;
    this.settings.mode = mode;
    this.save();
    if (!this.settings.on) return;
    if (mode === "listen") this.closeMic();
    else if (mode === "open") (this.micDenied = false), this.tryTalk();
    this.share.reset();
    for (const p of this.peers.values()) p.close();
    this.peers.clear();
    this.ui.refresh();
  }

  async setDevice(id: string): Promise<void> {
    this.settings.deviceId = id;
    this.save();
    if (this.mic) {
      this.closeMic();
      await this.openMic();
      for (const p of this.peers.values()) p.sending = false;
    }
  }

  isMuted(id: number): boolean {
    const r = this.o.net.remotes.map.get(id);
    return !!r && this.loadMutes().has(r.nick.toLowerCase());
  }
  setMuted(id: number, on: boolean): void {
    const r = this.o.net.remotes.map.get(id);
    if (!r) return;
    const m = this.loadMutes();
    if (on) m.add(r.nick.toLowerCase());
    else m.delete(r.nick.toLowerCase());
    try {
      localStorage.setItem(this.mutesKey(), JSON.stringify([...m]));
    } catch {}
    if (on) this.drop(id, true);
    this.ui.refresh();
  }

  roster(): { id: number; nick: string; d: number; connected: boolean; muted: boolean }[] {
    const out: { id: number; nick: string; d: number; connected: boolean; muted: boolean }[] = [];
    const st = this.o.getState();
    for (const id of this.voiceOn) {
      const r = this.o.net.remotes.map.get(id);
      if (!r) continue;
      out.push({ id, nick: r.nick, d: this.dist(st, id).d, connected: !!this.peers.get(id)?.connected, muted: this.isMuted(id) });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  async devices(): Promise<MediaDeviceInfo[]> {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
    } catch {
      return [];
    }
  }

  private micTrack(): MediaStreamTrack | null {
    return this.mic?.getAudioTracks()[0] ?? null;
  }

  private async openMic(): Promise<boolean> {
    if (this.mic) return true;
    try {
      const as = (navigator as { audioSession?: { type: string } }).audioSession;
      if (as) as.type = "play-and-record";
      const dev = this.settings.deviceId;
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, ...(dev ? { deviceId: { exact: dev } } : {}) },
        video: false,
      });
    } catch {
      if (this.settings.deviceId) {
        this.settings.deviceId = "";
        return this.openMic();
      }
      return false;
    }
    audio.start();
    const ctx = audio.e?.ctx as AudioContext | undefined;
    if (ctx && "createMediaStreamSource" in ctx) {
      try {
        this.micSrc = ctx.createMediaStreamSource(this.mic);
        this.micAn = ctx.createAnalyser();
        this.micAn.fftSize = 512;
        this.micBuf = new Float32Array(new ArrayBuffer(512 * 4));
        this.micSrc.connect(this.micAn); // analyser only: never to the speakers
      } catch {
        this.micAn = null;
      }
    }
    return true;
  }

  private closeMic(): void {
    this.micSrc?.disconnect();
    this.micAn?.disconnect();
    this.micSrc = this.micAn = null;
    if (this.mic) for (const t of this.mic.getTracks()) t.stop();
    this.mic = null;
    this.talkingNow = false;
    const as = (navigator as { audioSession?: { type: string } }).audioSession;
    if (as) as.type = "auto";
  }

  private bindKeys(): void {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    };
    // (the touch Chat button sends a synthetic KeyT: that stays chat), never while typing in a field.
    addEventListener(
      "keydown",
      (e) => {
        if (e.code !== "KeyT" || typing(e) || !e.isTrusted) return;
        const act = tKeyAction(true, e.isTrusted, this.settings.on && this.status !== "off", this.settings.mode, this.micDenied);
        if (act === "chat") return;
        e.preventDefault();
        if (this.meetOpenHere && act === "talk") {
          if (!e.repeat) this.meetMuted = !this.meetMuted;
          return;
        }
        if (act === "talk" && this.settings.mode === "open") {
          if (!e.repeat && this.o.active()) this.openMicPress();
          return;
        }
        if (act === "talk" && this.o.active()) {
          this.ptt = true;
          if (!e.repeat) this.tryTalk();
        }
      },
      true,
    );
    addEventListener(
      "keyup",
      (e) => {
        if (e.code === "KeyT") this.ptt = false;
      },
      true,
    );
    addEventListener("blur", () => (this.ptt = false));
    addEventListener("pagehide", () => (this.ptt = false));
    document.addEventListener("focusin", (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) this.ptt = false;
    });
  }

  private frame(): void {
    const now = performance.now();
    this.icons.update(now);
    const inRoom = this.inMeet;
    if (inRoom !== this.wasInRoom) (this.wasInRoom = inRoom), this.ui.refresh();
    this.ui.cover(this.covered);
    const on = this.settings.on && this.status !== "off";
    if (!on) return this.share.reset();
    // a wheel tap holds the mic open: let go of it when the trip ends or a menu or the phone covers the game
    if (this.touchTalk && (!this.o.active() || this.covered)) this.touchTalk = false;
    if (!this.o.active()) {
      this.share.reset();
      if (this.peers.size) for (const id of [...this.peers.keys()]) this.drop(id, true);
      this.talkingNow = false;
      this.ui.live(false, false);
      return;
    }
    this.share.tick(now);
    const inMeet = this.meetOpenHere;
    if (inMeet !== this.wasInMeet) {
      this.wasInMeet = inMeet;
      if (!inMeet) this.openMuted = openMuteOnLeave(this.settings.mode, this.meetMuted, this.openMuted);
      this.meetMuted = inMeet && meetMuteOnEntry(this.settings.mode, this.openMuted);
      this.ptt = this.touchTalk = false;
      if (inMeet) this.tryTalk();
    }
    let talk = false;
    let rmsSelf = 0;
    if (this.mic && this.micAn && this.micBuf) {
      this.micAn.getFloatTimeDomainData(this.micBuf);
      for (const v of this.micBuf) rmsSelf += v * v;
      rmsSelf = Math.sqrt(rmsSelf / this.micBuf.length);
      if (this.fakeMicLevel !== null) rmsSelf = this.fakeMicLevel;
      if (rmsSelf > this.settings.gate) this.selfVoiceT = now;
    }
    if (meetMicLive(inMeet, true, this.meetMuted, !!this.mic)) talk = true;
    else if (this.mic && this.settings.mode !== "listen") {
      if (this.settings.mode === "ptt") talk = this.ptt || this.touchTalk;
      else {
        const voiced = this.micAn && this.micBuf ? openMicStep(this.gate, rmsSelf, this.settings.gate, this.ptt || this.touchTalk, now) : true;
        talk = voiced && !this.openMuted;
      }
    }
    this.talkingNow = talk;
    // per connection: a live call partner hears the open mic (unless muted on the call); others only while talking
    const cps = this.calls.livePeers;
    this.callOpen = callHearsMic(!!this.mic, this.settings.mode, this.calls.muted, inMeet, this.meetMuted, this.openMuted);
    const callSend = cps.size > 0 && this.callOpen;
    for (const p of this.peers.values()) {
      const want = this.sendsTo(cps.has(p.id));
      if (want === p.sending || !p.tx || p.closed) continue;
      p.sending = want;
      void p.tx.sender.replaceTrack(want ? this.micTrack() : null).catch(() => undefined);
    }
    this.ui.live(!!this.mic, talk || callSend);
    this.spatial();
    if (now - this.tickT > 250) {
      this.tickT = now;
      this.tick(now);
    }
  }

  private sendsTo(callPartner: boolean): boolean {
    return !!this.mic && (this.talkingNow || (callPartner && this.callOpen));
  }
  wouldSend(callPartner: boolean): boolean {
    return this.sendsTo(callPartner);
  }

  private tick(now: number): void {
    const net = this.o.net;
    if (!net.client.isOnline || !net.selfId) {
      if (this.peers.size) for (const id of [...this.peers.keys()]) this.drop(id, false);
      if (this.status === "on") this.status = "offline";
      this.announcedFor = "";
      return;
    }
    const sess = `${net.client.room}:${net.selfId}`;
    if (this.announcedFor !== sess) {
      this.announcedFor = sess;
      this.voiceOn.clear();
      this.screenCap.clear();
      this.share.reset();
      for (const p of this.peers.values()) p.close();
      this.peers.clear();
      this.ice = null;
      this.talkers.clear();
      this.sentTalker = -1;
      this.sentTalkerT = now;
      net.client.send(["a", 1, this.wantsLinks ? 1 : 0, this.caps()]);
      this.iceAsked = 0;
      if (this.status === "starting" || this.status === "offline") (this.status = "on"), this.ui.refresh();
    }
    const talker = this.wantsLinks ? 1 : 0;
    if (talker !== this.sentTalker && now - this.sentTalkerT > 2000) {
      this.sentTalkerT = now;
      net.client.send(["a", 1, talker, this.caps()]);
    }
    for (const id of this.voiceOn) if (!net.remotes.map.has(id)) this.voiceOn.delete(id), this.screenCap.delete(id), this.talkers.delete(id);
    // who to be connected to: voice-on players in range, only where one of us is a talker. Two listeners
    // never connect, so a room where nobody speaks uses no relay at all (and mints no credentials).
    const st = this.o.getState();
    const cands: VoiceCand[] = [];
    for (const id of this.voiceOn) {
      if (this.isMuted(id) || !needsLink(!!talker, this.talkers.has(id))) continue;
      cands.push({ id, d: this.dist(st, id).d });
    }
    // a group call's extra players come out of the proximity allowance, so a client never holds more than the
    // relay budget reserved per credential (the limit plus one call partner)
    const cps = this.calls.livePeers;
    const near = pickPeers(
      cands.filter((c) => !cps.has(c.id)),
      new Set([...this.peers.keys()].filter((id) => !cps.has(id))),
      Math.max(1, voicePeerLimit(st.interior?.id) - Math.max(0, cps.size - 1)),
    );
    const want = near;
    for (const cp of cps) if (this.voiceOn.has(cp) && !this.isMuted(cp)) want.add(cp);
    if ((want.size || this.peers.size) && (!this.ice || now > this.iceExp - 180_000) && now - this.iceAsked > 20_500 && now > this.restT) {
      this.iceAsked = now;
      this.iceWait = now;
      net.client.send(["i"]);
    }
    if (this.iceWait && now - this.iceWait > 8000 && !this.ice) {
      this.iceWait = 0;
      this.status = "unavailable"; // no answer: an old server
      this.ui.refresh();
    }
    if (!this.ice) return;
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id, true);
    for (const id of want) {
      const p = this.peers.get(id);
      if (p) {
        if (!p.connected && now - p.sentAt > OFFER_TIMEOUT_MS) this.drop(id, true, 15_000);
        continue;
      }
      if (net.selfId < id && now > (this.backoff.get(id) ?? 0)) void this.offer(id);
    }
  }

  private dist(st: SimState, id: number): { d: number; muffled: boolean; x: number; y: number; z: number; same: boolean } {
    const r = this.o.net.remotes.map.get(id);
    const c = r?.cur;
    const far = { d: Infinity, muffled: true, x: 0, y: 0, z: 0, same: false };
    if (!c) return far;
    const mine = st.interior?.id ?? "";
    const theirs = c.interior ?? "";
    const p = st.interior ? st.interior : st.player;
    if (mine === theirs) return { d: Math.hypot(c.x - p.x, c.z - p.z), muffled: false, x: c.x, y: c.y + 1.6, z: c.z, same: true };
    if (mine && theirs) return far;
    if (theirs) {
      const door = this.o.doorOf(theirs);
      if (!door) return far;
      return { d: Math.hypot(door.x - p.x, door.z - p.z) + 4, muffled: true, x: door.x, y: st.player.y + 1.6, z: door.z, same: false };
    }
    const door = this.o.doorOf(mine);
    if (!door) return far;
    return { d: Math.hypot(c.x - door.x, c.z - door.z) + 4, muffled: true, x: p.x, y: (p as { y?: number }).y ?? 0, z: p.z, same: false };
  }

  private spatial(): void {
    const st = this.o.getState();
    const ctx = audio.e?.ctx;
    const t = ctx?.currentTime ?? 0;
    for (const [id, p] of this.peers) {
      const g = this.dist(st, id);
      const call = this.calls.livePeers.has(id); // the call partner: phone audio only, never doubled by the positional path
      const meet = g.same && isMeetRoom(st.interior?.id);
      const k = call ? 0 : meet ? 1 : voiceGain(g.d, g.muffled);
      p.phGain?.gain.setTargetAtTime(call ? 1.4 : 0, t, 0.05);
      if (p.gain && ctx) {
        p.gain.gain.setTargetAtTime(k, t, 0.08);
        p.lp!.frequency.setTargetAtTime(g.muffled ? 900 : 18000, t, 0.1);
        const pn = p.pan!;
        if (pn.positionX) {
          pn.positionX.setTargetAtTime(g.x, t, 0.05);
          pn.positionY.setTargetAtTime(g.y, t, 0.05);
          pn.positionZ.setTargetAtTime(g.z, t, 0.05);
        } else pn.setPosition(g.x, g.y, g.z);
      } else if (p.el && !p.el.muted) p.el.volume = call ? 1 : Math.min(1, k);
      let lvl = 0;
      if (p.an && p.buf) {
        p.an.getFloatTimeDomainData(p.buf);
        for (const v of p.buf) lvl += v * v;
        lvl = Math.sqrt(lvl / p.buf.length);
      }
      p.speaking = lvl > SPEAK_LEVEL ? performance.now() : p.speaking;
      p.level = k > 0 || call ? lvl : 0;
    }
  }

  private newPeer(id: number, answerer = false): Peer | null {
    if (!this.ice) return null;
    const p = new Peer(id, this.ice);
    this.peers.set(id, p);
    // sendrecv unless "listen only": with no microphone yet the sender has no track and sends nothing;
    // before setRemoteDescription is never matched to the offer's m-line, so its sender would go nowhere
    if (!answerer) this.useTransceiver(p, p.pc.addTransceiver("audio", { direction: this.settings.mode !== "listen" ? "sendrecv" : "recvonly" }));
    p.pc.ontrack = (e) => {
      if (e.track.kind === "video") return this.share.onTrack(p, e.transceiver);
      this.attachRemote(p, e.streams[0] ?? new MediaStream([e.track]));
    };
    p.pc.onconnectionstatechange = () => {
      const s = p.pc.connectionState;
      if (s === "connected") {
        p.connected = true;
        this.capBitrate(p);
        this.ui.refresh();
        this.share.syncNow();
      } else if (s === "failed" || s === "closed") this.drop(id, s === "failed", 10_000);
    };
    return p;
  }

  private useTransceiver(p: Peer, tx: RTCRtpTransceiver): void {
    p.tx = tx;
    const send = this.settings.mode !== "listen";
    tx.direction = send ? "sendrecv" : "recvonly";
    try {
      const opus = RTCRtpReceiver.getCapabilities?.("audio")?.codecs.filter((c) => c.mimeType.toLowerCase() === "audio/opus");
      if (opus?.length) p.tx.setCodecPreferences(opus);
    } catch {}
    p.sending = false;
  }

  private capBitrate(p: Peer): void {
    try {
      const s = p.tx?.sender;
      if (!s) return;
      const prm = s.getParameters();
      if (!prm.encodings?.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = 28_000;
      void s.setParameters(prm).catch(() => undefined);
    } catch {}
  }

  private attachRemote(p: Peer, stream: MediaStream): void {
    if (p.closed || p.el) return;
    const el = document.createElement("audio");
    el.className = "vc-remote";
    el.autoplay = true;
    el.srcObject = stream;
    el.style.display = "none";
    document.body.append(el);
    p.el = el;
    const ctx = audio.e?.ctx as AudioContext | undefined;
    if (ctx && "createMediaStreamSource" in ctx && audio.e) {
      try {
        el.muted = true;
        p.src = ctx.createMediaStreamSource(stream);
        p.lp = ctx.createBiquadFilter();
        p.lp.type = "lowpass";
        p.lp.frequency.value = 18000;
        p.gain = ctx.createGain();
        p.gain.gain.value = 0;
        p.pan = ctx.createPanner();
        p.pan.panningModel = "equalpower";
        p.pan.distanceModel = "linear";
        p.pan.rolloffFactor = 0;
        p.an = ctx.createAnalyser();
        p.an.fftSize = 512;
        p.buf = new Float32Array(new ArrayBuffer(512 * 4));
        p.src.connect(p.an);
        p.src.connect(p.lp).connect(p.gain).connect(p.pan).connect(audio.e.master);
        // phone path (silent unless this is the call partner): 300-3400 Hz, light compression, centred
        const hp = ctx.createBiquadFilter(),
          lp2 = ctx.createBiquadFilter(),
          comp = ctx.createDynamicsCompressor();
        hp.type = "highpass";
        hp.frequency.value = 300;
        lp2.type = "lowpass";
        lp2.frequency.value = 3400;
        comp.threshold.value = -24;
        comp.ratio.value = 3;
        p.phGain = ctx.createGain();
        p.phGain.gain.value = 0;
        p.ph = [hp, lp2, comp, p.phGain];
        p.src.connect(hp).connect(lp2).connect(comp).connect(p.phGain).connect(audio.e.master);
      } catch {
        el.muted = false;
        p.gain = null;
      }
    }
    void el.play().catch(() => undefined);
  }

  private drop(id: number, bye: boolean, backoffMs = 0): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    this.share.linkGone(id);
    p.close();
    if (bye) this.o.net.client.send(["d", id, "b"]);
    if (backoffMs && this.calls.livePeers.has(id)) backoffMs = Math.min(backoffMs, 3000);
    if (backoffMs) this.backoff.set(id, performance.now() + backoffMs);
    this.ui.refresh();
  }

  private async gathered(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === "complete") return;
    await new Promise<void>((res) => {
      const t = setTimeout(res, GATHER_MS);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState === "complete") clearTimeout(t), res();
      });
    });
  }

  /** filtered local SDP, or null when there is no relay candidate (then nothing is sent: never a direct path) */
  private localSdp(p: Peer): string | null {
    const raw = p.pc.localDescription?.sdp;
    const f = raw ? filterSdp(shrinkVideoSdp(tuneOpus(raw))) : null;
    return f && f.relay > 0 ? f.sdp : null;
  }

  private async offer(id: number, restart = false, again = false): Promise<void> {
    let p = this.peers.get(id);
    if (p && !restart && !again) return;
    if (again && !p) return;
    if (p && again && p.pc.signalingState !== "stable") return void (p.redo = true);
    if (!p) p = this.newPeer(id) ?? undefined;
    if (!p) return;
    p.sentAt = performance.now();
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer(restart ? { iceRestart: true } : undefined));
      await this.gathered(p.pc);
      if (p.closed) return;
      const sdp = this.localSdp(p);
      if (!sdp && again && p.vsent) {
        // a video offer too big for the signalling cap: leave the voice link alone and give up on the picture
        if (p.pc.signalingState === "have-local-offer") await p.pc.setLocalDescription({ type: "rollback" });
        return this.share.giveUp(p);
      }
      if (!sdp) return this.drop(id, false, 30_000);
      this.sendSignal(id, "o", sdp);
    } catch {
      this.drop(id, true, 15_000);
    }
  }

  private sendSignal(id: number, kind: "o" | "a", sdp: string): void {
    this.wireLog.push({ dir: "out", kind, sdp });
    if (this.wireLog.length > 50) this.wireLog.shift();
    this.o.net.client.send(["d", id, kind, sdp, ...this.viaCall(id)]);
  }

  /** signalling to the live call partner says so: the server then skips the range check for this pair */
  private viaCall(id: number): string[] {
    return id && this.calls.livePeers.has(id) ? ["c"] : [];
  }

  private onMessage(m: unknown[]): void {
    switch (m[0]) {
      case "Z":
        return this.calls.onMessage(m);
      case "A": {
        const id = m[1];
        if (typeof id !== "number") return;
        if (id === this.o.net.selfId) {
          this.sentTalker = m[2] === 1 && m[3] === 1 ? 1 : 0;
          return;
        }
        if (m[2] === 1) {
          this.voiceOn.add(id);
          if (typeof m[4] === "number" && m[4] & VOICE_CAP_SCREEN) this.screenCap.add(id);
          else this.screenCap.delete(id);
          if (m[3] === 1) this.talkers.add(id);
          else this.talkers.delete(id);
        } else {
          this.voiceOn.delete(id);
          this.screenCap.delete(id);
          this.talkers.delete(id);
          this.drop(id, false);
        }
        this.ui.refresh();
        return;
      }
      case "I": {
        this.iceWait = 0;
        if (m[1] === 1 && Array.isArray(m[2])) {
          this.ice = m[2] as RTCIceServer[];
          this.iceExp = performance.now() + (typeof m[3] === "number" ? m[3] : 600) * 1000;
          for (const p of this.peers.values()) {
            try {
              p.pc.setConfiguration({ iceServers: this.ice, iceTransportPolicy: "relay", bundlePolicy: "max-bundle", rtcpMuxPolicy: "require" });
            } catch {
              continue;
            }
            if (this.o.net.selfId < p.id) void this.offer(p.id, true);
            else this.o.net.client.send(["d", p.id, "r", "", ...this.viaCall(p.id)]);
          }
          if (this.status !== "on") this.status = "on";
        } else {
          const why = String(m[2]);
          if (why === "resting") (this.status = "resting"), (this.restT = performance.now() + 10 * 60_000);
          else if (why === "unavailable") (this.status = "unavailable"), (this.restT = performance.now() + 10 * 60_000);
          else if (why === "off") this.announcedFor = "";
          if (why === "resting" || why === "unavailable") {
            for (const id of [...this.peers.keys()]) this.drop(id, true);
            this.ice = null;
          }
        }
        this.ui.refresh();
        return;
      }
      case "D": {
        const from = m[1],
          kind = m[2],
          sdp = m[3];
        if (typeof from !== "number" || typeof kind !== "string") return;
        if (!this.settings.on || !this.o.active()) return;
        if (kind === "b") return this.drop(from, false, 5000);
        if (kind === "r") {
          if (this.peers.has(from) && this.o.net.selfId < from) void this.offer(from, true);
          return;
        }
        if (kind === "o" || kind === "a") {
          if (typeof sdp !== "string") return;
          this.wireLog.push({ dir: "in", kind, sdp });
          if (this.wireLog.length > 50) this.wireLog.shift();
          void this.onSdp(from, kind, sdp);
        }
        return;
      }
    }
  }

  private async onSdp(from: number, kind: "o" | "a", raw: string): Promise<void> {
    const f = filterSdp(raw);
    if (!f || f.relay === 0) return;
    if (kind === "a") {
      const p = this.peers.get(from);
      if (!p || p.pc.signalingState !== "have-local-offer") return;
      try {
        await p.pc.setRemoteDescription({ type: "answer", sdp: f.sdp });
        this.share.afterAnswer(p);
        if (p.redo && !p.closed && this.peers.get(from) === p) (p.redo = false), void this.offer(from, false, true);
      } catch {
        this.drop(from, true, 15_000);
      }
      return;
    }
    // an offer: only from a voice-on player we want right now (near, not muted, under the cap)
    if (this.isMuted(from) || !this.ice) return void this.o.net.client.send(["d", from, "b"]);
    if (!this.peers.has(from) && !this.calls.livePeers.has(from)) {
      const st = this.o.getState();
      const cands: VoiceCand[] = [];
      for (const id of new Set([...this.voiceOn, from]))
        if (!this.isMuted(id) && (this.wantsLinks || this.talkers.has(id) || id === from)) cands.push({ id, d: this.dist(st, id).d });
      const want = pickPeers(cands, new Set([...this.peers.keys(), from]), voicePeerLimit(st.interior?.id));
      if (!want.has(from) || this.dist(st, from).d > VOICE_DROP_M) return void this.o.net.client.send(["d", from, "b"]);
    }
    let p = this.peers.get(from);
    const fresh = !p;
    if (!p) p = this.newPeer(from, true) ?? undefined;
    if (!p) return;
    p.sentAt = performance.now();
    try {
      await p.pc.setRemoteDescription({ type: "offer", sdp: f.sdp });
      if (fresh || !p.tx) {
        const tx = p.pc.getTransceivers().find((t) => t.receiver.track.kind === "audio");
        if (!tx) return this.drop(from, true, 15_000);
        this.useTransceiver(p, tx);
      }
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      await this.gathered(p.pc);
      if (p.closed) return;
      const sdp = this.localSdp(p);
      if (!sdp) return this.drop(from, true, 30_000);
      this.sendSignal(from, "a", sdp);
      this.share.afterAnswer(p, videoSendonly(f.sdp));
      if (p.redo && !p.closed && this.peers.get(from) === p) (p.redo = false), void this.offer(from, false, true);
    } catch {
      this.drop(from, true, 15_000);
    }
  }

  private onVisibility(): void {
    if (!this.settings.on) return;
    if (document.hidden) {
      this.hadMic = !!this.mic;
      this.share.reset();
      this.calls.hangup();
      for (const id of [...this.peers.keys()]) this.drop(id, true);
      this.closeMic();
      this.ptt = this.touchTalk = false;
      this.ui.live(false, false);
    } else if (this.settings.mode === "open" && this.hadMic) this.tryTalk();
  }

  private facing(s: SimState): { id: number; nick: string } | null {
    if (!this.settings.on) return null;
    const p = s.interior ?? s.player;
    let best: { id: number; nick: string } | null = null,
      bd = 3;
    for (const id of this.peers.keys()) {
      const r = this.o.net.remotes.map.get(id);
      const c = r?.cur;
      if (!r || !c || (c.interior ?? "") !== (s.interior?.id ?? "")) continue;
      const dx = c.x - p.x,
        dz = c.z - p.z,
        d = Math.hypot(dx, dz);
      const yaw = s.interior ? s.interior.yaw : s.player.yaw;
      const dot = d > 0 ? (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d : 1;
      if (d < bd && dot > 0.8) (bd = d), (best = { id, nick: r.nick });
    }
    return best;
  }

  private mutesKey(): string {
    return voiceMutesKey(this.o.profileId());
  }
  private loadMutes(): Set<string> {
    const k = this.mutesKey();
    if (k !== this.mutesFor) {
      this.mutesFor = k;
      try {
        this.mutes = new Set((JSON.parse(localStorage.getItem(k) ?? "[]") as unknown[]).filter((x): x is string => typeof x === "string"));
      } catch {
        this.mutes = new Set();
      }
    }
    return this.mutes;
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.settings));
    } catch {}
  }
}

export function installVoice(o: VoiceOptions): VoiceSystem {
  const v = new VoiceSystem(o);
  voiceApi.setTalking = (on) => v.setTalking(on);
  voiceApi.available = () => v.available() && v.canTalk;
  voiceApi.talkPill = () => v.talkPill;
  voiceApi.touchTalking = () => v.touchHeld;
  voiceApi.inOpenMeeting = () => v.meetOpenHere;
  voiceApi.roomOpenMic = { get: () => v.settings.meetOpen, set: (on) => v.setMeetOpen(on) };
  voiceApi.talking = (id) => v.talking(id);
  voiceApi.speaking = () => v.speaking();
  voiceApi.screen = v.share;
  if (import.meta.env.DEV || location.search.includes("debug")) Object.assign(window, { __leviVoice: v });
  return v;
}
