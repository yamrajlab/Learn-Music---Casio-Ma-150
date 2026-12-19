import { midiToFrequency } from './music';

interface ActiveVoice {
  stop: () => void;
}

class PianoSynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices = new Map<number, ActiveVoice>();
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stopAll();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.28;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public noteOn(midi: number, velocity = 0.78, autoReleaseMs?: number): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.noteOff(midi);

    const now = ctx.currentTime;
    const freq = midiToFrequency(midi);

    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(4800, freq * 6.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 2.2), now + 0.9);
    filter.Q.value = 0.6;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.22, now);
    osc2Gain.gain.exponentialRampToValueAtTime(0.01, now + 0.75);

    const peak = Math.max(0.05, Math.min(0.65, velocity * 0.55));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.012);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, now + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 2.4);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const t = ctx.currentTime;
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(Math.max(0.0001, env.gain.value), t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc1.stop(t + 0.16);
      osc2.stop(t + 0.16);
      if (this.voices.get(midi)?.stop === stop) {
        this.voices.delete(midi);
      }
    };

    this.voices.set(midi, { stop });
    if (autoReleaseMs && autoReleaseMs > 0) {
      window.setTimeout(stop, autoReleaseMs);
    }
  }

  public noteOff(midi: number): void {
    const voice = this.voices.get(midi);
    if (voice) voice.stop();
  }

  public playChord(midis: number[], durationMs = 950, staggerMs = 0): void {
    if (!this.enabled) return;
    midis.forEach((m, i) => {
      if (staggerMs > 0) {
        window.setTimeout(() => this.noteOn(m, 0.7, durationMs), i * staggerMs);
      } else {
        this.noteOn(m, 0.65, durationMs);
      }
    });
  }

  public playMetronomeClick(accent = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1320 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 640 : 440, now + 0.04);
    gain.gain.setValueAtTime(accent ? 0.35 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public stopAll(): void {
    for (const voice of this.voices.values()) {
      voice.stop();
    }
    this.voices.clear();
  }
}

export const pianoSynth = new PianoSynthEngine();
