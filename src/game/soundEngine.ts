/**
 * Procedural Web Audio Crystal Marimba & Obsidian Ambient Synth for Prism Grid.
 *
 * Strictly subordinate to YouTube Playables SDK audio state:
 * - When `ytAudioEnabled` is false, ALL SFX & BGM are immediately silenced and blocked.
 * - Clicking the in-game BGM toggle can NEVER override YouTube mute.
 * - Zero external audio files or network fetches.
 */

// C Lydian pentatonic crystal scale frequencies (Hz) across 3 octaves
const MARIMBA_SCALE = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  392.0,  // G4
  440.0,  // A4
  493.88, // B4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  783.99, // G5
  880.0,  // A5
  987.77, // B5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
];

class CrystalSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private ytAudioEnabled = true;
  private bgmPreference = false;
  private hostPaused = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  public get isYtAudioEnabled(): boolean {
    return this.ytAudioEnabled;
  }

  public get isBgmEnabled(): boolean {
    return this.bgmPreference;
  }

  public get isEffectiveBgmPlaying(): boolean {
    return this.ytAudioEnabled && this.bgmPreference && !this.hostPaused;
  }

  private ensureContext(): AudioContext | null {
    if (!this.ytAudioEnabled || this.hostPaused) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.22;
        this.bgmGain.connect(this.masterGain);
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay unlock will happen on next user gesture
      });
    }
    return this.ctx;
  }

  public unlock(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (this.bgmPreference && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  public setYtAudioEnabled(enabled: boolean): void {
    this.ytAudioEnabled = Boolean(enabled);
    if (!this.ytAudioEnabled) {
      this.silenceImmediately();
    } else if (!this.hostPaused) {
      if (this.masterGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(0.72, now);
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (this.bgmPreference) {
        this.startBgmLoop();
      }
    }
  }

  public setHostPaused(paused: boolean): void {
    this.hostPaused = paused;
    if (paused) {
      this.stopBgmLoop();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.ytAudioEnabled) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (this.bgmPreference) {
        this.startBgmLoop();
      }
    }
  }

  public toggleBgm(): boolean {
    if (!this.ytAudioEnabled) {
      // Strictly subordinate to YouTube mute
      this.stopBgmLoop();
      return false;
    }
    this.bgmPreference = !this.bgmPreference;
    if (this.bgmPreference) {
      this.ensureContext();
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
    return this.bgmPreference;
  }

  private silenceImmediately(): void {
    this.stopBgmLoop();
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(0.0001, now);
    }
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  /**
   * Core crystal marimba voice:
   * Warm sine/triangle fundamental + glassy 4x/2.756x overtone chime + subtle stereo pan.
   */
  private triggerMarimbaNote(
    freq: number,
    delaySec: number,
    durationSec: number,
    gainPeak: number,
    pan = 0,
    brightness = 0.25,
    toBgmBus = false,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const destBus = toBgmBus && this.bgmGain ? this.bgmGain : this.masterGain;

    const start = ctx.currentTime + Math.max(0, delaySec);
    const end = start + durationSec;

    // Optional stereo panner
    let outputNode: AudioNode = destBus;
    if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.8, Math.min(0.8, pan)), start);
      panner.connect(destBus);
      outputNode = panner;
    }

    // Fundamental warm crystal body
    const osc1 = ctx.createOscillator();
    const env1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, start);
    env1.gain.setValueAtTime(0.0001, start);
    env1.gain.linearRampToValueAtTime(gainPeak, start + 0.006);
    env1.gain.exponentialRampToValueAtTime(0.0001, end);
    osc1.connect(env1);
    env1.connect(outputNode);
    osc1.start(start);
    osc1.stop(end + 0.02);

    // Classic marimba 4th-harmonic wooden-glass transient (or 2.756x bell partial)
    const osc2 = ctx.createOscillator();
    const env2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2.0, start);
    env2.gain.setValueAtTime(0.0001, start);
    env2.gain.linearRampToValueAtTime(gainPeak * brightness, start + 0.003);
    env2.gain.exponentialRampToValueAtTime(0.0001, start + durationSec * 0.48);
    osc2.connect(env2);
    env2.connect(outputNode);
    osc2.start(start);
    osc2.stop(start + durationSec * 0.5 + 0.02);

    if (brightness > 0.18) {
      const osc3 = ctx.createOscillator();
      const env3 = ctx.createGain();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * 3.98, start);
      env3.gain.setValueAtTime(0.0001, start);
      env3.gain.linearRampToValueAtTime(gainPeak * brightness * 0.45, start + 0.002);
      env3.gain.exponentialRampToValueAtTime(0.0001, start + durationSec * 0.24);
      osc3.connect(env3);
      env3.connect(outputNode);
      osc3.start(start);
      osc3.stop(start + durationSec * 0.26 + 0.02);
    }
  }

  public playUiClick(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    this.triggerMarimbaNote(783.99, 0, 0.09, 0.14, 0, 0.28);
  }

  public playPickup(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    this.triggerMarimbaNote(587.33, 0, 0.1, 0.13, 0, 0.32);
    this.triggerMarimbaNote(880.0, 0.022, 0.09, 0.08, 0, 0.25);
  }

  public playReturn(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    this.triggerMarimbaNote(392.0, 0, 0.1, 0.11, 0, 0.15);
    this.triggerMarimbaNote(329.63, 0.03, 0.11, 0.09, 0, 0.12);
  }

  public playInvalid(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, start);
    osc.frequency.exponentialRampToValueAtTime(118, start + 0.11);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(0.16, start + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + 0.15);
  }

  public playPlace(cellCount: number, normCol = 0.5): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    const pan = (normCol - 0.5) * 0.7;
    // Lower fuller marimba thump for larger pieces, brighter ping for smaller pieces
    const idx = Math.max(0, Math.min(8, 7 - Math.floor(cellCount / 2)));
    const baseFreq = MARIMBA_SCALE[idx];
    this.triggerMarimbaNote(baseFreq, 0, 0.17, 0.22, pan, 0.24);
    this.triggerMarimbaNote(baseFreq * 1.5, 0.02, 0.13, 0.11, pan, 0.35);
  }

  public playClear(lineCount: number, streak: number, allClear = false): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    const streakShift = Math.min(6, Math.max(0, streak - 1));
    const rootIdx = 4 + streakShift;
    const chordOffsets =
      lineCount >= 3 ? [0, 2, 4, 6, 7] : lineCount === 2 ? [0, 2, 4, 7] : [0, 2, 4];

    chordOffsets.forEach((offset, i) => {
      const freq = MARIMBA_SCALE[Math.min(MARIMBA_SCALE.length - 1, rootIdx + offset)];
      const delay = i * 0.048;
      const pan = -0.45 + (i / Math.max(1, chordOffsets.length - 1)) * 0.9;
      const dur = 0.42 + lineCount * 0.09;
      const amp = 0.2 + Math.min(0.08, lineCount * 0.025);
      this.triggerMarimbaNote(freq, delay, dur, amp, pan, 0.42);
    });

    // Warm obsidian sub-resonance bloom on multi-clears
    if (lineCount >= 2) {
      const ctx = this.ensureContext();
      if (ctx && this.masterGain) {
        const start = ctx.currentTime;
        const sub = ctx.createOscillator();
        const env = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(130.81, start);
        sub.frequency.exponentialRampToValueAtTime(98.0, start + 0.36);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.22, start + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
        sub.connect(env);
        env.connect(this.masterGain);
        sub.start(start);
        sub.stop(start + 0.4);
      }
    }

    if (allClear) {
      const fanfare = [7, 9, 11, 14, 16];
      fanfare.forEach((idx, i) => {
        this.triggerMarimbaNote(
          MARIMBA_SCALE[idx],
          0.18 + i * 0.06,
          0.75,
          0.24,
          (i - 2) * 0.25,
          0.5,
        );
      });
    }
  }

  public playRackDeal(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      this.triggerMarimbaNote(freq, idx * 0.045, 0.16, 0.1, (idx - 1) * 0.3, 0.28);
    });
  }

  public playGameOver(): void {
    if (!this.ytAudioEnabled || this.hostPaused) return;
    const notes = [523.25, 440.0, 392.0, 293.66];
    notes.forEach((freq, i) => {
      this.triggerMarimbaNote(freq, i * 0.11, 0.48, 0.17, (i - 1.5) * 0.18, 0.18);
    });
  }

  private startBgmLoop(): void {
    if (!this.ytAudioEnabled || !this.bgmPreference || this.hostPaused) return;
    if (this.bgmTimer !== null) return;

    const pattern = [0, 4, 7, 9, 4, 6, 7, 11, 2, 4, 9, 11, 0, 7, 6, 4];
    const playStep = () => {
      if (!this.ytAudioEnabled || !this.bgmPreference || this.hostPaused) {
        this.stopBgmLoop();
        return;
      }
      const noteIdx = pattern[this.bgmStep % pattern.length];
      const freq = MARIMBA_SCALE[noteIdx];
      const pan = Math.sin(this.bgmStep * 0.7) * 0.4;
      this.triggerMarimbaNote(freq, 0, 1.35, 0.26, pan, 0.16, true);

      // Gentle bass foundation every 4 beats
      if (this.bgmStep % 4 === 0) {
        const bassFreq = this.bgmStep % 8 === 0 ? 130.81 : 146.83;
        this.triggerMarimbaNote(bassFreq, 0, 2.2, 0.24, 0, 0.06, true);
      }
      this.bgmStep += 1;
    };

    playStep();
    this.bgmTimer = window.setInterval(playStep, 780);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

export const soundEngine = new CrystalSoundEngine();
