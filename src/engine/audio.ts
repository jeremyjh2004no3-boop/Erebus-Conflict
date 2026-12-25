/**
 * Full procedural Web Audio synthesizer for Erebus Conflict (zero external audio files).
 * Provides accessible, distinct audio cues for every battle event:
 * weapons, shield ripples, armor clangs, hull breaches, subsystem disables,
 * explosions, fighter launch/dock/flyby, repairs, boarding, retreat spools,
 * Crossing the T, ammo resupply, siege warnings, and UI/victory/defeat stings.
 * Supports optional stereo panning (-1..1) and strict per-category throttling so
 * large fleet battles remain crisp, clear, and accessible without clipping.
 */
class SpaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private volume = 0.85;
  private lastPlayed: Record<string, number> = {};
  private activeVoices = 0;
  private readonly maxVoices = 18;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        // Soft limiter/compressor to prevent clipping during massive fleet salvos
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;
        this.masterGain.connect(comp);
        comp.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private route(ctx: AudioContext, pan = 0): AudioNode {
    const dest = this.masterGain ?? ctx.destination;
    if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      p.connect(dest);
      return p;
    }
    return dest;
  }

  private throttle(key: string, minGapMs: number): boolean {
    if (this.activeVoices >= this.maxVoices) return false;
    const now = performance.now();
    const prev = this.lastPlayed[key] ?? 0;
    if (now - prev < minGapMs) return false;
    this.lastPlayed[key] = now;
    return true;
  }

  private trackVoice(durationSec: number): void {
    this.activeVoices++;
    window.setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.ceil(durationSec * 1000) + 20);
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playWeapon(
    kind:
      | 'plasma'
      | 'ion'
      | 'railgun'
      | 'missile'
      | 'torpedo'
      | 'flak'
      | 'pointDefense'
      | 'beam'
      | 'supercannon'
      | 'gravityBomb'
      | 'disruptor',
    pan = 0
  ): void {
    const gap =
      kind === 'flak' || kind === 'pointDefense'
        ? 90
        : kind === 'supercannon'
          ? 240
          : kind === 'plasma'
            ? 70
            : 80;
    if (!this.throttle(`wpn_${kind}`, gap)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const out = this.route(ctx, pan);
    const jitter = 0.92 + Math.random() * 0.16;

    if (kind === 'missile' || kind === 'torpedo' || kind === 'gravityBomb') {
      // Filtered noise whoosh + low ignition thump
      const dur = kind === 'gravityBomb' ? 0.34 : 0.22;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(kind === 'gravityBomb' ? 280 : 620 * jitter, t);
      bp.frequency.exponentialRampToValueAtTime(160, t + dur);
      bp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.055, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      noise.connect(bp);
      bp.connect(g);
      g.connect(out);
      noise.start(t);
      this.trackVoice(dur);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    let dur = 0.16;

    if (kind === 'plasma') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(92, t + 0.11);
      filter.frequency.value = 1250;
      gain.gain.setValueAtTime(0.04, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.115);
      dur = 0.12;
    } else if (kind === 'ion' || kind === 'beam' || kind === 'disruptor') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime((kind === 'disruptor' ? 760 : 620) * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(kind === 'beam' ? 260 : 165, t + 0.2);
      filter.frequency.value = 1900;
      gain.gain.setValueAtTime(0.05, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
      dur = 0.22;
    } else if (kind === 'railgun') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(980 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(88, t + 0.14);
      filter.frequency.value = 2600;
      gain.gain.setValueAtTime(0.045, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      dur = 0.16;
    } else if (kind === 'supercannon') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(175, t);
      osc.frequency.exponentialRampToValueAtTime(34, t + 0.78);
      filter.frequency.value = 920;
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
      dur = 0.84;
      // Sub-bass boom layer
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(90, t);
      sub.frequency.exponentialRampToValueAtTime(28, t + 0.75);
      sg.gain.setValueAtTime(0.14, t);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);
      sub.connect(sg);
      sg.connect(out);
      sub.start(t);
      sub.stop(t + 0.8);
    } else {
      // flak / pointDefense crisp pop
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(540 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(190, t + 0.045);
      filter.frequency.value = 2200;
      gain.gain.setValueAtTime(0.024, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      dur = 0.06;
    }

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + dur);
    this.trackVoice(dur);
  }

  public playSupercannonCharge(): void {
    if (!this.throttle('super_charge', 900)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc2.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 1.45);
    osc2.frequency.setValueAtTime(55, t);
    osc2.frequency.exponentialRampToValueAtTime(380, t + 1.45);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(350, t);
    lp.frequency.exponentialRampToValueAtTime(1800, t + 1.4);
    gain.gain.setValueAtTime(0.008, t);
    gain.gain.linearRampToValueAtTime(0.075, t + 1.32);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    osc.connect(lp);
    osc2.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 1.52);
    osc2.stop(t + 1.52);
    this.trackVoice(1.52);
  }

  public playExplosion(size: 'small' | 'medium' | 'large', pan = 0): void {
    const gap = size === 'small' ? 90 : size === 'medium' ? 120 : 180;
    if (!this.throttle(`exp_${size}`, gap)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const out = this.route(ctx, pan);
    const dur = size === 'small' ? 0.18 : size === 'medium' ? 0.4 : 0.92;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.34));
    }
    const source = ctx.createBufferSource();
    source.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(size === 'large' ? 480 : size === 'medium' ? 760 : 1200, t);
    filter.frequency.exponentialRampToValueAtTime(70, t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(size === 'large' ? 0.18 : size === 'medium' ? 0.1 : 0.042, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(t);

    if (size === 'large' || size === 'medium') {
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(size === 'large' ? 88 : 110, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + dur * 0.85);
      sg.gain.setValueAtTime(size === 'large' ? 0.16 : 0.08, t);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);
      sub.connect(sg);
      sg.connect(out);
      sub.start(t);
      sub.stop(t + dur * 0.92);
    }
    this.trackVoice(dur);
  }

  public playShieldRipple(pan = 0): void {
    if (!this.throttle('shield', 110)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920 + Math.random() * 140, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.08);
    gain.gain.setValueAtTime(0.018, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(gain);
    gain.connect(this.route(ctx, pan));
    osc.start(t);
    osc.stop(t + 0.1);
    this.trackVoice(0.1);
  }

  public playArmorHit(pan = 0): void {
    if (!this.throttle('armor_hit', 120)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(290 + Math.random() * 90, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.075);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 540;
    gain.gain.setValueAtTime(0.032, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.route(ctx, pan));
    osc.start(t);
    osc.stop(t + 0.09);
    this.trackVoice(0.09);
  }

  public playHullBreach(pan = 0): void {
    if (!this.throttle('hull_hit', 160)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150 + Math.random() * 35, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.route(ctx, pan));
    osc.start(t);
    osc.stop(t + 0.16);
    this.trackVoice(0.16);
  }

  public playSubsystemDisable(kind: 'engines' | 'weapons'): void {
    if (!this.throttle(`sub_${kind}`, 900)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = kind === 'engines' ? [480, 320, 220] : [620, 420, 310];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      osc.frequency.setValueAtTime(freq, t + i * 0.08);
      gain.gain.setValueAtTime(0.045, t + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.08 + 0.12);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t + i * 0.08);
      osc.stop(t + i * 0.08 + 0.13);
    });
    this.trackVoice(0.4);
  }

  public playFighterLaunch(): void {
    if (!this.throttle('f_launch', 280)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.18);
    gain.gain.setValueAtTime(0.032, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
    this.trackVoice(0.22);
  }

  public playFighterDock(): void {
    if (!this.throttle('f_dock', 320)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.12);
    gain.gain.setValueAtTime(0.025, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
    this.trackVoice(0.15);
  }

  public playRepairPulse(): void {
    if (!this.throttle('repair', 1100)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(510, t + 0.28);
    gain.gain.setValueAtTime(0.02, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.32);
    this.trackVoice(0.32);
  }

  public playBoardingAlert(): void {
    if (!this.throttle('boarding', 1400)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? 520 : 410, t + i * 0.11);
      gain.gain.setValueAtTime(0.032, t + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.11 + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t + i * 0.11);
      osc.stop(t + i * 0.11 + 0.1);
    }
    this.trackVoice(0.25);
  }

  public playRetreatChime(): void {
    if (!this.throttle('retreat', 900)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.linearRampToValueAtTime(340, t + 0.24);
    gain.gain.setValueAtTime(0.04, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
    this.trackVoice(0.3);
  }

  public playCrossingTheT(): void {
    if (!this.throttle('crossing_t', 4500)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    [392, 587.33].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.06);
      gain.gain.setValueAtTime(0.05, t + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 0.42);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.45);
    });
    this.trackVoice(0.5);
  }

  public playResupplyChime(): void {
    if (!this.throttle('resupply', 2000)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    [440, 554.37, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.05);
      gain.gain.setValueAtTime(0.024, t + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.05 + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t + i * 0.05);
      osc.stop(t + i * 0.05 + 0.16);
    });
    this.trackVoice(0.28);
  }

  public playReinforcementHorn(): void {
    if (!this.throttle('reinf', 2500)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    [261.63, 392.0, 523.25].forEach((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 920;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.025, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t);
      osc.stop(t + 0.68);
    });
    this.trackVoice(0.7);
  }

  public playSiegeAlarm(): void {
    if (!this.throttle('siege', 4500)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(310, t + i * 0.22);
      osc.frequency.linearRampToValueAtTime(220, t + i * 0.22 + 0.18);
      gain.gain.setValueAtTime(0.045, t + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.22 + 0.2);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t + i * 0.22);
      osc.stop(t + i * 0.22 + 0.21);
    }
    this.trackVoice(0.7);
  }

  public playUiClick(pitch = 620): void {
    if (!this.throttle('ui', 40)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.28, t + 0.04);
    gain.gain.setValueAtTime(0.028, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
    this.trackVoice(0.06);
  }

  public playOrderConfirm(): void {
    if (!this.throttle('order', 80)) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, t);
    osc.frequency.setValueAtTime(660, t + 0.045);
    gain.gain.setValueAtTime(0.032, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
    this.trackVoice(0.14);
  }

  public playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [392, 493.88, 587.33, 783.99];
    const t0 = ctx.currentTime;
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t0 + idx * 0.12);
      gain.gain.setValueAtTime(0.055, t0 + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + idx * 0.12 + 0.5);
      osc.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t0 + idx * 0.12);
      osc.stop(t0 + idx * 0.12 + 0.52);
    });
    this.trackVoice(1.0);
  }

  public playDefeat(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [293.66, 261.63, 220.0, 174.61];
    const t0 = ctx.currentTime;
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      osc.frequency.setValueAtTime(f, t0 + idx * 0.15);
      gain.gain.setValueAtTime(0.045, t0 + idx * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + idx * 0.15 + 0.55);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      osc.start(t0 + idx * 0.15);
      osc.stop(t0 + idx * 0.15 + 0.58);
    });
    this.trackVoice(1.1);
  }
}

export const audio = new SpaceAudioEngine();
