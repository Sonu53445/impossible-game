(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;
      this.ambientNodes = [];
      this.ambientRunning = false;

      this.muted = false;
      this.musicVolume = 0.6;
      this.sfxVolume = 0.8;
      this.gravityMood = 1;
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

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.applyVolumes();
      this.startAmbient();
    }

    applyVolumes() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const master = this.muted ? 0 : 1;
      this.masterGain.gain.setTargetAtTime(master, now, 0.04);
      this.musicGain.gain.setTargetAtTime(this.musicVolume * 0.22, now, 0.08);
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume * 0.5, now, 0.04);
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

      // Soft warm minimal chord pad (D2, A2, E3, F#3)
      const freqs = [73.42, 110.0, 164.81, 185.0];
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 460;
      filter.Q.value = 0.8;
      filter.connect(this.musicGain);

      this.ambientFilter = filter;
      this.ambientNodes = freqs.map((f, idx) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        g.gain.value = idx === 0 ? 0.35 : 0.16;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        return { osc, baseFreq: f, gain: g };
      });
    }

    setGravityMood(gravity) {
      this.gravityMood = gravity;
      if (!this.ctx || !this.ambientNodes.length) return;
      const now = this.ctx.currentTime;
      const mult = gravity < 0 ? 0.94387 : 1.0; // subtle semitone/whole-tone shift
      this.ambientNodes.forEach((n) => {
        n.osc.frequency.setTargetAtTime(n.baseFreq * mult, now, 0.35);
      });
      if (this.ambientFilter) {
        this.ambientFilter.frequency.setTargetAtTime(gravity < 0 ? 340 : 480, now, 0.35);
      }
    }

    playTone({ freq = 440, endFreq = null, type = 'sine', duration = 0.18, gain = 0.25, delay = 0 }) {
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
      env.gain.linearRampToValueAtTime(gain, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(env);
      env.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playStep(onStair = false) {
      const base = onStair ? 293.66 : 246.94;
      const jitter = (Math.random() - 0.5) * 14;
      this.playTone({ freq: base + jitter, endFreq: base * 0.72, type: 'triangle', duration: 0.09, gain: 0.16 });
    }

    playRotate(dir = 1) {
      const f1 = dir > 0 ? 220 : 261.63;
      const f2 = dir > 0 ? 293.66 : 196.0;
      this.playTone({ freq: f1, endFreq: f2, type: 'sine', duration: 0.22, gain: 0.18 });
    }

    playIllusionAlign() {
      this.playTone({ freq: 587.33, type: 'sine', duration: 0.35, gain: 0.14, delay: 0 });
      this.playTone({ freq: 880.0, type: 'sine', duration: 0.42, gain: 0.11, delay: 0.06 });
    }

    playSwitch() {
      this.playTone({ freq: 440, type: 'triangle', duration: 0.18, gain: 0.22, delay: 0 });
      this.playTone({ freq: 659.25, type: 'sine', duration: 0.32, gain: 0.2, delay: 0.08 });
    }

    playDoorOpen() {
      this.playTone({ freq: 329.63, type: 'sine', duration: 0.24, gain: 0.2, delay: 0 });
      this.playTone({ freq: 493.88, type: 'sine', duration: 0.28, gain: 0.2, delay: 0.07 });
      this.playTone({ freq: 659.25, type: 'sine', duration: 0.45, gain: 0.22, delay: 0.14 });
    }

    playWrongDoor() {
      this.playTone({ freq: 185, endFreq: 138.59, type: 'sawtooth', duration: 0.26, gain: 0.11, delay: 0 });
      this.playTone({ freq: 146.83, endFreq: 110, type: 'triangle', duration: 0.3, gain: 0.14, delay: 0.08 });
    }

    playGravity(gravity) {
      if (gravity < 0) {
        this.playTone({ freq: 392, endFreq: 146.83, type: 'sine', duration: 0.45, gain: 0.24 });
        this.playTone({ freq: 587.33, endFreq: 220, type: 'triangle', duration: 0.48, gain: 0.14, delay: 0.05 });
      } else {
        this.playTone({ freq: 146.83, endFreq: 392, type: 'sine', duration: 0.45, gain: 0.24 });
        this.playTone({ freq: 220, endFreq: 587.33, type: 'triangle', duration: 0.48, gain: 0.14, delay: 0.05 });
      }
      this.setGravityMood(gravity);
    }

    playComplete() {
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
      notes.forEach((n, i) => {
        this.playTone({ freq: n, type: 'sine', duration: 0.55, gain: 0.18, delay: i * 0.09 });
      });
    }
  }

  global.ImpossibleAudio = new SoundEngine();
})(window);
