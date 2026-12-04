/**
 * Procedural Web Audio API casino foley synthesizer.
 * Zero external audio file dependencies; gracefully handles autoplay locks and SSR/headless browsers.
 */

const MUTE_STORAGE_KEY = 'pokieer_sound_muted_v1';

class CasinoSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean = false;

  constructor() {
    try {
      this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.25);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  private scheduleSingleChipClack(ctx: AudioContext, startAt: number, gainScale: number): void {
    const jitter = 0.92 + Math.random() * 0.16;

    // Ceramic body click (dual inharmonic partials)
    const freqs = [2450 * jitter, 4650 * jitter];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], startAt);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, startAt + 0.032);

      const peak = (i === 0 ? 0.08 : 0.05) * gainScale;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.036);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + 0.04);
    }

    // Crisp transient tick from filtered noise
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(3200 * jitter, startAt);
      filter.Q.setValueAtTime(2.6, startAt);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09 * gainScale, startAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.022);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(startAt);
      noise.stop(startAt + 0.025);
    }
  }

  /**
   * Ceramic casino chip clack / rattle (staggered for larger bets or pot sweeps).
   */
  public playChipClack(clackCount = 2, heavy = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const count = Math.max(1, Math.min(6, clackCount));
    const now = ctx.currentTime;
    const gainScale = heavy ? 1.15 : 0.9;

    for (let i = 0; i < count; i++) {
      const offset = i * (0.038 + Math.random() * 0.022);
      this.scheduleSingleChipClack(ctx, now + offset, gainScale * (1 - i * 0.08));
    }
  }

  /**
   * Crisp playing card flick / slide.
   */
  public playCardFlick(delayMs = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const startAt = ctx.currentTime + delayMs / 1000;
    const jitter = 0.9 + Math.random() * 0.2;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 * jitter, startAt);
    filter.frequency.exponentialRampToValueAtTime(950 * jitter, startAt + 0.045);
    filter.Q.setValueAtTime(1.5, startAt);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(0.095, startAt + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.05);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(startAt);
    noise.stop(startAt + 0.055);
  }

  /**
   * Double felt tap for Check.
   */
  public playCheckTap(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const taps = [0, 0.09];
    for (let i = 0; i < taps.length; i++) {
      const t = now + taps[i];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const startFreq = i === 0 ? 155 : 138;
      osc.frequency.setValueAtTime(startFreq, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.065);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.08);
    }
  }

  /**
   * Soft muted felt thud for Fold.
   */
  public playFoldThud(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.085);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * Warm luxury chime when winning a pot at showdown or fold win.
   */
  public playWinChime(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.065, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }
}

export const soundEngine = new CasinoSoundEngine();
