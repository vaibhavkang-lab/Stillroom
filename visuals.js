/**
 * Stillroom — Full-Screen Generative Canvas Visual Engine
 * Strict two-color black-and-white minimalist visual architecture (#000000 / #FFFFFF).
 *
 * Implements the 4 core generative visual modes (Focus, Relax, Sleep, Decompress)
 * plus all 16 sub-soundscape variations using pure HTML5 Canvas 2D:
 *   - High-DPI (devicePixelRatio) sharp Retina scaling
 *   - Direct Web Audio API AnalyserNode FFT & time-domain reactivity (zero per-frame allocations)
 *   - High-performance additive ('lighter' / 'screen') glow-blending via pre-baked offscreen glow sprites
 *   - Dynamic unobstructed stage bounds to guarantee zero overlap with the Play button and mobile dock
 *   - Pure blank black mode during onboarding / start selection
 */

export const STATE_PALETTES = {
  focus: {
    bg: [0, 0, 0],
    a1: [255, 255, 255],
    a2: [188, 188, 188],
  },
  relax: {
    bg: [0, 0, 0],
    a1: [248, 248, 248],
    a2: [172, 172, 172],
  },
  sleep: {
    bg: [0, 0, 0],
    a1: [218, 218, 218],
    a2: [134, 134, 134],
  },
  decompress: {
    bg: [0, 0, 0],
    a1: [255, 255, 255],
    a2: [178, 178, 178],
  },
};

const DEFAULT_SUBSOUND_BY_STATE = {
  focus: 'focus_deep_flow',
  relax: 'relax_liquid_calm',
  sleep: 'sleep_deep_sleep',
  decompress: 'decompress_cortisol_flush',
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function rgbStr(arr, alpha = 1) {
  return `rgba(${Math.round(arr[0])}, ${Math.round(arr[1])}, ${Math.round(arr[2])}, ${Math.max(0, Math.min(1, alpha))})`;
}

function smoothWaveNoise(u, t, seed) {
  return (
    Math.sin(u * 4.1 + t * 0.42 + seed * 1.7) * 0.52 +
    Math.sin(u * 7.8 - t * 0.29 + seed * 3.1) * 0.28 +
    Math.cos(u * 12.3 + t * 0.19 - seed * 2.3) * 0.14 +
    Math.sin(u * 2.1 + t * 0.14 + seed * 0.8) * 0.36
  );
}

/**
 * Pre-renders a monochrome radial glow sprite onto a tiny offscreen canvas once at startup.
 * Drawing cached sprites with 'lighter'/'screen' compositing achieves buttery 60fps glow
 * without expensive per-particle radial gradient creation or GPU-stalling shadowBlur calls.
 */
function createMonochromeGlowSprite(size, coreStop, midStop) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  const half = size / 2;
  const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(255, 255, 255, ${coreStop})`);
  grad.addColorStop(0.36, `rgba(235, 235, 235, ${midStop})`);
  grad.addColorStop(0.72, `rgba(180, 180, 180, ${midStop * 0.25})`);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);
  return c;
}

export class StillroomVisuals {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object|AnalyserNode|null} audioSource StillroomAudioEngine instance or raw Web Audio AnalyserNode
   */
  constructor(canvas, audioSource = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

    // Support both StillroomAudioEngine (with getAudioMetrics/getAnalyserNode) and raw AnalyserNode
    this.audio = audioSource && typeof audioSource.getAudioMetrics === 'function' ? audioSource : null;
    this.directAnalyser =
      audioSource && typeof audioSource.getByteFrequencyData === 'function' ? audioSource : null;

    // Reusable typed arrays for zero-allocation AnalyserNode reads
    this._freqBuf = null;
    this._timeBuf = null;
    this._directBands = new Float32Array(16);

    // High-DPI dimensions
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Pre-baked offscreen monochrome glow sprites for high-performance additive blending
    this.glowOrbSprite = createMonochromeGlowSprite(128, 0.92, 0.38);
    this.softMistSprite = createMonochromeGlowSprite(128, 0.34, 0.14);

    // Active mode & smooth sub-sound cross-fader
    this.targetState = 'focus';
    this.activeSubSound = DEFAULT_SUBSOUND_BY_STATE.focus;
    this.prevSubSound = null;
    this.subCrossfade = 1.0;

    // 'blank' | 'calibrating' | 'room'
    this.mode = 'blank';
    this.calibrationProgress = 0;

    // Unobstructed visual stage bounds (between top bar and bottom dock)
    this.stageTop = 58;
    this.stageBottom = Math.max(220, this.height - 250);
    this.targetStageTop = this.stageTop;
    this.targetStageBottom = this.stageBottom;
    this.cinemaFullStage = false;

    // Smoothly interpolated monochrome luminance palette
    this.currentBg = [...STATE_PALETTES.focus.bg];
    this.currentA1 = [...STATE_PALETTES.focus.a1];
    this.currentA2 = [...STATE_PALETTES.focus.a2];

    // Smoothed audio-reactive envelopes
    this.smoothEnergy = 0.04;
    this.smoothSubBass = 0.03;
    this.smoothBass = 0.03;
    this.smoothMid = 0.03;
    this.smoothHigh = 0.02;
    this.smoothPulse = 0;
    this.smoothBands = new Float32Array(16);

    // Sleep luminance dimming (1.0 -> 0.24 over final 2 minutes)
    this.sleepLuminance = 1.0;

    // Breathwork Tunnel state
    this.breathActive = false;
    this.breathScale = 1.0;
    this.breathLevel = 0.5;
    this.breathProgress = 0.0;
    this.breathPhaseType = 'idle';

    // Interactive pointer ripples & particle attraction/repulsion
    this.pointer = { x: -9999, y: -9999, active: false, down: false };
    this.ripples = [];
    this.lastDragRippleTs = 0;

    // Event-driven pulse & exhale shockwave pools
    this.beatWaves = [];
    this.lastTriggeredPulseTs = 0;
    this.exhaleShockwaves = [];
    this.lastSwellPeakState = false;

    // Pre-allocated particle pools (zero per-frame allocations)
    this.rainStreaks = Array.from({ length: 64 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      len: 20 + Math.random() * 42,
      speed: 220 + Math.random() * 230,
      alpha: 0.14 + Math.random() * 0.24,
    }));
    this.rainBottomRipples = [];

    this.spores = Array.from({ length: 88 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      vx: 10 + Math.random() * 18,
      vy: -(4 + Math.random() * 14),
      r: 1.1 + Math.random() * 2.4,
      phase: Math.random() * Math.PI * 2,
      tint: Math.random(),
    }));

    this.sleepBokeh = Array.from({ length: 16 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      vx: (Math.random() - 0.5) * 5,
      vy: (Math.random() - 0.5) * 4,
      r: 26 + Math.random() * 58,
      phase: Math.random() * Math.PI * 2,
      speed: 0.22 + Math.random() * 0.34,
      tint: Math.random(),
    }));

    this.sleepStars = Array.from({ length: 68 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      vx: (Math.random() - 0.5) * 2.4,
      vy: -2 - Math.random() * 3.4,
      r: 0.6 + Math.random() * 1.35,
      phase: Math.random() * Math.PI * 2,
      speed: 0.38 + Math.random() * 0.68,
    }));

    this.embers = Array.from({ length: 60 }, () => ({
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      vy: -(12 + Math.random() * 26),
      drift: Math.random() * Math.PI * 2,
      r: 1.1 + Math.random() * 2.4,
      life: Math.random(),
    }));

    this.moonRipples = Array.from({ length: 7 }, (_, i) => ({
      x: this.width * (0.2 + Math.random() * 0.6),
      y: this.height * (0.24 + Math.random() * 0.42),
      life: i / 7,
      maxR: 110 + Math.random() * 130,
    }));

    this.auraLobes = Array.from({ length: 7 }, (_, i) => ({
      angleOffset: (i / 7) * Math.PI * 2,
      orbitSpeed: (0.18 + (i % 3) * 0.08) * (i % 2 === 0 ? 1 : -1),
      distFactor: 0.16 + (i % 3) * 0.11,
      sizeFactor: 0.42 + (i % 2) * 0.17,
      tint: i / 6,
    }));

    this.orbitTrailA = [];
    this.orbitTrailB = [];

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rafId = null;
    this.startTime = performance.now();
    this.lastFrameTime = this.startTime;

    this._onResize = this.resize.bind(this);
    window.addEventListener('resize', this._onResize, { passive: true });
    window.addEventListener('orientationchange', this._onResize, { passive: true });
    this._bindPointerEvents();
    this.resize();
  }

  /**
   * Attach or swap a Web Audio AnalyserNode at runtime.
   */
  setAnalyser(analyserNode) {
    this.directAnalyser =
      analyserNode && typeof analyserNode.getByteFrequencyData === 'function' ? analyserNode : null;
    this._freqBuf = null;
    this._timeBuf = null;
  }

  _readAudioMetrics(t) {
    // Primary path: StillroomAudioEngine provides rich FFT bands + beat/orbit/thunder telemetry
    if (this.audio && typeof this.audio.getAudioMetrics === 'function') {
      return this.audio.getAudioMetrics();
    }

    // Direct AnalyserNode path: extract sub-bass, bass, mid, high, RMS energy & 16 log bands
    const analyser =
      this.directAnalyser ||
      (this.audio && typeof this.audio.getAnalyserNode === 'function'
        ? this.audio.getAnalyserNode()
        : null);

    if (!analyser) {
      return {
        energy: 0.04,
        rms: 0.03,
        subBass: 0.03,
        bass: 0.03,
        mid: 0.03,
        high: 0.02,
        pulse: 0,
        swell: 0.5 + 0.5 * Math.sin(t * 0.45),
        orbitAngle: t * 0.45,
        thunder: 0,
        bands: this._directBands,
        spectrum: null,
        waveform: null,
      };
    }

    const binCount = analyser.frequencyBinCount;
    if (!this._freqBuf || this._freqBuf.length !== binCount) {
      this._freqBuf = new Uint8Array(binCount);
    }
    const fftSize = analyser.fftSize;
    if (!this._timeBuf || this._timeBuf.length !== fftSize) {
      this._timeBuf = new Uint8Array(fftSize);
    }

    analyser.getByteFrequencyData(this._freqBuf);
    analyser.getByteTimeDomainData(this._timeBuf);

    // 16 logarithmically spaced spectrum bands
    for (let b = 0; b < 16; b++) {
      const start = Math.floor(Math.pow(binCount, b / 16)) - 1;
      const end = Math.max(start + 1, Math.floor(Math.pow(binCount, (b + 1) / 16)));
      let sum = 0;
      const s = Math.max(0, start);
      const e = Math.min(binCount, end);
      for (let i = s; i < e; i++) sum += this._freqBuf[i];
      this._directBands[b] = sum / ((e - s) * 255);
    }

    let rmsAcc = 0;
    for (let i = 0; i < this._timeBuf.length; i += 4) {
      const v = (this._timeBuf[i] - 128) / 128;
      rmsAcc += v * v;
    }
    const rms = Math.sqrt(rmsAcc / (this._timeBuf.length / 4));

    const subBass = (this._directBands[0] + this._directBands[1]) * 0.5;
    const bass = (this._directBands[1] + this._directBands[2] + this._directBands[3]) / 3;
    const mid =
      (this._directBands[4] + this._directBands[5] + this._directBands[6] + this._directBands[7]) / 4;
    const high =
      (this._directBands[10] + this._directBands[11] + this._directBands[12] + this._directBands[13]) / 4;
    const energy = Math.min(1, bass * 0.4 + mid * 0.35 + high * 0.15 + rms * 0.65);

    return {
      energy,
      rms,
      subBass,
      bass,
      mid,
      high,
      pulse: Math.max(0, bass - this.smoothBass) * 2.2,
      swell: 0.5 + 0.5 * Math.sin(t * 0.45),
      orbitAngle: t * 0.45,
      thunder: 0,
      bands: this._directBands,
      spectrum: this._freqBuf,
      waveform: this._timeBuf,
    };
  }

  _bindPointerEvents() {
    const onDown = (e) => {
      if (this.mode !== 'room') return;
      if (e.target.closest && e.target.closest('.sheet, button, input, .intent-card, .bottom-dock, .top-bar')) {
        return;
      }
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.active = true;
      this.pointer.down = true;
      this.spawnRipple(e.clientX, e.clientY, 1.0);
    };

    const onMove = (e) => {
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.active = true;

      if (this.pointer.down && this.mode === 'room') {
        const now = performance.now();
        if (now - this.lastDragRippleTs > 95 && Math.hypot(dx, dy) > 4) {
          this.lastDragRippleTs = now;
          this.spawnRipple(e.clientX, e.clientY, 0.55);
        }
      }
    };

    const onUp = () => {
      this.pointer.down = false;
    };

    const onLeave = () => {
      this.pointer.active = false;
      this.pointer.down = false;
    };

    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    document.addEventListener('pointerleave', onLeave, { passive: true });
  }

  spawnRipple(x, y, strength = 1.0) {
    this.ripples.push({
      x,
      y,
      life: 0,
      maxR: Math.min(this.width, Math.max(180, this.stageBottom - this.stageTop)) * (0.16 + strength * 0.14),
      strength,
    });
    if (this.ripples.length > 14) this.ripples.shift();
  }

  triggerExhaleShockwave() {
    this.exhaleShockwaves.push({ life: 0, strength: 1.0 });
    if (this.exhaleShockwaves.length > 7) this.exhaleShockwaves.shift();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'calibrating') {
      this.calibrationProgress = 0;
    }
    if (mode === 'blank' || mode === 'welcome' || mode === 'live-preview') {
      this.ripples = [];
    }
  }

  setStageBounds({ top, bottom, fullStage = false, immediate = false }) {
    this.cinemaFullStage = Boolean(fullStage);
    if (this.cinemaFullStage) {
      this.targetStageTop = 0;
      this.targetStageBottom = this.height;
    } else {
      const safeTop = Math.max(0, Math.min(this.height * 0.35, Number(top) || 0));
      const safeBottom = Math.max(safeTop + 120, Math.min(this.height, Number(bottom) || this.height));
      this.targetStageTop = safeTop;
      this.targetStageBottom = safeBottom;
    }
    if (immediate) {
      this.stageTop = this.targetStageTop;
      this.stageBottom = this.targetStageBottom;
    }
  }

  setState(category, subSoundId = null) {
    const validCat = STATE_PALETTES[category] ? category : this.targetState;
    this.targetState = validCat;

    const resolvedSub = subSoundId || DEFAULT_SUBSOUND_BY_STATE[validCat] || 'focus_deep_flow';
    if (resolvedSub !== this.activeSubSound) {
      this.prevSubSound = this.activeSubSound;
      this.activeSubSound = resolvedSub;
      this.subCrossfade = 0.0;
    }
  }

  setSleepLuminance(factor) {
    this.sleepLuminance = Math.max(0.24, Math.min(1.0, factor));
  }

  setBreathState({ active, scale, level, progress, phaseType }) {
    const prevPhase = this.breathPhaseType;
    this.breathActive = Boolean(active);
    if (this.breathActive) {
      this.breathScale = scale;
      this.breathLevel = level;
      this.breathProgress = progress;
      this.breathPhaseType = phaseType;
      if (phaseType === 'exhale' && prevPhase !== 'exhale') {
        this.triggerExhaleShockwave();
      }
    } else {
      this.breathScale = 1.0;
      this.breathLevel = 0.5;
      this.breathProgress = 0;
      this.breathPhaseType = 'idle';
    }
  }

  start() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      this.render((now - this.startTime) / 1000, dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Fast monochrome glow stamp using cached offscreen sprite under additive blending.
   */
  _stampGlow(ctx, sprite, x, y, radius, alpha) {
    if (alpha <= 0.004 || radius <= 0.5) return;
    const prevAlpha = ctx.globalAlpha;
    ctx.globalAlpha = prevAlpha * Math.min(1, alpha);
    const d = radius * 2;
    ctx.drawImage(sprite, x - radius, y - radius, d, d);
    ctx.globalAlpha = prevAlpha;
  }

  render(t, dt) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const motionScale = this.reducedMotion ? 0.28 : 1.0;

    // Pure pitch-black base clear
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    // Pure blank black background during start selection / onboarding
    if (this.mode === 'blank' || this.mode === 'welcome' || this.mode === 'live-preview') {
      return;
    }

    // Smoothly track unobstructed stage bounds between top bar and bottom dock
    const stageRate = 1 - Math.exp(-dt * 12);
    const desiredTop = this.cinemaFullStage ? 0 : this.targetStageTop;
    const desiredBottom = this.cinemaFullStage ? h : this.targetStageBottom;
    this.stageTop = lerp(this.stageTop, desiredTop, stageRate);
    this.stageBottom = lerp(this.stageBottom, desiredBottom, stageRate);

    const stageTop = this.stageTop;
    const stageBottom = Math.max(stageTop + 120, this.stageBottom);
    const stageH = stageBottom - stageTop;
    const cx = w / 2;
    const cy = this.mode === 'calibrating' ? h * 0.48 : stageTop + stageH * 0.5;
    const minDim = this.mode === 'calibrating' ? Math.min(w, h) : Math.min(w, stageH);

    // 1. Read real-time AnalyserNode frequency & amplitude envelopes
    const m = this._readAudioMetrics(t);
    const smoothRate = 1 - Math.exp(-dt * 6.5);
    this.smoothEnergy = lerp(this.smoothEnergy, m.energy, smoothRate);
    this.smoothSubBass = lerp(this.smoothSubBass, m.subBass ?? m.bass, smoothRate);
    this.smoothBass = lerp(this.smoothBass, m.bass, smoothRate);
    this.smoothMid = lerp(this.smoothMid, m.mid, smoothRate);
    this.smoothHigh = lerp(this.smoothHigh, m.high, smoothRate);
    this.smoothPulse = lerp(this.smoothPulse, m.pulse, 1 - Math.exp(-dt * 11));

    if (m.bands) {
      for (let b = 0; b < 16; b++) {
        this.smoothBands[b] = lerp(this.smoothBands[b], m.bands[b], smoothRate);
      }
    }

    // Track beat waves (used by Focus Deep Flow, Study Beats, Decompress Mindful Reset)
    if (this.audio && this.audio.lastPulseTimestamp > this.lastTriggeredPulseTs) {
      this.lastTriggeredPulseTs = this.audio.lastPulseTimestamp;
      this.beatWaves.push({ life: 0, strength: Math.max(0.45, m.pulse) });
      if (this.beatWaves.length > 8) this.beatWaves.shift();
    }
    for (let i = this.beatWaves.length - 1; i >= 0; i--) {
      this.beatWaves[i].life += dt * 0.55;
      if (this.beatWaves[i].life >= 1) this.beatWaves.splice(i, 1);
    }

    // Autonomous Cortisol Flush exhale shockwaves
    if (this.activeSubSound === 'decompress_cortisol_flush' && !this.breathActive) {
      const descending = m.swell < 0.88 && this.lastSwellPeakState;
      if (m.swell >= 0.92) this.lastSwellPeakState = true;
      if (descending) {
        this.lastSwellPeakState = false;
        this.triggerExhaleShockwave();
      }
    }
    for (let i = this.exhaleShockwaves.length - 1; i >= 0; i--) {
      this.exhaleShockwaves[i].life += dt * 0.28;
      if (this.exhaleShockwaves[i].life >= 1) this.exhaleShockwaves.splice(i, 1);
    }

    // 2. Smoothly cross-fade monochrome luminance & sub-sound visualizers
    const targetPal = STATE_PALETTES[this.targetState] || STATE_PALETTES.focus;
    const palBlend = 1 - Math.exp(-dt * 2.5);
    for (let i = 0; i < 3; i++) {
      this.currentBg[i] = lerp(this.currentBg[i], targetPal.bg[i], palBlend);
      this.currentA1[i] = lerp(this.currentA1[i], targetPal.a1[i], palBlend);
      this.currentA2[i] = lerp(this.currentA2[i], targetPal.a2[i], palBlend);
    }

    if (this.subCrossfade < 1.0) {
      this.subCrossfade = Math.min(1.0, this.subCrossfade + dt * 1.15);
      if (this.subCrossfade >= 1.0) this.prevSubSound = null;
    }

    if (this.mode === 'calibrating') {
      this.calibrationProgress = Math.min(1, this.calibrationProgress + dt / 2.0);
      this._renderCalibrationBloom(ctx, cx, cy, minDim, t * motionScale, this.calibrationProgress);
      return;
    }

    // 3. Subtle monochrome stage glow using pre-baked sprite ('screen' blending)
    const sleepDim = this.targetState === 'sleep' ? this.sleepLuminance : 1.0;
    const ambientR = minDim * 0.56;
    const ambientAlpha =
      (this.targetState === 'sleep' ? 0.14 + m.thunder * 0.16 : 0.22 + this.smoothEnergy * 0.22) *
      sleepDim;

    ctx.save();
    if (!this.cinemaFullStage) {
      ctx.beginPath();
      ctx.rect(0, stageTop, w, stageH);
      ctx.clip();
    }

    ctx.globalCompositeOperation = 'screen';
    this._stampGlow(ctx, this.softMistSprite, cx, cy, ambientR, ambientAlpha);

    const visualScale = this.breathActive
      ? this.breathScale
      : 1.0 + this.smoothBass * 0.075 + Math.sin(t * 0.48 * motionScale) * 0.018;

    const frame = {
      ctx,
      cx,
      cy,
      w,
      h,
      stageTop,
      stageBottom,
      stageH,
      minDim,
      t: t * motionScale,
      dt,
      scale: visualScale,
      m,
    };

    // Smooth cross-fade between outgoing & incoming visualizers
    if (this.prevSubSound && this.subCrossfade < 1.0) {
      this._renderSubSound(this.prevSubSound, frame, (1 - this.subCrossfade) * sleepDim);
    }
    this._renderSubSound(this.activeSubSound, frame, this.subCrossfade * sleepDim);

    // Breathwork Tunnel Overlay
    if (this.breathActive && this.mode === 'room') {
      this._renderBreathworkTunnel(ctx, cx, cy, minDim, t * motionScale);
    }

    // Interactive Touch / Pointer Ripples
    this._renderPointerRipples(ctx, dt);
    ctx.restore();

    // Soft pure-black feather at top & bottom boundaries so visuals never bleed over buttons
    if (!this.cinemaFullStage) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const feather = Math.min(34, stageH * 0.14);

      if (stageTop > 0) {
        const topFade = ctx.createLinearGradient(0, stageTop, 0, stageTop + feather);
        topFade.addColorStop(0, 'rgba(0, 0, 0, 1)');
        topFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = topFade;
        ctx.fillRect(0, stageTop, w, feather);
      }

      if (stageBottom < h) {
        const botFade = ctx.createLinearGradient(0, stageBottom - feather, 0, stageBottom);
        botFade.addColorStop(0, 'rgba(0, 0, 0, 0)');
        botFade.addColorStop(1, 'rgba(0, 0, 0, 1)');
        ctx.fillStyle = botFade;
        ctx.fillRect(0, stageBottom - feather, w, feather);
      }
      ctx.restore();
    }
  }

  _renderSubSound(subId, f, weight) {
    if (weight <= 0.01) return;
    switch (subId) {
      // A. FOCUS
      case 'focus_deep_flow':
        return this._vizKineticSacredGeometry(f, weight);
      case 'focus_study_beats':
        return this._vizPulseGrid(f, weight);
      case 'focus_colored_noise':
        return this._vizAcousticWaveforms(f, weight);
      case 'focus_clarity_drone':
        return this._vizLaserHorizon(f, weight);
      // B. RELAX
      case 'relax_liquid_calm':
        return this._vizLiquidAurora(f, weight);
      case 'relax_rainy_window':
        return this._vizFallingMist(f, weight);
      case 'relax_forest_breeze':
        return this._vizDriftingSpores(f, weight);
      case 'relax_spatial_orbit':
        return this._vizOrbitalHalo(f, weight);
      // C. SLEEP
      case 'sleep_deep_sleep':
        return this._vizStarlightMist(f, weight);
      case 'sleep_hibernation':
        return this._vizTwilightEmbers(f, weight);
      case 'sleep_night_rain':
        return this._vizMoonlitRipples(f, weight);
      case 'sleep_power_nap':
        return this._vizTidalHorizon(f, weight);
      // D. DECOMPRESS
      case 'decompress_cortisol_flush':
        return this._vizMorphingAura(f, weight);
      case 'decompress_solfeggio_528':
        return this._vizHarmonicMandala(f, weight);
      case 'decompress_evening_winddown':
        return this._vizDuskHorizon(f, weight);
      case 'decompress_mindful_reset':
        return this._vizExpandingShockwaves(f, weight);
      default:
        return this._vizKineticSacredGeometry(f, weight);
    }
  }

  /* ========================================================================
     A. FOCUS VISUALIZERS (Core Mode: Kinetic Sacred Geometry)
     ======================================================================== */

  // A1. Deep Flow — Kinetic Sacred Geometry
  _vizKineticSacredGeometry({ ctx, cx, cy, minDim, t, scale }, weight) {
    const pal = STATE_PALETTES.focus;
    const baseR = minDim * 0.24 * scale;
    const energy = this.smoothEnergy;
    const lockTighten = 1 - this.smoothPulse * 0.045;
    const beatExpand = this.smoothPulse * 12;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);

    // Beat pulse ripples
    for (const rp of this.beatWaves) {
      const r = baseR * (0.42 + rp.life * 1.15);
      const a = Math.pow(1 - rp.life, 2) * 0.42 * rp.strength;
      ctx.strokeStyle = rgbStr(pal.a1, a);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // FFT-reactive 60-tick precision dial
    const dialR = baseR * 1.24 * lockTighten + beatExpand * 0.28;
    ctx.save();
    ctx.rotate(t * 0.04);
    for (let i = 0; i < 60; i++) {
      const ang = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      const bandVal = this.smoothBands[i % 16] || 0;
      const len = (major ? 10 : 4.5) + bandVal * (major ? 14 : 9);
      ctx.strokeStyle = major
        ? rgbStr(pal.a1, 0.34 + bandVal * 0.46)
        : rgbStr(pal.a2, 0.14 + bandVal * 0.3);
      ctx.lineWidth = major ? 1.25 : 0.75;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * dialR, Math.sin(ang) * dialR);
      ctx.lineTo(Math.cos(ang) * (dialR + len), Math.sin(ang) * (dialR + len));
      ctx.stroke();
    }
    ctx.restore();

    // Rotating concentric sacred poly-rings
    const polySpecs = [
      { sides: 6, rMult: 0.56, speed: 0.14, col: pal.a1, alpha: 0.36 },
      { sides: 6, rMult: 0.56, speed: -0.14, col: pal.a2, alpha: 0.26 },
      { sides: 8, rMult: 0.84, speed: 0.09, col: pal.a1, alpha: 0.3 },
      { sides: 12, rMult: 1.08, speed: -0.055, col: pal.a2, alpha: 0.2 },
    ];
    for (const p of polySpecs) {
      const r = baseR * p.rMult * lockTighten + beatExpand * 0.34;
      ctx.save();
      ctx.rotate(t * p.speed);
      ctx.strokeStyle = rgbStr(p.col, p.alpha + this.smoothPulse * 0.2 + energy * 0.14);
      ctx.lineWidth = p.sides === 6 ? 1.3 : 0.95;
      ctx.beginPath();
      for (let v = 0; v <= p.sides; v++) {
        const ang = (v / p.sides) * Math.PI * 2;
        const vx = Math.cos(ang) * r;
        const vy = Math.sin(ang) * r;
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Crisp monochrome focal core via cached glow sprite
    this._stampGlow(ctx, this.glowOrbSprite, 0, 0, baseR * 0.44, 0.46 + this.smoothPulse * 0.32);

    ctx.restore();
  }

  // A2. Study Beats — Pulse Grid (Minimalist isometric dot matrix rippling on ticks)
  _vizPulseGrid({ ctx, cx, cy, minDim, scale }, weight) {
    const pal = STATE_PALETTES.focus;
    const half = 7;
    const spacing = Math.max(18, minDim * 0.044) * scale;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    for (let r = -half; r <= half; r++) {
      for (let c = -half; c <= half; c++) {
        const isoX = cx + (c - r) * spacing * 0.88;
        const isoY = cy + (c + r) * spacing * 0.48;

        const gridDist = Math.hypot(c, r);
        const normDist = gridDist / 9.5;
        if (normDist > 1.05) continue;

        let waveLift = 0;
        for (const bw of this.beatWaves) {
          const waveRadius = bw.life * 10.5;
          const delta = Math.abs(gridDist - waveRadius);
          if (delta < 1.8) {
            waveLift += (1 - delta / 1.8) * (1 - bw.life) * bw.strength;
          }
        }

        let ptrBoost = 0;
        if (this.pointer.active) {
          const pd = Math.hypot(isoX - this.pointer.x, isoY - this.pointer.y);
          if (pd < 140) ptrBoost = (1 - pd / 140) * 0.7;
        }

        const bandVal = this.smoothBands[Math.floor(normDist * 14) % 16] || 0;
        const elevate = waveLift * 13 + bandVal * 6 + ptrBoost * 9;
        const edgeFade = Math.max(0, 1 - Math.pow(normDist, 1.9));
        const dotR = (1.3 + waveLift * 2.5 + ptrBoost * 1.4) * edgeFade;
        const alpha = (0.16 + waveLift * 0.72 + bandVal * 0.25 + ptrBoost * 0.45) * edgeFade;

        ctx.fillStyle = rgbStr(waveLift > 0.25 ? pal.a1 : pal.a2, alpha);
        ctx.beginPath();
        ctx.arc(isoX, isoY - elevate, Math.max(0.4, dotR), 0, Math.PI * 2);
        ctx.fill();

        if (waveLift > 0.35) {
          this._stampGlow(ctx, this.glowOrbSprite, isoX, isoY - elevate, dotR * 3.8, alpha * 0.42);
        }
      }
    }

    ctx.restore();
  }

  // A3. Colored Noise — Acoustic Waveforms (Symmetrical horizontal frequency ribbons)
  _vizAcousticWaveforms({ ctx, cy, w, minDim, t, scale, m }, weight) {
    const pal = STATE_PALETTES.focus;
    const ribbonCount = 5;
    const points = 72;
    const maxAmp = minDim * 0.18 * scale;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    // Crisp center axis hairline
    const axisGrad = ctx.createLinearGradient(0, cy, w, cy);
    axisGrad.addColorStop(0, 'rgba(255,255,255,0)');
    axisGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    axisGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = axisGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, cy);
    ctx.lineTo(w * 0.92, cy);
    ctx.stroke();

    for (let r = 0; r < ribbonCount; r++) {
      const frac = r / (ribbonCount - 1);
      const col = [
        lerp(pal.a1[0], pal.a2[0], frac),
        lerp(pal.a1[1], pal.a2[1], frac),
        lerp(pal.a1[2], pal.a2[2], frac),
      ];

      for (const dir of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i <= points; i++) {
          const u = i / points;
          const x = w * 0.08 + u * (w * 0.84);
          const symDist = Math.abs(u - 0.5) * 2;
          const env = Math.pow(Math.cos(symDist * Math.PI * 0.5), 1.3);

          const bandIdx = Math.min(15, Math.floor(symDist * 15));
          const freqVal = this.smoothBands[bandIdx] || 0.05;
          const waveSample = m.waveform
            ? (m.waveform[Math.floor(u * (m.waveform.length - 1))] - 128) / 128
            : Math.sin(u * 14 + t * 2) * 0.08;

          const displacement =
            (0.18 + freqVal * 0.95 + Math.abs(waveSample) * 0.35) *
            maxAmp *
            (0.32 + frac * 0.72) *
            env;
          const y = cy + dir * displacement;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        const grad = ctx.createLinearGradient(w * 0.08, cy, w * 0.92, cy);
        grad.addColorStop(0, rgbStr(col, 0));
        grad.addColorStop(0.25, rgbStr(col, 0.35));
        grad.addColorStop(0.5, rgbStr(col, 0.72 - frac * 0.2));
        grad.addColorStop(0.75, rgbStr(col, 0.35));
        grad.addColorStop(1, rgbStr(col, 0));

        ctx.strokeStyle = grad;
        ctx.lineWidth = r === 0 ? 1.85 : 1.05;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // A4. Clarity Drone — Laser Horizon (Fine hairline orbital arcs locking into alignment)
  _vizLaserHorizon({ ctx, cx, cy, w, minDim, t, scale }, weight) {
    const pal = STATE_PALETTES.focus;
    const baseR = minDim * 0.3 * scale;
    const energy = this.smoothEnergy;
    const alignCycle = 0.5 + 0.5 * Math.cos(t * 0.38);

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    // Razor-clean monochrome horizon line
    const lineGrad = ctx.createLinearGradient(0, cy, w, cy);
    lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
    lineGrad.addColorStop(0.3, rgbStr(pal.a2, 0.22 + alignCycle * 0.24));
    lineGrad.addColorStop(0.5, rgbStr(pal.a1, 0.65 + alignCycle * 0.3));
    lineGrad.addColorStop(0.7, rgbStr(pal.a2, 0.22 + alignCycle * 0.24));
    lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 1.2 + alignCycle * 0.75;
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();

    ctx.translate(cx, cy);
    const arcCount = 9;
    for (let i = 0; i < arcCount; i++) {
      const frac = (i + 1) / arcCount;
      const r = baseR * (0.28 + frac * 0.9);
      const col = i % 2 === 0 ? pal.a1 : pal.a2;
      const tilt =
        (1 - alignCycle) * (i % 2 === 0 ? 1 : -1) * (0.3 + frac * 0.9) + Math.sin(t * 0.2 + i) * 0.08;

      ctx.save();
      ctx.rotate(tilt);

      ctx.strokeStyle = rgbStr(col, 0.08 + energy * 0.06);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(col, 0.36 + alignCycle * 0.38 + energy * 0.14);
      ctx.lineWidth = i === 4 ? 1.75 : 1.0;
      const arcSpan = 0.28 + alignCycle * 0.22;
      ctx.beginPath();
      ctx.arc(0, 0, r, -arcSpan, arcSpan);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r, Math.PI - arcSpan, Math.PI + arcSpan);
      ctx.stroke();

      ctx.restore();
    }

    ctx.restore();
  }

  /* ========================================================================
     B. RELAX VISUALIZERS (Core Mode: Liquid Aurora Ribbons)
     ======================================================================== */

  // B1. Liquid Calm — Liquid Aurora Ribbons (5 overlapping translucent monochrome silk sheets)
  _vizLiquidAurora({ ctx, cy, w, stageH, minDim, t, scale }, weight) {
    const pal = STATE_PALETTES.relax;
    const energy = this.smoothEnergy;
    const ribbons = 5;
    const steps = 88;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'screen';

    for (let r = 0; r < ribbons; r++) {
      const norm = r / (ribbons - 1);
      const baseY = cy + (norm - 0.5) * stageH * 0.36 * scale;
      const amp =
        minDim * (0.065 + (1 - Math.abs(norm - 0.5) * 1.2) * 0.055) * scale * (1 + energy * 0.7);
      const col = [
        lerp(pal.a1[0], pal.a2[0], norm),
        lerp(pal.a1[1], pal.a2[1], norm),
        lerp(pal.a1[2], pal.a2[2], norm),
      ];

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = -w * 0.04 + u * (w * 1.08);
        const env = Math.pow(Math.sin(u * Math.PI), 1.15);
        const y = baseY + smoothWaveNoise(u, t * (0.7 + r * 0.08), r + 1) * amp * env;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const strokeGrad = ctx.createLinearGradient(0, baseY, w, baseY);
      strokeGrad.addColorStop(0, rgbStr(col, 0));
      strokeGrad.addColorStop(0.2, rgbStr(col, 0.34 + energy * 0.2));
      strokeGrad.addColorStop(0.5, rgbStr(col, 0.74 + energy * 0.22));
      strokeGrad.addColorStop(0.8, rgbStr(col, 0.34 + energy * 0.2));
      strokeGrad.addColorStop(1, rgbStr(col, 0));

      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = r === 2 ? 2.2 : 1.35;
      ctx.stroke();

      const veilDepth = stageH * (0.2 + norm * 0.05) * scale;
      ctx.lineTo(w * 1.04, baseY + veilDepth);
      ctx.lineTo(-w * 0.04, baseY + veilDepth);
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, baseY - amp * 0.5, 0, baseY + veilDepth);
      fillGrad.addColorStop(0, rgbStr(col, 0.11 + energy * 0.05));
      fillGrad.addColorStop(0.55, rgbStr(col, 0.035));
      fillGrad.addColorStop(1, rgbStr(col, 0));
      ctx.fillStyle = fillGrad;
      ctx.fill();
    }

    ctx.restore();
  }

  // B2. Rainy Window — Falling Mist (Vertical monochrome rain streaks + surface ripples)
  _vizFallingMist({ ctx, w, stageTop, stageBottom, dt }, weight) {
    const pal = STATE_PALETTES.relax;
    const energy = this.smoothEnergy;
    const floorY = stageBottom - 22;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    for (const st of this.rainStreaks) {
      st.y += st.speed * dt * (0.85 + energy * 0.45);
      if (this.pointer.active) {
        const dx = st.x - this.pointer.x;
        const dy = st.y - this.pointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 130 && dist > 1) {
          st.x += (dx / dist) * 32 * dt;
        }
      }

      if (st.y > floorY || st.y < stageTop - st.len - 80) {
        if (st.y > floorY && this.rainBottomRipples.length < 22) {
          this.rainBottomRipples.push({
            x: st.x,
            y: floorY + (Math.random() * 14 - 7),
            life: 0,
            maxR: 22 + Math.random() * 28,
          });
        }
        st.y = stageTop - st.len - Math.random() * 48;
        st.x = Math.random() * w;
      }

      const grad = ctx.createLinearGradient(st.x, st.y - st.len, st.x, st.y);
      grad.addColorStop(0, rgbStr(pal.a2, 0));
      grad.addColorStop(0.7, rgbStr(pal.a1, st.alpha * (0.65 + energy * 0.45)));
      grad.addColorStop(1, rgbStr([255, 255, 255], st.alpha * 1.15));

      ctx.strokeStyle = grad;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(st.x, st.y - st.len);
      ctx.lineTo(st.x, st.y);
      ctx.stroke();
    }

    for (let i = this.rainBottomRipples.length - 1; i >= 0; i--) {
      const rp = this.rainBottomRipples[i];
      rp.life += dt * 0.85;
      if (rp.life >= 1) {
        this.rainBottomRipples.splice(i, 1);
        continue;
      }
      const rx = 4 + rp.maxR * rp.life;
      const ry = rx * 0.24;
      const a = Math.pow(1 - rp.life, 1.8) * 0.36;
      ctx.strokeStyle = rgbStr(pal.a1, a);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  // B3. Forest Breeze — Drifting Spores (Cached glow sprites swaying in gentle wind field)
  _vizDriftingSpores({ ctx, w, stageTop, stageBottom, t, dt }, weight) {
    const energy = this.smoothEnergy;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    for (const p of this.spores) {
      const windX = Math.sin(p.y * 0.005 + t * 0.45) * 26 + 12;
      const windY = Math.cos(p.x * 0.004 + t * 0.32) * 14;
      p.x += (p.vx * 0.4 + windX) * dt * (0.9 + energy * 0.4);
      p.y += (p.vy * 0.6 + windY) * dt;

      if (this.pointer.active) {
        const dx = this.pointer.x - p.x;
        const dy = this.pointer.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 180 && dist > 4) {
          const sign = this.pointer.down ? -1 : 0.65;
          const force = (1 - dist / 180) * 58 * dt * sign;
          p.x += (dx / dist) * force;
          p.y += (dy / dist) * force;
        }
      }

      if (p.x > w + 24) p.x = -24;
      if (p.x < -24) p.x = w + 24;
      if (p.y < stageTop - 16) p.y = stageBottom + 12;
      if (p.y > stageBottom + 16) p.y = stageTop - 12;

      const glow = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.4 + p.phase));
      this._stampGlow(ctx, this.glowOrbSprite, p.x, p.y, p.r * 4.4, 0.55 * glow);
    }

    ctx.restore();
  }

  // B4. Spatial Orbit — Orbital Halo (Twin monochrome spheres synced to 8D panner)
  _vizOrbitalHalo({ ctx, cx, cy, minDim, t, scale, m }, weight) {
    const pal = STATE_PALETTES.relax;
    const angle = m.orbitAngle || t * 0.45;
    const rx = minDim * 0.34 * scale;
    const ry = minDim * 0.16 * scale;
    const energy = this.smoothEnergy;

    const ax = cx + Math.sin(angle) * rx;
    const ay = cy + Math.cos(angle) * ry;
    const bx = cx + Math.sin(angle + Math.PI) * rx;
    const by = cy + Math.cos(angle + Math.PI) * ry;

    this.orbitTrailA.push({ x: ax, y: ay });
    this.orbitTrailB.push({ x: bx, y: by });
    if (this.orbitTrailA.length > 36) this.orbitTrailA.shift();
    if (this.orbitTrailB.length > 36) this.orbitTrailB.shift();

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    ctx.strokeStyle = rgbStr(pal.a1, 0.14 + energy * 0.08);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    const drawTrail = (trail, col) => {
      for (let i = 1; i < trail.length; i++) {
        const frac = i / trail.length;
        ctx.strokeStyle = rgbStr(col, frac * 0.38);
        ctx.lineWidth = frac * 3.0;
        ctx.beginPath();
        ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
        ctx.lineTo(trail[i].x, trail[i].y);
        ctx.stroke();
      }
    };
    drawTrail(this.orbitTrailA, pal.a1);
    drawTrail(this.orbitTrailB, pal.a2);

    const rA = minDim * (0.042 + (0.5 + 0.5 * Math.cos(angle)) * 0.018 + energy * 0.022) * 2.5;
    const rB = minDim * (0.042 + (0.5 - 0.5 * Math.cos(angle)) * 0.018 + energy * 0.022) * 2.5;
    this._stampGlow(ctx, this.glowOrbSprite, ax, ay, rA, 0.94);
    this._stampGlow(ctx, this.glowOrbSprite, bx, by, rB, 0.72);

    ctx.restore();
  }

  /* ========================================================================
     C. SLEEP VISUALIZERS (Core Mode: Nocturnal Starlight Mist)
     ======================================================================== */

  // C1. Deep Sleep — Nocturnal Starlight Mist
  _vizStarlightMist({ ctx, cx, cy, w, stageTop, stageBottom, stageH, minDim, t, dt, scale }, weight) {
    const energy = this.smoothEnergy;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'screen';

    for (let n = 0; n < 3; n++) {
      const nx = cx + Math.sin(t * (0.07 + n * 0.025) + n * 2.1) * w * 0.2;
      const ny = cy + Math.cos(t * (0.055 + n * 0.02) + n * 1.4) * stageH * 0.14;
      const nr = minDim * (0.32 + n * 0.06) * scale;
      this._stampGlow(ctx, this.softMistSprite, nx, ny, nr, 0.34 + energy * 0.12);
    }

    for (const b of this.sleepBokeh) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < -b.r) b.x = w + b.r;
      if (b.x > w + b.r) b.x = -b.r;
      if (b.y < stageTop - b.r) b.y = stageBottom + b.r;
      if (b.y > stageBottom + b.r) b.y = stageTop - b.r;

      const breath = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * b.speed + b.phase));
      const r = b.r * (0.8 + breath * 0.2) * scale;
      this._stampGlow(ctx, this.softMistSprite, b.x, b.y, r, 0.24 * breath);
    }

    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sleepStars) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y < stageTop - 10 || s.y > stageBottom + 10) {
        s.y = stageBottom + 8;
        s.x = Math.random() * w;
      }
      const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = rgbStr([255, 255, 255], 0.24 * twinkle);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // C2. Hibernation — Twilight Embers (Ultra-dim slow-rising white embers fading into black)
  _vizTwilightEmbers({ ctx, cx, w, stageTop, stageBottom, stageH, minDim, t, dt }, weight) {
    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    this._stampGlow(
      ctx,
      this.softMistSprite,
      cx,
      stageBottom,
      minDim * 0.48,
      0.32 + this.smoothBass * 0.16
    );

    for (const e of this.embers) {
      e.y += e.vy * dt;
      e.x += Math.sin(t * 0.9 + e.drift) * 11 * dt;
      e.life = 1 - Math.max(0, Math.min(1, (e.y - stageTop) / stageH));

      if (e.y < stageTop + stageH * 0.1 || e.y > stageBottom + 36) {
        e.y = stageBottom + Math.random() * 24;
        e.x = w * (0.16 + Math.random() * 0.68);
      }

      const fade = Math.sin(Math.min(1, e.life * 1.15) * Math.PI) * 0.45;
      this._stampGlow(ctx, this.glowOrbSprite, e.x, e.y, e.r * 4.2, fade);
    }

    ctx.restore();
  }

  // C3. Night Rain — Moonlit Ripples (Slow monochrome concentric water rings + distant thunder mist)
  _vizMoonlitRipples({ ctx, w, stageTop, stageBottom, stageH, minDim, dt, m }, weight) {
    const pal = STATE_PALETTES.sleep;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'screen';

    if (m.thunder > 0.04) {
      this._stampGlow(
        ctx,
        this.softMistSprite,
        w * 0.5,
        stageTop + stageH * 0.25,
        Math.max(w, stageH) * 0.55,
        m.thunder * 0.32
      );
    }

    for (const mr of this.moonRipples) {
      mr.life += dt * 0.14;
      if (mr.life >= 1 || mr.y < stageTop || mr.y > stageBottom) {
        mr.life = 0;
        mr.x = w * (0.18 + Math.random() * 0.64);
        mr.y = stageTop + stageH * (0.2 + Math.random() * 0.6);
        mr.maxR = minDim * (0.2 + Math.random() * 0.22);
      }

      const ease = 1 - Math.pow(1 - mr.life, 2);
      const r = 10 + mr.maxR * ease;
      const alpha = Math.sin(mr.life * Math.PI) * 0.28;

      ctx.strokeStyle = rgbStr(pal.a1, alpha);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mr.x, mr.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(pal.a2, alpha * 0.6);
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(mr.x, mr.y, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  // C4. Power Nap — Tidal Horizon (Single slow-breathing monochrome light wave)
  _vizTidalHorizon({ ctx, cy, w, minDim, t, scale, m }, weight) {
    const pal = STATE_PALETTES.sleep;
    const swell = m.swell ?? 0.5;
    const amp = minDim * (0.025 + swell * 0.045) * scale;
    const steps = 110;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';

    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * w;
        const env = Math.pow(Math.sin(u * Math.PI), 1.3);
        const y = cy + Math.sin(u * Math.PI * 2.4 + t * 0.35) * amp * env;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const grad = ctx.createLinearGradient(0, cy, w, cy);
      const peakA = pass === 0 ? 0.14 + swell * 0.12 : 0.45 + swell * 0.28;
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, rgbStr(pass === 0 ? pal.a2 : pal.a1, peakA));
      grad.addColorStop(1, 'rgba(255,255,255,0)');

      ctx.strokeStyle = grad;
      ctx.lineWidth = pass === 0 ? 12 : 1.9;
      ctx.stroke();
    }

    ctx.restore();
  }

  /* ========================================================================
     D. DECOMPRESS VISUALIZERS (Core Mode: Organic Morphing Aura)
     ======================================================================== */

  // D1. Cortisol Flush — Organic Morphing Aura
  _vizMorphingAura({ ctx, cx, cy, minDim, t, scale, m }, weight) {
    const pal = STATE_PALETTES.decompress;
    const energy = this.smoothEnergy;
    const organicScale = this.breathActive ? scale : 0.86 + m.swell * 0.3;
    const baseR = minDim * 0.23 * organicScale;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);

    // Exhale concentric shockwaves
    for (const sw of this.exhaleShockwaves) {
      const ease = 1 - Math.pow(1 - sw.life, 2.2);
      const r = baseR * (0.65 + ease * 1.8);
      const alpha = Math.pow(1 - sw.life, 1.8) * 0.44 * sw.strength;
      ctx.strokeStyle = rgbStr(pal.a1, alpha);
      ctx.lineWidth = 1.9 * (1 - sw.life * 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Orbiting metaball plasma lobes via cached monochrome glow sprite
    for (const lobe of this.auraLobes) {
      const ang = lobe.angleOffset + t * lobe.orbitSpeed;
      const dist = baseR * lobe.distFactor * (0.9 + Math.sin(t * 0.6 + lobe.angleOffset) * 0.25);
      const lx = Math.cos(ang) * dist;
      const ly = Math.sin(ang) * dist;
      const lr = baseR * lobe.sizeFactor * (1 + energy * 0.28);
      this._stampGlow(ctx, this.softMistSprite, lx, ly, lr, 0.52 + energy * 0.22);
    }

    // Crisp monochrome plasma contour rings
    const pts = 100;
    for (let l = 0; l < 3; l++) {
      const rRing = baseR * (0.74 + l * 0.22);
      const col = l === 1 ? pal.a2 : pal.a1;
      ctx.beginPath();
      for (let i = 0; i <= pts; i++) {
        const theta = (i / pts) * Math.PI * 2;
        const ripple =
          Math.sin(theta * 3 + t * (0.42 + l * 0.1) + l * 1.5) * 0.09 +
          Math.cos(theta * 5 - t * (0.31 + l * 0.07) + l * 2.2) * 0.055;
        const r = rRing * (1 + ripple * (1 + energy * 0.85));
        const x = Math.cos(theta) * r;
        const y = Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = rgbStr(col, 0.34 - l * 0.07 + energy * 0.16);
      ctx.lineWidth = l === 0 ? 1.75 : 1.1;
      ctx.stroke();
    }

    ctx.restore();
  }

  // D2. Solfeggio 528Hz — Harmonic Mandala (Blooming symmetrical petal rings)
  _vizHarmonicMandala({ ctx, cx, cy, minDim, t, scale }, weight) {
    const pal = STATE_PALETTES.decompress;
    const baseR = minDim * 0.25 * scale;
    const energy = this.smoothEnergy;
    const petals = 12;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);

    for (let layer = 0; layer < 4; layer++) {
      const bandVal = this.smoothBands[2 + layer * 3] || 0.1;
      const rLayer = baseR * (0.46 + layer * 0.24) * (1 + bandVal * 0.18);
      const dir = layer % 2 === 0 ? 1 : -1;
      const col = layer % 2 === 0 ? pal.a1 : pal.a2;

      ctx.save();
      ctx.rotate(t * (0.06 + layer * 0.02) * dir);

      ctx.beginPath();
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const bloom = Math.pow(Math.abs(Math.cos((theta * petals) / 2)), 1.6);
        const r = rLayer * (0.68 + bloom * (0.34 + energy * 0.22));
        const x = Math.cos(theta) * r;
        const y = Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();

      ctx.strokeStyle = rgbStr(col, 0.24 + (3 - layer) * 0.1 + bandVal * 0.28);
      ctx.lineWidth = layer === 1 ? 1.65 : 1.05;
      ctx.stroke();
      ctx.restore();
    }

    this._stampGlow(ctx, this.glowOrbSprite, 0, 0, baseR * 0.46, 0.42 + energy * 0.22);

    ctx.restore();
  }

  // D3. Evening Wind-Down — Dusk Horizon (Layered monochrome waves settling downward)
  _vizDuskHorizon({ ctx, w, stageTop, stageBottom, stageH, minDim, t, scale }, weight) {
    const pal = STATE_PALETTES.decompress;
    const energy = this.smoothEnergy;
    const layers = 6;
    const steps = 84;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'screen';

    for (let l = 0; l < layers; l++) {
      const norm = l / (layers - 1);
      const settle = (t * 0.022 + norm) % 1;
      const baseY = stageTop + stageH * (0.18 + settle * 0.66);
      const fadeEnv = Math.sin(settle * Math.PI);
      const amp = minDim * (0.032 + energy * 0.038) * scale;
      const col = [
        lerp(pal.a1[0], pal.a2[0], norm),
        lerp(pal.a1[1], pal.a2[1], norm),
        lerp(pal.a1[2], pal.a2[2], norm),
      ];

      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = u * w;
        const y = baseY + Math.sin(u * Math.PI * (2 + l * 0.4) + t * 0.25 + l) * amp;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.strokeStyle = rgbStr(col, 0.38 * fadeEnv);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.lineTo(w, stageBottom);
      ctx.lineTo(0, stageBottom);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, baseY, 0, baseY + stageH * 0.24);
      grad.addColorStop(0, rgbStr(col, 0.11 * fadeEnv));
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    ctx.restore();
  }

  // D4. Mindful Reset — Expanding Shockwaves (Concentric white rings radiating on heartbeat pulse)
  _vizExpandingShockwaves({ ctx, cx, cy, minDim, scale }, weight) {
    const pal = STATE_PALETTES.decompress;
    const coreR = minDim * (0.06 + this.smoothPulse * 0.022) * scale;

    ctx.save();
    ctx.globalAlpha = weight;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);

    for (const bw of this.beatWaves) {
      const ease = 1 - Math.pow(1 - bw.life, 2.2);
      const r = coreR + minDim * 0.4 * ease;
      const alpha = Math.pow(1 - bw.life, 1.7) * 0.56 * bw.strength;

      ctx.strokeStyle = rgbStr(pal.a1, alpha);
      ctx.lineWidth = 2.1 * (1 - bw.life * 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgbStr(pal.a2, alpha * 0.5);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
      ctx.stroke();
    }

    this._stampGlow(ctx, this.glowOrbSprite, 0, 0, coreR * 2.4, 0.72 + this.smoothPulse * 0.25);

    ctx.restore();
  }

  /* ========================================================================
     Calibration, Breathwork Tunnel & Interactive Pointer Ripples
     ======================================================================== */

  _renderCalibrationBloom(ctx, cx, cy, minDim, t, progress) {
    const ease = 1 - Math.pow(1 - progress, 3);
    const maxR = minDim * 0.38;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 5; i++) {
      const frac = (i + 1) / 5;
      const spread = (1 - ease) * minDim * 0.16;
      const r = Math.max(8, maxR * frac * 0.85 + spread * (i % 2 === 0 ? 1 : -0.6));
      const alpha = (0.1 + ease * 0.34) * (1 - frac * 0.36);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * (i % 2 === 0 ? 0.5 : -0.38) + i * 0.65);
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = i === 2 ? 1.5 : 0.95;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * (1.1 + ease * 0.9));
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _renderBreathworkTunnel(ctx, cx, cy, minDim, t) {
    const ringCount = 11;
    const isHold = this.breathPhaseType === 'hold';
    const level = this.breathLevel;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);

    const innerR = minDim * (0.09 + level * 0.065);
    const outerR = minDim * (0.26 + level * 0.18);
    ctx.strokeStyle = rgbStr(this.currentA1, 0.07 + level * 0.06);
    ctx.lineWidth = 0.85;
    for (let s = 0; s < 8; s++) {
      const ang = (s / 8) * Math.PI * 2 + t * 0.035;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * innerR, Math.sin(ang) * innerR);
      ctx.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
      ctx.stroke();
    }

    for (let i = 0; i < ringCount; i++) {
      const depth = i / (ringCount - 1);
      const perspective = Math.pow(depth, 1.45);
      const shimmer = isHold ? Math.sin(t * 7.5 + i * 0.9) * 2.2 : 0;
      const r = lerp(innerR, outerR, perspective) + shimmer;
      const alphaBase = (0.12 + (1 - Math.abs(depth - 0.6)) * 0.32) * (isHold ? 1.18 : 1.0);
      const col = i % 2 === 0 ? this.currentA1 : this.currentA2;

      ctx.strokeStyle = rgbStr(col, alphaBase);
      ctx.lineWidth = i === ringCount - 1 ? 1.7 : 0.85 + depth * 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, r), 0, Math.PI * 2);
      ctx.stroke();
    }

    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + Math.PI * 2 * Math.max(0.008, this.breathProgress);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, outerR, startAngle, endAngle);
    ctx.stroke();

    ctx.restore();
  }

  _renderPointerRipples(ctx, dt) {
    if (this.ripples.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.life += dt * 1.15;
      if (rp.life >= 1) {
        this.ripples.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - rp.life, 2.5);
      const r = 8 + rp.maxR * ease;
      const alpha = Math.pow(1 - rp.life, 1.8) * 0.42 * rp.strength;

      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = 1.35 * (1 - rp.life * 0.5);
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }
}
