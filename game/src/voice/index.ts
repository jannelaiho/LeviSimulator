/**
 * (voice) Proximity voice chat between players. Lazy chunk (main.ts imports it only when VOICE_ENABLED).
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
  voiceGain,
  VOICE_DROP_M,
  VOICE_MEET_ROOM,
  meetMicLive,
  meetMuteOnEntry,
  openMuteOnLeave,
  voicePeerLimit,
  talkPill,
  type VoiceCand,
} from "./proto";
import { mountVoiceUi, type VoiceUi } from "./ui";
import { voiceApi } from "./flag";
import { CallManager, type PhoneLike } from "./calls"; // (call)
import { SPEAK_LEVEL, newOnsetState, openMicStep } from "./speaking";
import { TalkIcons } from "./talkIcon";

export type VoiceMode = "ptt" | "open" | "listen";
export type VoiceStatus = "off" | "starting" | "on" | "unavailable" | "resting" | "nomic" | "offline";

export interface VoiceOptions {
  net: Net;
  getState: () => SimState;
  /** in a trip (not the title / intro) */
  active: () => boolean;
  /** outdoor door of an interior (world metres) */
  doorOf: (id: string) => { x: number; z: number } | null;
  /** the game camera (indoors too): the speaking mark keeps a minimum size on screen */
  camera: THREE.PerspectiveCamera;
  /** a remote player's name tag in the interior we are in (the speaking mark rides on it) */
  interiorTag: (id: number) => THREE.Sprite | null;
  /** the character being played (mutes are saved per character) */
  profileId: () => string;
  /** (call) the in-game phone (created after voice is installed: a getter) */
  phone?: () => PhoneLike | null;
  /** a menu or the phone covers the game: the mic chip stops taking clicks */
  covered?: () => boolean;
}

interface Settings {
  on: boolean;
  /** (voice2) the player turned voice chat off (persisted): no credentials, no connections at all */
  off: boolean;
  mode: VoiceMode;
  deviceId: string;
  /** open-mic noise gate threshold (RMS 0..1) */
  gate: number;
  /** (meetroom) open mic while inside the meeting room (default off) */
  meetOpen: boolean;
}

const KEY = "levi.voice";
const OFFER_TIMEOUT_MS = 12_000;
const GATHER_MS = 4000;

function loadSettings(): Settings {
  // (voice2) everyone is in voice chat as a listener by default; the microphone waits until the player tries to speak
  const d: Settings = { on: true, off: false, mode: "ptt", deviceId: "", gate: 0.02, meetOpen: false }; // (meetroom) meetOpen
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const s = { ...d, ...raw };
    if (!["ptt", "open", "listen"].includes(s.mode)) s.mode = "ptt";
    // an explicit "off" (also the old opt-in build's saved on: false) is respected
    s.off = raw.off ?? raw.on === false;
    s.on = !s.off;
    return s;
  } catch {
    return d;
  }
}

class Peer {
  pc: RTCPeerConnection;
  tx: RTCRtpTransceiver | null = null;
  el: HTMLAudioElement | null = null;
  src: MediaStreamAudioSourceNode | null = null;
  lp: BiquadFilterNode | null = null;
  gain: GainNode | null = null;
  pan: PannerNode | null = null;
  /** (call) phone path for a call partner: band-pass 300-3400 Hz, compressor, not positional */
  ph: AudioNode[] = [];
  phGain: GainNode | null = null;
  /** (call) the microphone is on this connection's sender */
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
    } catch {
      /* closed */
    }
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
  /** players who announced voice on */
  readonly voiceOn = new Set<number>();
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
  /** (voice2) players who have a microphone open (only pairs with at least one talker connect) */
  readonly talkers = new Set<number>();
  /** (voice2) microphone request in flight / refused this session (then listen only, no nagging) */
  private micAsking = false;
  micDenied = false;
  private hadMic = false;
  /** (voice2) the talker flag the server last heard from us, and when */
  private sentTalker = -1;
  private sentTalkerT = 0;
  private touchTalk = false;
  /** (meetroom) open mic muted with T / TALK while in the meeting room (this visit) */
  meetMuted = false;
  /** the player muted their own open mic with T, Talk or the chip (this session; push-to-talk ignores it) */
  openMuted = false;
  private wasInMeet = false;
  /** (meetroom) when the local microphone last had voice in it (for talking(selfId)) */
  private selfVoiceT = 0;
  private talkingNow = false;
  /** a live call partner would hear the microphone this frame (not muted on the call or by the open-mic mute) */
  private callOpen = false;
  private backoff = new Map<number, number>();
  private announcedFor = "";
  private ui: VoiceUi;
  /** the speaking mark over each heard player's name tag */
  readonly icons: TalkIcons;
  /** test levels standing in for received audio, by player id (debug handle only) */
  private fakeLevels = new Map<number, number>();
  /** a test level standing in for our own microphone (debug handle only) */
  private fakeMicLevel: number | null = null;
  private tickT = 0;
  /** every SDP this client sent / received (debug + e2e privacy check) */
  readonly wireLog: { dir: "out" | "in"; kind: string; sdp: string }[] = [];
  /** (call) phone calls between two players in the room */
  readonly calls: CallManager;

  constructor(private o: VoiceOptions) {
    voiceHook.on = (m) => this.onMessage(m);
    if (this.settings.on) this.status = "starting"; // (voice2) listener by default: joins voice with the room
    this.icons = new TalkIcons({
      remotes: o.net.remotes.map,
      camera: o.camera,
      level: (id) => this.levelOf(id),
      interiorTag: o.interiorTag,
    });
    this.ui = mountVoiceUi(this);
    this.calls = new CallManager(this, () => o.phone?.() ?? null, o.profileId); // (call)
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

  // ------------------------------------------------------------------ public API (touch, settings, tests)

  /** Voice is on and the server hands out relay credentials. */
  available(): boolean {
    return this.settings.on && (this.status === "on" || this.status === "starting");
  }
  /** Push-to-talk from touch (src/ui/touchModes.ts TALK pill): true while it is held. The first press asks for the mic. */
  setTalking(on: boolean): void {
    if (this.meetOpenHere) {
      if (on) this.meetMuted = !this.meetMuted; // (meetroom) the TALK pill toggles mute in the room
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
  /** what the touch Talk button does now */
  get talkPill(): "talk" | "mute" | "unmute" {
    return talkPill(this.meetOpenHere, this.settings.mode, !!this.mic, this.openMuted);
  }
  get covered(): boolean {
    return this.o.covered?.() ?? false;
  }
  /** I have a microphone open and may send (a "talker") */
  get isTalker(): boolean {
    return !!this.mic && this.settings.mode !== "listen";
  }
  /** (voice2) the player tries to speak (T / TALK / open mic): the microphone is requested now, once; refused = listen only */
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
  // (meetroom) ---------------------------------------------------------
  /** the local player is in the meeting room (in a trip) */
  get inMeet(): boolean {
    return this.o.active() && this.o.getState().interior?.id === VOICE_MEET_ROOM;
  }
  /** room open mic applies right now: in the room, option on, voice on, may send */
  get meetOpenHere(): boolean {
    return this.inMeet && this.settings.meetOpen && this.settings.on && this.settings.mode !== "listen";
  }
  /** turn the room open mic on / off (a click or E: asks for the microphone now) */
  setMeetOpen(on: boolean): void {
    this.settings.meetOpen = on;
    this.save();
    this.meetMuted = false;
    if (on) {
      if (this.micDenied && !this.mic) this.micDenied = false; // an explicit choice: one more try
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
  /** someone (remote id or our own id) is talking: for the meeting board */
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

  // (call) ---------------------------------------------------------
  get net(): Net {
    return this.o.net;
  }
  get inTrip(): boolean {
    return this.o.active();
  }
  /** (call) dial / answer: a click, so the microphone may be asked for now (refused = the call is one way) */
  callMic(): void {
    if (this.micDenied && !this.mic) this.micDenied = false; // an explicit call: one more try
    this.tryTalk();
  }
  /** (call) the call partner can hear us (or the microphone prompt is still open) */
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
    audio.start(); // the tap unlocks audio output (autoplay policy)
    this.status = "starting";
    this.micDenied = false;
    // the 4 Hz tick announces us to the room once settings.on is set
    this.announcedFor = "";
    this.settings.on = true;
    this.settings.off = false;
    this.save();
    if (mode === "open") this.tryTalk();
    this.ui.refresh();
  }

  /** Voice off: close every connection, release the microphone, tell the server (it then refuses signalling). */
  disable(keepSetting = false): void {
    this.calls.hangup(); // (call)
    for (const p of this.peers.values()) p.close();
    this.peers.clear();
    this.closeMic();
    this.ice = null;
    this.iceExp = 0;
    if (this.announcedFor) this.o.net.client.send(["a", 0]);
    this.announcedFor = "";
    if (!keepSetting) {
      this.settings.on = false;
      this.settings.off = true; // (voice2) remembered: stays off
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
    else if (mode === "open") (this.micDenied = false), this.tryTalk(); // a choice in settings: ask for the mic now
    // renegotiate send direction: simplest is to reconnect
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
      for (const p of this.peers.values()) p.sending = false; // (call) frame() puts the new track on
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
    } catch {
      /* private mode */
    }
    if (on) this.drop(id, true);
    this.ui.refresh();
  }

  /** voice-on players in the room (for the settings list): id, nick, distance, connected, muted */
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

  // ------------------------------------------------------------------ mic

  private micTrack(): MediaStreamTrack | null {
    return this.mic?.getAudioTracks()[0] ?? null;
  }

  private async openMic(): Promise<boolean> {
    if (this.mic) return true;
    try {
      // (iOS) say up front that we play and record, so the session does not flip mid-game
      const as = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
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
    audio.start(); // iOS may have interrupted the context when the session switched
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
    const as = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (as) as.type = "auto";
  }

  private bindKeys(): void {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    };
    // T = hold to talk (capture phase: game handlers further down may stop the event). Only real key presses
    // (the touch Chat button sends a synthetic KeyT: that stays chat), never while typing in a field.
    addEventListener(
      "keydown",
      (e) => {
        if (e.code !== "KeyT" || typing(e) || !e.isTrusted) return;
        const act = tKeyAction(true, e.isTrusted, this.settings.on && this.status !== "off", this.settings.mode, this.micDenied);
        if (act === "chat") return;
        e.preventDefault();
        if (this.meetOpenHere && act === "talk") {
          if (!e.repeat) this.meetMuted = !this.meetMuted; // (meetroom) T toggles mute while the room open mic is on
          return;
        }
        if (act === "talk" && this.settings.mode === "open") {
          if (!e.repeat && this.o.active()) this.openMicPress(); // open mic: T mutes, it is not push-to-talk
          return;
        }
        if (act === "talk" && this.o.active()) {
          this.ptt = true;
          if (!e.repeat) this.tryTalk(); // (voice2) the first press asks for the microphone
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

  // ------------------------------------------------------------------ per frame

  private frame(): void {
    const now = performance.now();
    // before the early returns: with voice off or out of a trip the peers are gone and the marks fade out
    this.icons.update(now);
    const on = this.settings.on && this.status !== "off";
    if (!on) return;
    if (!this.o.active()) {
      if (this.peers.size) for (const id of [...this.peers.keys()]) this.drop(id, true);
      this.talkingNow = false;
      this.ui.live(false, false);
      return;
    }
    // (meetroom) entering the room with its open mic on: ask for / reuse the microphone; leaving: back to push-to-talk
    const inMeet = this.meetOpenHere;
    if (inMeet !== this.wasInMeet) {
      this.wasInMeet = inMeet;
      if (!inMeet) this.openMuted = openMuteOnLeave(this.settings.mode, this.meetMuted, this.openMuted);
      this.meetMuted = inMeet && meetMuteOnEntry(this.settings.mode, this.openMuted);
      this.ptt = this.touchTalk = false;
      if (inMeet) this.tryTalk();
    }
    // talking?
    let talk = false;
    let rmsSelf = 0;
    if (this.mic && this.micAn && this.micBuf) {
      this.micAn.getFloatTimeDomainData(this.micBuf);
      for (const v of this.micBuf) rmsSelf += v * v;
      rmsSelf = Math.sqrt(rmsSelf / this.micBuf.length);
      if (this.fakeMicLevel !== null) rmsSelf = this.fakeMicLevel;
      if (rmsSelf > this.settings.gate) this.selfVoiceT = now;
    }
    if (meetMicLive(inMeet, true, this.meetMuted, !!this.mic))
      talk = true; // (meetroom) open mic in the room
    else if (this.mic && this.settings.mode !== "listen") {
      if (this.settings.mode === "ptt") talk = this.ptt || this.touchTalk;
      else {
        // the gate keeps following the level while muted, so unmuting mid-sentence does not wait for a new attack
        const voiced = this.micAn && this.micBuf ? openMicStep(this.gate, rmsSelf, this.settings.gate, this.ptt || this.touchTalk, now) : true;
        talk = voiced && !this.openMuted;
      }
    }
    this.talkingNow = talk;
    // (call) per connection: a live call partner hears the open mic (unless muted on the call); others only while talking
    const cp = this.calls.livePeer;
    const ownMute = this.openMuted && this.settings.mode === "open" && !inMeet;
    this.callOpen = !!this.mic && this.settings.mode !== "listen" && !this.calls.muted && !ownMute;
    const callSend = !!cp && this.callOpen;
    for (const p of this.peers.values()) {
      const want = this.sendsTo(p.id === cp);
      if (want === p.sending || !p.tx || p.closed) continue;
      p.sending = want;
      void p.tx.sender.replaceTrack(want ? this.micTrack() : null).catch(() => undefined);
    }
    this.ui.live(!!this.mic, talk || callSend); // (voice2) the chip shows while the microphone is open
    this.spatial();
    if (now - this.tickT > 250) {
      this.tickT = now;
      this.tick(now);
    }
  }

  /** what the sender puts on a connection this frame: to anyone near while talking, to a live call partner while the call is open */
  private sendsTo(callPartner: boolean): boolean {
    return !!this.mic && (this.talkingNow || (callPartner && this.callOpen));
  }
  /** Tests only: this frame's sender decision for a nearby player, or for a call partner. */
  wouldSend(callPartner: boolean): boolean {
    return this.sendsTo(callPartner);
  }

  /** connection management (4 Hz) */
  private tick(now: number): void {
    const net = this.o.net;
    if (!net.client.isOnline || !net.selfId) {
      if (this.peers.size) for (const id of [...this.peers.keys()]) this.drop(id, false);
      if (this.status === "on") this.status = "offline";
      this.announcedFor = "";
      return;
    }
    // (re)announce after every (re)join: a new socket starts with voice off on the server
    const sess = `${net.client.room}:${net.selfId}`;
    if (this.announcedFor !== sess) {
      this.announcedFor = sess;
      this.voiceOn.clear();
      for (const p of this.peers.values()) p.close();
      this.peers.clear();
      this.ice = null;
      this.talkers.clear();
      this.sentTalker = -1; // what the server has: set by its echo ("A" for our own id)
      this.sentTalkerT = now;
      net.client.send(["a", 1, this.isTalker ? 1 : 0]);
      this.iceAsked = 0;
      if (this.status === "starting" || this.status === "offline") (this.status = "on"), this.ui.refresh();
    }
    // (voice2) tell the room when we start / stop having a microphone open (the server rate-limits: retry)
    const talker = this.isTalker ? 1 : 0;
    if (talker !== this.sentTalker && now - this.sentTalkerT > 2000) {
      this.sentTalkerT = now;
      net.client.send(["a", 1, talker]);
    }
    for (const id of this.voiceOn) if (!net.remotes.map.has(id)) this.voiceOn.delete(id), this.talkers.delete(id);
    // (voice2) who to be connected to: voice-on players in range, only where one of us is a talker. Two listeners
    // never connect, so a room where nobody speaks uses no relay at all (and mints no credentials).
    const st = this.o.getState();
    const cands: VoiceCand[] = [];
    for (const id of this.voiceOn) {
      if (this.isMuted(id) || !needsLink(!!talker, this.talkers.has(id))) continue;
      cands.push({ id, d: this.dist(st, id).d });
    }
    const want = pickPeers(cands, new Set(this.peers.keys()), voicePeerLimit(st.interior?.id)); // (meetroom) 11 at the meeting table
    // (call) the call partner is connected at any distance (on top of the nearest few)
    const cp = this.calls.livePeer;
    if (cp && this.voiceOn.has(cp) && !this.isMuted(cp)) want.add(cp);
    // credentials only while there is someone to connect to (refresh ~3 min before they expire)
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

  /** distance (m) to a remote player and whether a wall / door is between us; Infinity = different interiors */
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
      // they are inside, we are out: their voice comes through the door
      const door = this.o.doorOf(theirs);
      if (!door) return far;
      return { d: Math.hypot(door.x - p.x, door.z - p.z) + 4, muffled: true, x: door.x, y: st.player.y + 1.6, z: door.z, same: false };
    }
    // we are inside, they are out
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
      const call = id === this.calls.livePeer; // (call) the call partner: phone audio only, never doubled by the positional path
      const meet = g.same && st.interior?.id === VOICE_MEET_ROOM; // (meetroom) same meeting room: everyone at full volume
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
      // only a voice that reaches us marks the speaker: out of earshot (gain 0) counts as silence, a call partner is heard
      p.level = k > 0 || call ? lvl : 0;
    }
  }

  // ------------------------------------------------------------------ connections

  private newPeer(id: number, answerer = false): Peer | null {
    if (!this.ice) return null;
    const p = new Peer(id, this.ice);
    this.peers.set(id, p);
    // (voice2) sendrecv unless "listen only": with no microphone yet the sender has no track and sends nothing;
    // when the mic arrives, replaceTrack starts it without renegotiating
    // (call) the answerer takes the transceiver the offer creates (useTransceiver): one made with addTransceiver
    // before setRemoteDescription is never matched to the offer's m-line, so its sender would go nowhere
    if (!answerer) this.useTransceiver(p, p.pc.addTransceiver("audio", { direction: this.settings.mode !== "listen" ? "sendrecv" : "recvonly" }));
    p.pc.ontrack = (e) => this.attachRemote(p, e.streams[0] ?? new MediaStream([e.track]));
    p.pc.onconnectionstatechange = () => {
      const s = p.pc.connectionState;
      if (s === "connected") {
        p.connected = true;
        this.capBitrate(p);
        this.ui.refresh();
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
    } catch {
      /* keep the defaults */
    }
    p.sending = false; // frame() puts the microphone on when this connection should hear it
  }

  private capBitrate(p: Peer): void {
    try {
      const s = p.tx?.sender;
      if (!s) return;
      const prm = s.getParameters();
      if (!prm.encodings?.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = 28_000;
      void s.setParameters(prm).catch(() => undefined);
    } catch {
      /* fine */
    }
  }

  private attachRemote(p: Peer, stream: MediaStream): void {
    if (p.closed || p.el) return;
    // Chrome only feeds a remote WebRTC stream into Web Audio while a media element plays it (muted)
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
        p.pan.rolloffFactor = 0; // distance falloff is ours (voiceGain): the panner only pans
        p.an = ctx.createAnalyser();
        p.an.fftSize = 512;
        p.buf = new Float32Array(new ArrayBuffer(512 * 4));
        p.src.connect(p.an);
        p.src.connect(p.lp).connect(p.gain).connect(p.pan).connect(audio.e.master);
        // (call) phone path (silent unless this is the call partner): 300-3400 Hz, light compression, centred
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
        el.muted = false; // no Web Audio: plain element playback (volume by distance, no panning)
        p.gain = null;
      }
    }
    void el.play().catch(() => undefined);
  }

  private drop(id: number, bye: boolean, backoffMs = 0): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    p.close();
    if (bye) this.o.net.client.send(["d", id, "b"]);
    if (backoffMs && id === this.calls.livePeer) backoffMs = Math.min(backoffMs, 3000); // (call) reconnect a call quickly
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
    const f = raw ? filterSdp(tuneOpus(raw)) : null;
    return f && f.relay > 0 ? f.sdp : null;
  }

  private async offer(id: number, restart = false): Promise<void> {
    let p = this.peers.get(id);
    if (p && !restart) return;
    if (!p) p = this.newPeer(id) ?? undefined;
    if (!p) return;
    p.sentAt = performance.now();
    try {
      await p.pc.setLocalDescription(await p.pc.createOffer(restart ? { iceRestart: true } : undefined));
      await this.gathered(p.pc);
      if (p.closed) return;
      const sdp = this.localSdp(p);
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

  /** (call) signalling to the live call partner says so: the server then skips the range check for this pair */
  private viaCall(id: number): string[] {
    return id && id === this.calls.livePeer ? ["c"] : [];
  }

  private onMessage(m: unknown[]): void {
    switch (m[0]) {
      case "Z":
        return this.calls.onMessage(m); // (call)
      case "A": {
        const id = m[1];
        if (typeof id !== "number") return;
        if (id === this.o.net.selfId) {
          this.sentTalker = m[2] === 1 && m[3] === 1 ? 1 : 0; // (voice2) the server's echo of our own state
          return;
        }
        if (m[2] === 1) {
          this.voiceOn.add(id);
          if (m[3] === 1)
            this.talkers.add(id); // (voice2) has a microphone open
          else this.talkers.delete(id);
        } else {
          this.voiceOn.delete(id);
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
            // fresh credentials: the offerer restarts ICE through them; the answerer asks it to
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
    const f = filterSdp(raw); // third line of defence: whatever arrives, only relay candidates go in
    if (!f || f.relay === 0) return;
    if (kind === "a") {
      const p = this.peers.get(from);
      if (!p || p.pc.signalingState !== "have-local-offer") return;
      try {
        await p.pc.setRemoteDescription({ type: "answer", sdp: f.sdp });
      } catch {
        this.drop(from, true, 15_000);
      }
      return;
    }
    // an offer: only from a voice-on player we want right now (near, not muted, under the cap)
    if (this.isMuted(from) || !this.ice) return void this.o.net.client.send(["d", from, "b"]);
    if (!this.peers.has(from) && from !== this.calls.livePeer) {
      const st = this.o.getState();
      const cands: VoiceCand[] = [];
      for (const id of new Set([...this.voiceOn, from]))
        if (!this.isMuted(id) && (this.isTalker || this.talkers.has(id) || id === from)) cands.push({ id, d: this.dist(st, id).d });
      const want = pickPeers(cands, new Set([...this.peers.keys(), from]), voicePeerLimit(st.interior?.id)); // (meetroom)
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
    } catch {
      this.drop(from, true, 15_000);
    }
  }

  // ------------------------------------------------------------------ misc

  private onVisibility(): void {
    if (!this.settings.on) return;
    if (document.hidden) {
      // hidden tab: nobody should be talking to an empty room, and the mic is released
      this.hadMic = !!this.mic;
      this.calls.hangup(); // (call) a hidden tab cannot hold a call (the microphone is released)
      for (const id of [...this.peers.keys()]) this.drop(id, true);
      this.closeMic();
      this.ptt = this.touchTalk = false;
      this.ui.live(false, false);
    } else if (this.settings.mode === "open" && this.hadMic) this.tryTalk(); // (voice2) push-to-talk: the mic waits for the next press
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
    return `levi.voice.mutes.${this.o.profileId() || "default"}`;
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
    } catch {
      /* private mode */
    }
  }
}

export function installVoice(o: VoiceOptions): VoiceSystem {
  const v = new VoiceSystem(o);
  voiceApi.setTalking = (on) => v.setTalking(on);
  voiceApi.available = () => v.available() && v.canTalk;
  voiceApi.talkPill = () => v.talkPill;
  voiceApi.roomOpenMic = { get: () => v.settings.meetOpen, set: (on) => v.setMeetOpen(on) }; // (meetroom)
  voiceApi.talking = (id) => v.talking(id);
  voiceApi.speaking = () => v.speaking();
  if (import.meta.env.DEV || location.search.includes("debug")) (window as unknown as Record<string, unknown>).__leviVoice = v;
  return v;
}
