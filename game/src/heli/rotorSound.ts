/**
 * The helicopter's rotor and turbine, procedural like the rest of the game's audio: low noise chopped at the blade
 * rate, a thin hiss of air, and a turbine whine. One voice per helicopter heard; the pilot's own and the ride
 * cutscene's play flat, other players' helicopters are positional so they swell and pan as they pass.
 */
import { audio } from "../audio";
import { setPos, type Engine } from "../audio/engine";
import { rotorLevels, type RotorLevels } from "./rotorLevels";

const TC = 0.12;

export class RotorVoice {
  private nodes: AudioScheduledSourceNode[] = [];
  private out: GainNode;
  private panner: PannerNode | null;
  private chopLfo: OscillatorNode;
  private chopDepth: GainNode;
  private thump: GainNode;
  private hiss: GainNode;
  private whineOsc: OscillatorNode;
  private whine: GainNode;
  private lv: RotorLevels = { chopHz: 0, chopDepth: 0, whineHz: 0, thump: 0, hiss: 0, whine: 0 };

  constructor(
    private e: Engine,
    positional: boolean,
  ) {
    const c = e.ctx;
    this.out = e.gain(0);
    if (positional) {
      this.panner = e.panner(0, 0, 0, 30, 1.2, 900);
      this.out.connect(this.panner).connect(e.sfx);
    } else {
      this.panner = null;
      this.out.connect(e.sfx);
    }
    const loop = (buf: AudioBuffer): AudioBufferSourceNode => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      this.nodes.push(s);
      return s;
    };
    // thump: brown noise, its level cut at the blade rate
    this.thump = e.gain(0, this.out);
    this.chopLfo = c.createOscillator();
    this.chopLfo.type = "sine";
    this.chopDepth = e.gain(0, this.thump.gain);
    this.chopLfo.connect(this.chopDepth);
    this.nodes.push(this.chopLfo);
    loop(e.brown).connect(e.filter("lowpass", 240, 0.8, this.thump));
    // air rush
    this.hiss = e.gain(0, this.out);
    loop(e.white).connect(e.filter("bandpass", 1800, 0.6, this.hiss));
    // turbine
    this.whine = e.gain(0, this.out);
    this.whineOsc = c.createOscillator();
    this.whineOsc.type = "sawtooth";
    this.whineOsc.connect(e.filter("lowpass", 2400, 0.7, this.whine));
    this.nodes.push(this.whineOsc);
    for (const n of this.nodes) n.start();
  }

  /** `pos` places a positional voice; `quiet` mutes it (paused game) */
  set(rpm: number, speed: number, climb: number, quiet: boolean, pos?: { x: number; y: number; z: number }, level = 1): void {
    const t = this.e.ctx.currentTime;
    const l = rotorLevels(rpm, speed, climb, this.lv);
    // the thump's gain rides 1 - depth/2 + depth/2 * sin: the base is the level, the LFO the cut
    this.thump.gain.setTargetAtTime(l.thump * 0.35 * (1 - l.chopDepth / 2), t, TC);
    this.chopDepth.gain.setTargetAtTime(l.thump * 0.35 * (l.chopDepth / 2), t, TC);
    this.chopLfo.frequency.setTargetAtTime(l.chopHz, t, TC);
    this.hiss.gain.setTargetAtTime(l.hiss * 0.035, t, TC);
    this.whine.gain.setTargetAtTime(l.whine * 0.025, t, TC);
    this.whineOsc.frequency.setTargetAtTime(l.whineHz, t, TC);
    this.out.gain.setTargetAtTime(quiet || rpm <= 0.01 ? 0 : level, t, 0.05);
    if (pos && this.panner) setPos(this.panner, pos.x, pos.y, pos.z);
  }

  stop(): void {
    const t = this.e.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    for (const n of this.nodes) {
      try {
        n.stop(t + 0.4);
      } catch {}
    }
    const out = this.out;
    const pan = this.panner;
    setTimeout(() => {
      out.disconnect();
      pan?.disconnect();
    }, 500);
  }
}

/** an engine to play on, or null while the audio hasn't started (title screen, blocked autoplay) */
export function rotorEngine(): Engine | null {
  const e = audio.e;
  return e && e.ctx.state === "running" ? e : null;
}

/** a flat (not positional) rotor for the helicopter the player is in or beside; call every frame, free it on dispose */
export class FlatRotor {
  private voice: RotorVoice | null = null;

  /** `level` 0..1 fades a helicopter the player has walked away from */
  update(rpm: number, speed: number, climb: number, paused: boolean, level = 1): void {
    const e = rotorEngine();
    if (!e || rpm <= 0.01) {
      this.stop();
      return;
    }
    this.voice ??= new RotorVoice(e, false);
    this.voice.set(rpm, speed, climb, paused, undefined, level);
  }

  stop(): void {
    this.voice?.stop();
    this.voice = null;
  }
}
