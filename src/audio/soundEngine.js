/**
 * V3 Clean Motorsport Audio & Cheerful KartRider-Style Pop-Synth BGM Engine.
 * Completely replaces harsh buzzing sawtooths & eerie tones with:
 * - Warm, low-fatigue multi-gear kart engine purr (soft lowpass triangle + gentle sub rumble)
 * - Clean rubber-on-asphalt drift whoosh (no piercing screech!)
 * - Upbeat major-key KartRider Village-style pop-synth BGM (kick, hi-hat, snare, bouncy bass, bright chords & cheerful hook)
 * - Punchy filtered jet-whoosh nitro & crystal chimes
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.driftGain = null;
    this.driftFilter = null;
    this.noiseBuffer = null;

    this.bgmTimer = null;
    this.bgmNextTime = 0;
    this.bgmStep = 0;
    this.kartAudioCfg = { baseHz: 68, maxHz: 155 };
    this.racingActive = false;
  }

  unlock() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.36 : 0;
      this.masterGain.connect(this.ctx.destination);
      this._buildContinuousNodes();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(on ? 0.36 : 0, this.ctx.currentTime, 0.04);
    }
  }

  toggle() {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  _buildContinuousNodes() {
    const ctx = this.ctx;

    // 1. Warm sporty kart engine (soft triangle + warm sub sine through silky lowpass — NEVER harsh!)
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc2 = ctx.createOscillator();
    this.engineFilter = ctx.createBiquadFilter();
    this.engineGain = ctx.createGain();

    this.engineOsc1.type = 'triangle';
    this.engineOsc2.type = 'sine';
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineFilter.Q.value = 0.8;
    this.engineGain.gain.value = 0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc1.start();
    this.engineOsc2.start();

    // Shared pink-ish smooth noise buffer for tires, hi-hats, snare & jet whoosh
    const bufLen = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }

    // 2. Soft rubber-on-asphalt tire scrub (warm mid bandpass, zero ear-piercing screech!)
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    noiseSrc.loop = true;

    this.driftFilter = ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 780;
    this.driftFilter.Q.value = 1.1;

    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0;

    noiseSrc.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.masterGain);
    noiseSrc.start();
  }

  startRaceAudio(kartConfig) {
    this.unlock();
    const base = kartConfig.audio ? Math.min(82, Math.max(52, kartConfig.audio.baseHz * 0.72)) : 66;
    this.kartAudioCfg = { baseHz: base, maxHz: base * 2.35 };
    this.racingActive = true;
    this._startBGM();
  }

  stopRaceAudio() {
    this.racingActive = false;
    if (this.ctx && this.engineGain && this.driftGain) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      this.driftGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
    }
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  updateContinuous(kart) {
    if (!this.ctx || !this.racingActive || !this.enabled) return;
    const now = this.ctx.currentTime;
    const a = this.kartAudioCfg;
    const speedNorm = Math.min(1.45, Math.max(0, kart.speed / kart.p.maxSpeed));

    // Realistic 4-gear RPM sawtooth curve so engine purrs musically instead of endless rising siren!
    const gearFloat = speedNorm * 3.2;
    const gearSaw = (gearFloat % 1.0) * 0.52 + Math.min(1, speedNorm) * 0.48;
    const boostLift = kart.nitroTimer > 0 ? 22 : kart.miniBoostTimer > 0 ? 11 : 0;

    const freq = a.baseHz + gearSaw * (a.maxHz - a.baseHz) + boostLift;
    this.engineOsc1.frequency.setTargetAtTime(freq, now, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * 0.5, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(220 + gearSaw * 380 + boostLift * 8, now, 0.07);
    this.engineGain.gain.setTargetAtTime(0.032 + Math.min(1, speedNorm) * 0.036, now, 0.07);

    // Subtle warm tire drift scrub
    const drifting = kart.driftState !== 'none' && !kart.airborne && kart.speed > 14;
    const slipAmp = drifting ? Math.min(0.065, Math.abs(kart.slipAngle) * 0.085) : 0;
    const surfHz = kart.surfaceType === 'ice' ? 1150 : kart.isOptimalDrift ? 920 : 720;
    this.driftFilter.frequency.setTargetAtTime(surfHz, now, 0.06);
    this.driftGain.gain.setTargetAtTime(slipAmp, now, 0.05);
  }

  _note(freq, dur, { type = 'triangle', vol = 0.16, time = null, filterHz = 2800, endFreq = null } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = time ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), t0 + dur);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(filterHz, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _whoosh(dur, startHz, endHz, vol = 0.18, time = null) {
    if (!this.ctx || !this.enabled || !this.noiseBuffer) return;
    const t0 = time ?? this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(startHz, t0);
    flt.frequency.exponentialRampToValueAtTime(Math.max(80, endHz), t0 + dur);
    flt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.masterGain);
    src.start(t0, Math.random() * 0.5, dur + 0.04);
  }

  _kick(time, vol = 0.22) {
    this._note(135, 0.14, { type: 'sine', vol, time, filterHz: 420, endFreq: 46 });
  }

  _hat(time, vol = 0.045) {
    this._whoosh(0.045, 5200, 6800, vol, time);
  }

  _snare(time, vol = 0.085) {
    this._whoosh(0.11, 1800, 900, vol, time);
    this._note(210, 0.08, { type: 'triangle', vol: vol * 0.65, time, endFreq: 110 });
  }

  playCountdown(isGo = false) {
    this.unlock();
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    if (isGo) {
      // Bright C-Major arcade launch chord!
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        this._note(f, 0.36, { type: 'triangle', vol: 0.14, time: t + i * 0.025, filterHz: 3200 })
      );
    } else {
      this._note(523.25, 0.15, { type: 'sine', vol: 0.20, time: t, filterHz: 1800 });
    }
  }

  playEvent(evt) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    switch (evt.type) {
      case 'SUPER_START':
        this._whoosh(0.45, 420, 2200, 0.22, t);
        this._kick(t, 0.26);
        this._note(587.33, 0.22, { type: 'triangle', vol: 0.15, time: t + 0.02 });
        this._note(880.0, 0.30, { type: 'triangle', vol: 0.16, time: t + 0.09 });
        break;
      case 'MINI_BOOST':
      case 'LANDING_BOOST':
        this._whoosh(0.22, 500, 1600, 0.15, t);
        this._note(440, 0.14, { type: 'triangle', vol: 0.11, time: t, endFreq: 587 });
        break;
      case 'DOUBLE_BOOST':
        this._whoosh(0.28, 600, 2100, 0.18, t);
        this._note(523.25, 0.14, { type: 'triangle', vol: 0.13, time: t });
        this._note(783.99, 0.20, { type: 'triangle', vol: 0.15, time: t + 0.08 });
        break;
      case 'NITRO_READY':
        this._note(1046.5, 0.14, { type: 'sine', vol: 0.14, time: t });
        this._note(1318.5, 0.22, { type: 'sine', vol: 0.15, time: t + 0.07 });
        break;
      case 'NITRO_USE':
      case 'CWW_BOOST':
        this._whoosh(0.55, 340, 2600, 0.26, t);
        this._kick(t, 0.28);
        this._note(392, 0.26, { type: 'triangle', vol: 0.14, time: t, endFreq: 784 });
        break;
      case 'SKILL_USE':
        this._whoosh(0.38, 650, 2800, 0.18, t);
        [523.25, 659.25, 987.77].forEach((f, i) =>
          this._note(f, 0.28, { type: 'sine', vol: 0.13, time: t + i * 0.05 })
        );
        break;
      case 'PAD_BOOST':
      case 'DRAFT_BOOST':
        this._whoosh(0.25, 700, 2200, 0.16, t);
        this._note(659.25, 0.18, { type: 'sine', vol: 0.11, time: t, endFreq: 987.77 });
        break;
      case 'CHAIN_DRIFT': {
        const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
        const f = notes[Math.min(notes.length - 1, Math.max(0, (evt.count || 1) - 1))];
        this._note(f, 0.15, { type: 'sine', vol: 0.13, time: t });
        break;
      }
      case 'WALL_HIT':
        this._note(110, 0.12, { type: 'sine', vol: 0.22, time: t, endFreq: 48 });
        this._whoosh(0.10, 450, 180, 0.14, t);
        break;
      case 'KART_BUMP': {
        const amp = 0.10 + (evt.intensity || 0.5) * 0.14;
        this._note(145, 0.09, { type: 'sine', vol: amp, time: t, endFreq: 68 });
        this._whoosh(0.07, 520, 240, amp * 0.55, t);
        break;
      }
      case 'NEW_LAP':
        [523.25, 659.25, 783.99].forEach((f, i) =>
          this._note(f, 0.22, { type: 'triangle', vol: 0.14, time: t + i * 0.07 })
        );
        break;
      case 'FINISH':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
          this._note(f, 0.42, { type: 'triangle', vol: 0.16, time: t + i * 0.085 })
        );
        break;
    }
  }

  /**
   * Lookahead Web Audio scheduler playing an upbeat, sunny C-major KartRider Village pop-synth loop!
   */
  _startBGM() {
    if (this.bgmTimer) clearInterval(this.bgmTimer);
    if (!this.ctx) return;

    const stepDur = 60 / 132 / 2; // 132 BPM 8th-notes (0.227s/step, 32-step sunny 4-bar loop)
    // Bright KartRider progression: Cmaj7 -> G6 -> Am7 -> Fmaj7 (8 steps per bar)
    const bassProg = [
      130.81, 0, 130.81, 196.00, 130.81, 0, 164.81, 196.00, // C
       98.00, 0,  98.00, 146.83,  98.00, 0, 123.47, 146.83, // G
      110.00, 0, 110.00, 164.81, 110.00, 0, 130.81, 164.81, // Am
       87.31, 0,  87.31, 130.81,  87.31, 0, 110.00, 130.81, // F
    ];
    const chords = [
      [261.63, 329.63, 392.00], // C
      [246.94, 293.66, 392.00], // G
      [261.63, 329.63, 440.00], // Am
      [261.63, 349.23, 440.00], // F
    ];
    // Cheerful bouncy KartRider-inspired arcade melody hook (0 = rest)
    const melody = [
      523.25, 0, 659.25, 783.99, 0, 659.25, 587.33, 523.25,
      587.33, 0, 783.99, 659.25, 0, 587.33, 493.88, 0,
      523.25, 0, 659.25, 880.00, 0, 783.99, 659.25, 523.25,
      698.46, 0, 659.25, 587.33, 523.25, 0, 587.33, 0,
    ];

    this.bgmStep = 0;
    this.bgmNextTime = this.ctx.currentTime + 0.08;

    this.bgmTimer = setInterval(() => {
      if (!this.racingActive || !this.enabled || !this.ctx) return;
      while (this.bgmNextTime < this.ctx.currentTime + 0.16) {
        const s = this.bgmStep % 32;
        const bar = Math.floor(s / 8);
        const t = this.bgmNextTime;

        // Clean 4-on-the-floor pop beat
        if (s % 2 === 0) this._kick(t, 0.14);
        if (s % 4 === 2) this._snare(t, 0.055);
        if (s % 2 === 1) this._hat(t, 0.028);

        // Bouncy warm bass
        const bf = bassProg[s];
        if (bf > 0) this._note(bf, stepDur * 0.85, { type: 'triangle', vol: 0.075, time: t, filterHz: 620 });

        // Warm rhythmic chord comp on downbeats & syncopation
        if (s % 8 === 0 || s % 8 === 3) {
          for (const cf of chords[bar]) {
            this._note(cf, stepDur * 1.4, { type: 'sine', vol: 0.032, time: t, filterHz: 1400 });
          }
        }

        // Cheerful melody hook
        const mf = melody[s];
        if (mf > 0) {
          this._note(mf, stepDur * 0.9, { type: 'triangle', vol: 0.052, time: t, filterHz: 2200 });
        }

        this.bgmNextTime += stepDur;
        this.bgmStep++;
      }
    }, 50);
  }
}
