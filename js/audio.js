(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.ambientNodes = [];
      this.ambientFilter = null;
      this.ambientLfo = null;
      this.ambientRunning = false;
      this.noiseBuffer = null;

      this.muted = false;
      this.musicVolume = 0.6;
      this.sfxVolume = 0.8;
      this.gravityMood = 1;

      this.cooldowns = Object.create(null);
      this.stepCounter = 0;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      // Gentle dynamics compressor to prevent clipping on overlapping notes
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.15;

      this.musicGain.connect(this.compressor);
      this.sfxGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.createNoiseBuffer();
      this.applyVolumes();
      this.startAmbient();
    }

    createNoiseBuffer() {
      if (!this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.8);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        // Soft pink-ish tilt so noise sounds like stone/air rather than harsh static
        last = (last + 0.08 * white) / 1.08;
        data[i] = last * 2.8;
      }
      this.noiseBuffer = buffer;
    }

    canPlay(key, minGapMs) {
      const now = performance.now();
      const prev = this.cooldowns[key] || 0;
      if (now - prev < minGapMs) return false;
      this.cooldowns[key] = now;
      return true;
    }

    applyVolumes() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const master = this.muted ? 0 : 1;
      this.masterGain.gain.setTargetAtTime(master, now, 0.04);
      this.musicGain.gain.setTargetAtTime(this.musicVolume * 0.24, now, 0.08);
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume * 0.56, now, 0.04);
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      this.applyVolumes();
    }

    setMusicVolume(v) {
      this.musicVolume = Math.max(0, Math.min(1, v));
      this.applyVolumes();
    }

    setSfxVolume(v) {
      this.sfxVolume = Math.max(0, Math.min(1, v));
      this.applyVolumes();
    }

    startAmbient() {
      if (!this.ctx || this.ambientRunning) return;
      this.ambientRunning = true;

      // Warm minimal architectural chord pad (D2, A2, E3, F#3, A3)
      const specs = [
        { f: 73.42, type: 'sine', gain: 0.34, detune: -3 },
        { f: 110.0, type: 'triangle', gain: 0.14, detune: 2 },
        { f: 164.81, type: 'sine', gain: 0.13, detune: -4 },
        { f: 185.0, type: 'triangle', gain: 0.08, detune: 5 },
        { f: 220.0, type: 'sine', gain: 0.09, detune: 0 }
      ];

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 440;
      filter.Q.value = 0.7;
      filter.connect(this.musicGain);
      this.ambientFilter = filter;

      // Slow breathing LFO on ambient filter
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09;
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      this.ambientLfo = lfo;

      this.ambientNodes = specs.map((s) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = s.type;
        osc.frequency.value = s.f;
        osc.detune.value = s.detune;
        g.gain.value = s.gain;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        return { osc, baseFreq: s.f, gain: g };
      });
    }

    setGravityMood(gravity) {
      this.gravityMood = gravity;
      if (!this.ctx || !this.ambientNodes.length) return;
      const now = this.ctx.currentTime;
      const mult = gravity < 0 ? 0.94387 : 1.0;
      this.ambientNodes.forEach((n) => {
        n.osc.frequency.setTargetAtTime(n.baseFreq * mult, now, 0.4);
      });
      if (this.ambientFilter) {
        this.ambientFilter.frequency.setTargetAtTime(gravity < 0 ? 310 : 450, now, 0.4);
      }
    }

    playTone({
      freq = 440,
      endFreq = null,
      type = 'sine',
      duration = 0.18,
      gain = 0.25,
      delay = 0,
      attack = 0.012,
      filterFreq = null
    }) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain, now + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      if (filterFreq) {
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterFreq, now);
        osc.connect(filter);
        filter.connect(env);
      } else {
        osc.connect(env);
      }

      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    }

    playNoise({
      duration = 0.08,
      gain = 0.08,
      filterType = 'bandpass',
      freq = 900,
      endFreq = null,
      q = 1.2,
      delay = 0
    }) {
      if (!this.ctx || this.muted || !this.noiseBuffer) return;
      const now = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
      }
      filter.Q.value = q;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain, now + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      src.start(now);
      src.stop(now + duration + 0.02);
    }

    playStep(onStair = false) {
      if (!this.canPlay('step', 75)) return;
      this.stepCounter = (this.stepCounter + 1) % 2;
      const parityShift = this.stepCounter === 0 ? 1.0 : 1.055;
      const base = (onStair ? 311.13 : 233.08) * parityShift;
      const jitter = (Math.random() - 0.5) * 10;

      // Soft stone-tap body + subtle brush texture
      this.playTone({
        freq: base + jitter,
        endFreq: base * 0.64,
        type: 'triangle',
        duration: 0.085,
        gain: 0.14,
        attack: 0.005,
        filterFreq: 1100
      });
      this.playNoise({
        duration: 0.045,
        gain: 0.045,
        filterType: 'bandpass',
        freq: onStair ? 1400 : 950,
        q: 1.6
      });
    }

    playLand(intensity = 1) {
      if (!this.canPlay('land', 90)) return;
      const g = Math.min(1.4, Math.max(0.4, intensity));
      this.playTone({
        freq: 145 * g,
        endFreq: 78,
        type: 'sine',
        duration: 0.12,
        gain: 0.13 * g,
        attack: 0.006
      });
      this.playNoise({
        duration: 0.06,
        gain: 0.04 * g,
        filterType: 'lowpass',
        freq: 650,
        q: 0.8
      });
    }

    playRotate(dir = 1) {
      if (!this.canPlay('rotate', 90)) return;
      const f1 = dir > 0 ? 220 : 261.63;
      const f2 = dir > 0 ? 293.66 : 196.0;
      this.playTone({
        freq: f1,
        endFreq: f2,
        type: 'sine',
        duration: 0.26,
        gain: 0.15,
        attack: 0.02
      });
      this.playNoise({
        duration: 0.22,
        gain: 0.04,
        filterType: 'bandpass',
        freq: dir > 0 ? 420 : 540,
        endFreq: dir > 0 ? 680 : 320,
        q: 1.8
      });
    }

    playIllusionAlign() {
      if (!this.canPlay('align', 280)) return;
      this.playTone({ freq: 587.33, type: 'sine', duration: 0.42, gain: 0.12, delay: 0, attack: 0.02 });
      this.playTone({ freq: 880.0, type: 'sine', duration: 0.52, gain: 0.1, delay: 0.055, attack: 0.02 });
      this.playTone({ freq: 1174.66, type: 'sine', duration: 0.45, gain: 0.05, delay: 0.11, attack: 0.025 });
    }

    playSwitch() {
      if (!this.canPlay('switch', 140)) return;
      this.playTone({ freq: 220, endFreq: 329.63, type: 'triangle', duration: 0.14, gain: 0.18, delay: 0 });
      this.playTone({ freq: 440, type: 'triangle', duration: 0.2, gain: 0.19, delay: 0.03 });
      this.playTone({ freq: 659.25, type: 'sine', duration: 0.42, gain: 0.18, delay: 0.09 });
    }

    playBridgeRise() {
      if (!this.canPlay('bridge', 180)) return;
      this.playTone({ freq: 196.0, endFreq: 293.66, type: 'sine', duration: 0.34, gain: 0.14, delay: 0.06 });
      this.playTone({ freq: 392.0, type: 'triangle', duration: 0.38, gain: 0.09, delay: 0.14, filterFreq: 1200 });
    }

    playDoorOpen() {
      if (!this.canPlay('door', 180)) return;
      this.playNoise({
        duration: 0.28,
        gain: 0.06,
        filterType: 'bandpass',
        freq: 360,
        endFreq: 820,
        q: 1.5,
        delay: 0.02
      });
      this.playTone({ freq: 329.63, type: 'sine', duration: 0.28, gain: 0.18, delay: 0 });
      this.playTone({ freq: 493.88, type: 'sine', duration: 0.32, gain: 0.18, delay: 0.07 });
      this.playTone({ freq: 659.25, type: 'sine', duration: 0.5, gain: 0.2, delay: 0.14 });
    }

    playWrongDoor() {
      if (!this.canPlay('wrongDoor', 220)) return;
      this.playTone({ freq: 185, endFreq: 138.59, type: 'sawtooth', duration: 0.26, gain: 0.09, delay: 0, filterFreq: 680 });
      this.playTone({ freq: 146.83, endFreq: 110, type: 'triangle', duration: 0.32, gain: 0.13, delay: 0.08 });
    }

    playBlocked() {
      if (!this.canPlay('blocked', 160)) return;
      this.playTone({ freq: 165, endFreq: 130, type: 'sine', duration: 0.1, gain: 0.07, attack: 0.005 });
    }

    playGravity(gravity) {
      if (!this.canPlay('gravity', 260)) return;
      if (gravity < 0) {
        this.playTone({ freq: 440, endFreq: 146.83, type: 'sine', duration: 0.52, gain: 0.22, attack: 0.025 });
        this.playTone({ freq: 659.25, endFreq: 220, type: 'triangle', duration: 0.54, gain: 0.12, delay: 0.05, filterFreq: 1100 });
        this.playNoise({ duration: 0.45, gain: 0.06, filterType: 'bandpass', freq: 720, endFreq: 240, q: 1.2 });
      } else {
        this.playTone({ freq: 146.83, endFreq: 440, type: 'sine', duration: 0.52, gain: 0.22, attack: 0.025 });
        this.playTone({ freq: 220, endFreq: 659.25, type: 'triangle', duration: 0.54, gain: 0.12, delay: 0.05, filterFreq: 1300 });
        this.playNoise({ duration: 0.45, gain: 0.06, filterType: 'bandpass', freq: 240, endFreq: 760, q: 1.2 });
      }
      this.setGravityMood(gravity);
    }

    playComplete() {
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66];
      notes.forEach((n, i) => {
        this.playTone({
          freq: n,
          type: 'sine',
          duration: 0.65,
          gain: i === notes.length - 1 ? 0.14 : 0.17,
          delay: i * 0.085,
          attack: 0.02
        });
      });
    }
  }

  global.ImpossibleAudio = new SoundEngine();
})(window);
