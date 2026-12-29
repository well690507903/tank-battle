/*
 * 钢铁前线 · 程序化音效
 * 使用 Web Audio API 实时合成，不依赖任何音频资源文件。
 * 浏览器要求用户交互后才能播放声音，因此首次按键或点击时会调用 unlock()。
 */
(function (TG) {
  'use strict';

  class AudioEngine {
    constructor(options) {
      const opts = options || {};
      this.muted = !!opts.muted;
      this.ctx = null;
      this.master = null;
      this.noiseBuffer = null;
      this.lastShotAt = 0;
    }

    get supported() {
      return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
    }

    unlock() {
      if (!this.supported) return;
      try {
        if (!this.ctx) {
          const AudioContextClass = window.AudioContext || window.webkitAudioContext;
          this.ctx = new AudioContextClass();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0 : 0.58;
          this.master.connect(this.ctx.destination);
          this.noiseBuffer = this.createNoiseBuffer();
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(function () {});
        }
      } catch (error) {
        this.ctx = null;
        this.master = null;
      }
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.58, this.ctx.currentTime, 0.02);
      }
    }

    createNoiseBuffer() {
      const length = Math.floor(this.ctx.sampleRate * 1.2);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      return buffer;
    }

    tone(options) {
      const ctx = this.ctx;
      const start = ctx.currentTime + (options.delay || 0);
      const duration = options.duration;
      const attack = options.attack === undefined ? 0.008 : options.attack;
      const volume = options.volume === undefined ? 0.05 : options.volume;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = options.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, options.frequency), start);
      if (options.endFrequency) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFrequency), start + duration);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(start);
      osc.stop(start + duration + 0.04);
    }

    noise(options) {
      const ctx = this.ctx;
      if (!this.noiseBuffer) return;
      const start = ctx.currentTime + (options.delay || 0);
      const duration = options.duration;
      const volume = options.volume === undefined ? 0.1 : options.volume;

      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = options.filterType || 'lowpass';
      filter.frequency.setValueAtTime(Math.max(30, options.frequency || 800), start);
      filter.Q.value = options.q === undefined ? 0.8 : options.q;
      if (options.endFrequency) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, options.endFrequency), start + duration);
      }

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      source.start(start);
      source.stop(start + duration + 0.04);
    }

    play(name, detail) {
      if (this.muted || !this.supported) return;
      if (!this.ctx) this.unlock();
      if (!this.ctx || !this.master) return;

      const extra = detail || {};
      try {
        switch (name) {
          case 'shoot': {
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            if (now - this.lastShotAt < 38) return;
            this.lastShotAt = now;
            if (extra.owner === 'player') {
              this.tone({ type: 'square', frequency: 640, endFrequency: 250, duration: 0.085, volume: 0.045 });
              this.noise({ filterType: 'highpass', frequency: 1500, duration: 0.045, volume: 0.035 });
            } else {
              this.tone({ type: 'square', frequency: 330, endFrequency: 150, duration: 0.11, volume: 0.025 });
            }
            break;
          }
          case 'hitBrick':
            this.noise({ filterType: 'bandpass', frequency: 820, endFrequency: 260, duration: 0.1, volume: 0.11, q: 0.9 });
            this.tone({ type: 'triangle', frequency: 150, endFrequency: 70, duration: 0.08, volume: 0.045 });
            break;
          case 'hitSteel':
            this.tone({ type: 'triangle', frequency: 1650, endFrequency: 980, duration: 0.075, volume: 0.035 });
            this.tone({ type: 'sine', frequency: 2400, endFrequency: 1900, duration: 0.045, volume: 0.02 });
            break;
          case 'hitArmor':
            this.tone({ type: 'square', frequency: 920, endFrequency: 520, duration: 0.065, volume: 0.045 });
            this.noise({ filterType: 'highpass', frequency: 1200, duration: 0.05, volume: 0.05 });
            break;
          case 'shieldBlock':
            this.tone({ type: 'sine', frequency: 880, endFrequency: 1680, duration: 0.16, volume: 0.055 });
            this.tone({ type: 'triangle', frequency: 1320, endFrequency: 2200, duration: 0.1, volume: 0.026, delay: 0.02 });
            break;
          case 'bulletClash':
            this.noise({ filterType: 'highpass', frequency: 1800, duration: 0.08, volume: 0.075 });
            this.tone({ type: 'triangle', frequency: 950, endFrequency: 1500, duration: 0.06, volume: 0.03 });
            break;
          case 'enemyDestroyed':
            this.noise({ filterType: 'lowpass', frequency: 1200, endFrequency: 130, duration: 0.34, volume: 0.18 });
            this.tone({ type: 'sine', frequency: 130, endFrequency: 42, duration: 0.36, volume: 0.16 });
            break;
          case 'playerHit':
            this.noise({ filterType: 'lowpass', frequency: 1000, endFrequency: 90, duration: 0.46, volume: 0.22 });
            this.tone({ type: 'sawtooth', frequency: 190, endFrequency: 45, duration: 0.42, volume: 0.09 });
            break;
          case 'baseDestroyed':
            this.noise({ filterType: 'lowpass', frequency: 900, endFrequency: 50, duration: 0.85, volume: 0.28 });
            this.tone({ type: 'sine', frequency: 100, endFrequency: 30, duration: 0.8, volume: 0.2 });
            this.tone({ type: 'sawtooth', frequency: 170, endFrequency: 44, duration: 0.55, volume: 0.06 });
            break;
          case 'spawn':
            this.tone({ type: 'triangle', frequency: 230, endFrequency: 380, duration: 0.1, volume: 0.022 });
            break;
          case 'levelClear':
            [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
              this.tone({ type: 'triangle', frequency: frequency, duration: 0.2, volume: 0.07, delay: index * 0.1 });
              this.tone({ type: 'sine', frequency: frequency * 0.5, duration: 0.22, volume: 0.035, delay: index * 0.1 });
            });
            break;
          case 'victory':
            [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((frequency, index) => {
              this.tone({ type: 'triangle', frequency: frequency, duration: 0.3, volume: 0.07, delay: index * 0.12 });
              this.tone({ type: 'sine', frequency: frequency * 0.5, duration: 0.34, volume: 0.036, delay: index * 0.12 });
            });
            break;
          case 'gameOver':
            [392, 329.63, 261.63, 196].forEach((frequency, index) => {
              this.tone({ type: 'sawtooth', frequency: frequency, endFrequency: frequency * 0.82, duration: 0.34, volume: 0.045, delay: index * 0.16 });
            });
            break;
          case 'click':
            this.tone({ type: 'sine', frequency: 620, endFrequency: 780, duration: 0.055, volume: 0.035 });
            break;
          case 'pause':
            this.tone({ type: 'sine', frequency: 520, endFrequency: 390, duration: 0.12, volume: 0.04 });
            break;
          case 'resume':
            this.tone({ type: 'sine', frequency: 460, endFrequency: 700, duration: 0.12, volume: 0.04 });
            break;
          default:
            break;
        }
      } catch (error) {
        // 音效是增强体验的可选功能，任何合成异常都不应影响游戏运行。
      }
    }
  }

  TG.AudioEngine = AudioEngine;
})((typeof window !== 'undefined' ? window : globalThis).TankGame =
  (typeof window !== 'undefined' ? window : globalThis).TankGame || {});
