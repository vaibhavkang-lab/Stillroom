/**
 * Stillroom — Procedural Web Audio API Engine (16 Non-Looping Soundscapes)
 * 100% real-time procedural synthesis (zero MP3s, zero looped buffers, zero external libraries).
 *
 * Architecture:
 *  - Dedicated AudioWorkletProcessor (loaded via offline Blob URL) synthesizes infinite,
 *    stereo-decorrelated White, Pink (Paul Kellet IIR), and Brown (DC-blocked leaky integrator)
 *    noise on the audio rendering thread with zero buffer looping.
 *  - Automatic non-looping overlapping Hann-windowed stochastic grain fallback for environments
 *    where AudioWorklet is unavailable.
 *  - Stochastic organic drift + Markov harmonic motion + humanized micro-timing so none of the
 *    16 soundscapes ever repeat a fixed loop.
 *  - High-resolution AnalyserNode feeds real-time FFT spectrum, 16 logarithmic frequency bands,
 *    spectral centroid, and time-domain RMS waveform data to visuals.js with zero per-frame allocations.
 */

export const CIRCADIAN_TUNING = {
  'Morning Peak': {
    filterHz: 4600,
    pitchRatio: 1.05946, // +1 semitone uplift
    focusBpm: 68,
    summary: 'Brighter overtones · Clear rhythmic focus',
  },
  'Afternoon Dip': {
    filterHz: 3100,
    pitchRatio: 1.0, // Neutral grounding
    focusBpm: 64,
    summary: 'Balanced warmth · Steady restorative cadence',
  },
  'Evening Wind-Down': {
    filterHz: 1800,
    pitchRatio: 0.94387, // -1 semitone warmth
    focusBpm: 58,
    summary: 'Softened highs · Lowered calming root pitch',
  },
  'Deep Night': {
    filterHz: 1020,
    pitchRatio: 0.8909, // -2 semitones deep stillness
    focusBpm: 52,
    summary: 'Velvet low-pass · Sub-harmonic night tuning',
  },
};

export const SOUND_ARC_STAGES = [
  {
    id: 'settle',
    name: 'Settle',
    description: 'Gentle arrival · Warm grounding filter',
    start: 0,
    end: 0.28,
    filterMul: 0.84,
    harmMul: 0.88,
    pulseMul: 0.82,
  },
  {
    id: 'breathe',
    name: 'Deepen',
    description: 'Full harmonic bloom · Steady flow',
    start: 0.28,
    end: 0.74,
    filterMul: 1.06,
    harmMul: 1.04,
    pulseMul: 1.02,
  },
  {
    id: 'return',
    name: 'Return',
    description: 'Soft horizon · Calm completion',
    start: 0.74,
    end: 1.0,
    filterMul: 0.76,
    harmMul: 0.9,
    pulseMul: 0.72,
  },
];

export const SOUND_CATALOG = {
  focus: {
    name: 'Focus',
    themeColor: '#000000',
    cardAccent: '#ffffff',
    cardDesc: 'Kinetic geometry, brown noise, and beat-locked clarity.',
    subSounds: [
      { id: 'focus_deep_flow', name: 'Deep Flow', visual: 'Kinetic Sacred Geometry' },
      { id: 'focus_study_beats', name: 'Study Beats', visual: 'Pulse Grid' },
      { id: 'focus_colored_noise', name: 'Colored Noise', visual: 'Acoustic Waveforms' },
      { id: 'focus_clarity_drone', name: 'Clarity Drone', visual: 'Laser Horizon' },
    ],
  },
  relax: {
    name: 'Relax',
    themeColor: '#000000',
    cardAccent: '#ffffff',
    cardDesc: 'Aurora ribbons, rainy windows, breeze, and 8D orbit.',
    subSounds: [
      { id: 'relax_liquid_calm', name: 'Liquid Calm', visual: 'Liquid Aurora Ribbons' },
      { id: 'relax_rainy_window', name: 'Rainy Window', visual: 'Falling Mist' },
      { id: 'relax_forest_breeze', name: 'Forest Breeze', visual: 'Drifting Spores' },
      { id: 'relax_spatial_orbit', name: 'Spatial Orbit', visual: 'Orbital Halo' },
    ],
  },
  sleep: {
    name: 'Sleep',
    themeColor: '#000000',
    cardAccent: '#ffffff',
    cardDesc: 'Starlight mist, embers, night rain, and tidal sleep waves.',
    subSounds: [
      { id: 'sleep_deep_sleep', name: 'Deep Sleep', visual: 'Nocturnal Starlight Mist' },
      { id: 'sleep_hibernation', name: 'Hibernation', visual: 'Twilight Embers' },
      { id: 'sleep_night_rain', name: 'Night Rain', visual: 'Moonlit Ripples' },
      { id: 'sleep_power_nap', name: 'Power Nap', visual: 'Tidal Horizon' },
    ],
  },
  decompress: {
    name: 'Decompress',
    themeColor: '#000000',
    cardAccent: '#ffffff',
    cardDesc: 'Morphing aura, 528Hz mandala, dusk pads, and reset pulse.',
    subSounds: [
      { id: 'decompress_cortisol_flush', name: 'Cortisol Flush', visual: 'Organic Morphing Aura' },
      { id: 'decompress_solfeggio_528', name: 'Solfeggio 528Hz', visual: 'Harmonic Mandala' },
      { id: 'decompress_evening_winddown', name: 'Evening Wind-Down', visual: 'Dusk Horizon' },
      { id: 'decompress_mindful_reset', name: 'Mindful Reset', visual: 'Expanding Shockwaves' },
    ],
  },
};

export function findSubSoundInfo(subSoundId) {
  for (const [catKey, cat] of Object.entries(SOUND_CATALOG)) {
    const found = cat.subSounds.find((s) => s.id === subSoundId);
    if (found) return { category: catKey, categoryName: cat.name, ...found };
  }
  return {
    category: 'focus',
    categoryName: 'Focus',
    ...SOUND_CATALOG.focus.subSounds[0],
  };
}

const PENTATONIC_RATIOS = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2];

/**
 * Self-contained AudioWorkletProcessor source string for true non-looping,
 * infinite stereo-decorrelated White, Pink, and Brown noise generation.
 */
const PROCEDURAL_NOISE_WORKLET_CODE = `
class StillroomNoiseProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.noiseType = opts.noiseType || 'pink';
    this.alive = true;

    const baseSeed = ((opts.seed || 1337) ^ 0x9e3779b9) >>> 0;
    this.channels = [
      this._createChannelState((baseSeed + 0x6d2b79f5) >>> 0),
      this._createChannelState((baseSeed + 0xb79f56d2) >>> 0),
    ];

    this.port.onmessage = (event) => {
      if (event.data === 'stop') {
        this.alive = false;
      }
    };
  }

  _createChannelState(seed) {
    return {
      s: seed || 1,
      brown: 0,
      b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, b6: 0,
      dcX: 0,
      dcY: 0,
    };
  }

  _nextWhite(st) {
    let t = (st.s = (st.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return u * 2 - 1;
  }

  process(_inputs, outputs) {
    if (!this.alive) return false;
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const chCount = output.length;
    const type = this.noiseType;

    for (let ch = 0; ch < chCount; ch++) {
      const out = output[ch];
      const st = this.channels[ch % this.channels.length];

      if (type === 'brown') {
        for (let i = 0; i < out.length; i++) {
          const w = this._nextWhite(st);
          st.brown = (st.brown + 0.02 * w) / 1.02;
          const x = st.brown * 3.15;
          const y = x - st.dcX + 0.996 * st.dcY;
          st.dcX = x;
          st.dcY = y;
          out[i] = Math.max(-0.98, Math.min(0.98, y));
        }
      } else if (type === 'white') {
        for (let i = 0; i < out.length; i++) {
          out[i] = this._nextWhite(st) * 0.24;
        }
      } else {
        // Paul Kellet's infinite pink noise filter (zero buffer looping)
        for (let i = 0; i < out.length; i++) {
          const w = this._nextWhite(st);
          st.b0 = 0.99886 * st.b0 + w * 0.0555179;
          st.b1 = 0.99332 * st.b1 + w * 0.0750759;
          st.b2 = 0.96900 * st.b2 + w * 0.1538520;
          st.b3 = 0.86650 * st.b3 + w * 0.3104856;
          st.b4 = 0.55000 * st.b4 + w * 0.5329522;
          st.b5 = -0.7616 * st.b5 - w * 0.0168980;
          const x = (st.b0 + st.b1 + st.b2 + st.b3 + st.b4 + st.b5 + st.b6 + w * 0.5362) * 0.055;
          st.b6 = w * 0.115926;
          const y = x - st.dcX + 0.996 * st.dcY;
          st.dcX = x;
          st.dcY = y;
          out[i] = Math.max(-0.98, Math.min(0.98, y));
        }
      }
    }

    return true;
  }
}

registerProcessor('stillroom-noise-processor', StillroomNoiseProcessor);
`;

export class StillroomAudioEngine {
  constructor() {
    this.ctx = null;
    this.isInitialized = false;
    this.isPlaying = false;
    this.workletReady = false;
    this._noiseSeedCounter = 1;

    this.state = 'focus';
    this.subSound = 'focus_deep_flow';
    this.circadianPhase = 'Afternoon Dip';

    this.mixer = {
      atmosphere: 0.72,
      harmonics: 0.64,
      pulse: 0.55,
      master: 0.78,
      endingChime: 'bowl',
    };

    // Real-time sync telemetry for visuals.js
    this.pulseEnergy = 0;
    this.lastPulseTimestamp = 0;
    this.swellLevel = 0.5;
    this.orbitAngle = 0;
    this.thunderEnergy = 0;
    this.externalBreathLevel = null;
    this.sleepFadeMultiplier = 1.0;
    this.soundArcEnabled = true;
    this.sessionProgress = 0;
    this.currentArcStage = SOUND_ARC_STAGES[0];

    // Master graph nodes
    this.atmosphereBus = null;
    this.harmonicsBus = null;
    this.pulseBus = null;
    this.delaySend = null;
    this.circadianFilter = null;
    this.masterGain = null;
    this.sleepFadeGain = null;
    this.playGateGain = null;
    this.compressor = null;

    // Real-time AnalyserNode & pre-allocated zero-GC typed buffers
    this.analyser = null;
    this.freqData = null;
    this.timeData = null;
    this.logBands = new Float32Array(16);
    this._metrics = {
      energy: 0.04,
      rms: 0.03,
      subBass: 0.03,
      bass: 0.03,
      mid: 0.03,
      high: 0.02,
      centroid: 0.2,
      pulse: 0,
      swell: 0.5,
      orbitAngle: 0,
      thunder: 0,
      bands: this.logBands,
      spectrum: null,
      waveform: null,
    };

    // Active sub-sound lifecycle tracking (Set prevents timer leak over multi-hour sessions)
    this.activeStateNodes = [];
    this.activeWorklets = [];
    this.activeStateTimers = new Set();
    this.activeStateIntervals = new Set();
    this.activeStateGain = null;
    this.droneOscs = [];
    this.oceanGainNode = null;
    this.oceanFilterNode = null;
    this.oceanPulseGainNode = null;
  }

  async init() {
    if (this.isInitialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // Load real-time procedural noise AudioWorklet (100% offline Blob URL, zero looping)
    this.workletReady = false;
    if (this.ctx.audioWorklet && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      try {
        const blob = new Blob([PROCEDURAL_NOISE_WORKLET_CODE], {
          type: 'application/javascript',
        });
        const workletUrl = URL.createObjectURL(blob);
        try {
          await this.ctx.audioWorklet.addModule(workletUrl);
          this.workletReady = true;
        } finally {
          URL.revokeObjectURL(workletUrl);
        }
      } catch {
        this.workletReady = false;
      }
    }

    this.atmosphereBus = this.ctx.createGain();
    this.harmonicsBus = this.ctx.createGain();
    this.pulseBus = this.ctx.createGain();

    this.circadianFilter = this.ctx.createBiquadFilter();
    this.circadianFilter.type = 'lowpass';
    this.circadianFilter.Q.value = 0.52;

    this.masterGain = this.ctx.createGain();
    this.sleepFadeGain = this.ctx.createGain();
    this.playGateGain = this.ctx.createGain();

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.02;
    this.compressor.release.value = 0.25;

    // High-resolution AnalyserNode placed post-compressor for clean visual reactivity
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.minDecibels = -92;
    this.analyser.maxDecibels = -12;
    this.analyser.smoothingTimeConstant = 0.84;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);

    this.delaySend = this._buildAmbientSpace();

    this.atmosphereBus.connect(this.circadianFilter);
    this.harmonicsBus.connect(this.circadianFilter);
    this.pulseBus.connect(this.circadianFilter);
    this.delaySend.output.connect(this.harmonicsBus);

    this.circadianFilter.connect(this.masterGain);
    this.masterGain.connect(this.sleepFadeGain);
    this.sleepFadeGain.connect(this.playGateGain);
    this.playGateGain.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    const now = this.ctx.currentTime;
    this.playGateGain.gain.setValueAtTime(0.0001, now);
    this.sleepFadeGain.gain.setValueAtTime(1.0, now);

    this.isInitialized = true;
    this._applyMixerImmediate();
    this._applyCircadianImmediate();

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  _buildAmbientSpace() {
    const ctx = this.ctx;
    const input = ctx.createGain();
    const output = ctx.createGain();
    output.gain.value = 0.52;

    // Incommensurate stereo cross-delay times avoid metallic periodic ringing
    const delayL = ctx.createDelay(1.5);
    const delayR = ctx.createDelay(1.5);
    delayL.delayTime.value = 0.413;
    delayR.delayTime.value = 0.587;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.42;
    fbR.gain.value = 0.42;

    const dampL = ctx.createBiquadFilter();
    const dampR = ctx.createBiquadFilter();
    dampL.type = 'lowpass';
    dampR.type = 'lowpass';
    dampL.frequency.value = 1850;
    dampR.frequency.value = 1620;

    // Gentle chorus modulation on delay time for lush non-static shimmer tail
    const modOsc = ctx.createOscillator();
    const modGain = ctx.createGain();
    modOsc.type = 'sine';
    modOsc.frequency.value = 0.17;
    modGain.gain.value = 0.0045;
    modOsc.connect(modGain);
    modGain.connect(delayL.delayTime);
    modOsc.start();

    const panL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const panR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panL) panL.pan.value = -0.68;
    if (panR) panR.pan.value = 0.68;

    input.connect(delayL);
    input.connect(delayR);

    delayL.connect(dampL);
    dampL.connect(fbL);
    fbL.connect(delayR);

    delayR.connect(dampR);
    dampR.connect(fbR);
    fbR.connect(delayL);

    if (panL && panR) {
      dampL.connect(panL);
      panL.connect(output);
      dampR.connect(panR);
      panR.connect(output);
    } else {
      dampL.connect(output);
      dampR.connect(output);
    }

    return { input, output };
  }

  /**
   * Generates a fresh, unique one-shot procedural noise AudioBuffer (never looped).
   * Used for transient events (thunder swells, fireplace crackles) and Worklet fallback grains.
   */
  _createOneShotNoiseBuffer(type, seconds, applyHannEnvelope = false) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(64, Math.floor(sampleRate * seconds));
    const buffer = this.ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let meanSum = 0;

      if (type === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          const sample = lastOut * 3.15;
          data[i] = sample;
          meanSum += sample;
        }
      } else if (type === 'white') {
        for (let i = 0; i < length; i++) {
          const sample = (Math.random() * 2 - 1) * 0.24;
          data[i] = sample;
          meanSum += sample;
        }
      } else {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
          b6 = white * 0.115926;
          data[i] = sample;
          meanSum += sample;
        }
      }

      const mean = meanSum / length;
      if (applyHannEnvelope) {
        const fadeSamples = Math.min(Math.floor(length * 0.28), Math.floor(sampleRate * 1.4));
        for (let i = 0; i < length; i++) {
          let env = 1.0;
          if (i < fadeSamples) {
            env = Math.sin((i / fadeSamples) * Math.PI * 0.5);
          } else if (i > length - fadeSamples) {
            env = Math.sin(((length - i) / fadeSamples) * Math.PI * 0.5);
          }
          data[i] = (data[i] - mean) * env;
        }
      } else {
        for (let i = 0; i < length; i++) {
          data[i] -= mean;
        }
      }
    }

    return buffer;
  }

  async play(fadeDuration = 1.8) {
    await this.init();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (!this.activeStateGain) {
      this._buildSubSoundGraph(this.subSound);
    }

    const now = this.ctx.currentTime;
    this.sleepFadeMultiplier = 1.0;
    this.sleepFadeGain.gain.cancelScheduledValues(now);
    this.sleepFadeGain.gain.setTargetAtTime(1.0, now, 0.35);

    this.playGateGain.gain.cancelScheduledValues(now);
    this.playGateGain.gain.setTargetAtTime(1.0, now, Math.max(0.15, fadeDuration / 3));
    this.isPlaying = true;
  }

  pause(fadeDuration = 0.9) {
    if (!this.isInitialized || !this.ctx) {
      this.isPlaying = false;
      return;
    }
    const now = this.ctx.currentTime;
    this.playGateGain.gain.cancelScheduledValues(now);
    this.playGateGain.gain.setTargetAtTime(0.0001, now, Math.max(0.08, fadeDuration / 3));
    this.isPlaying = false;
  }

  async togglePlay() {
    if (this.isPlaying) {
      this.pause(0.75);
      return false;
    }
    await this.play(1.3);
    return true;
  }

  setState(category, subSoundId = null) {
    if (!SOUND_CATALOG[category]) return;
    const targetSub =
      subSoundId && SOUND_CATALOG[category].subSounds.some((s) => s.id === subSoundId)
        ? subSoundId
        : SOUND_CATALOG[category].subSounds[0].id;
    this.setSubSound(targetSub);
  }

  setSubSound(subSoundId) {
    const info = findSubSoundInfo(subSoundId);
    const changed = this.subSound !== info.id;
    this.state = info.category;
    this.subSound = info.id;

    if (!this.isInitialized || !this.ctx) return;
    if (changed || !this.activeStateGain) {
      this._teardownCurrentState(1.15);
      this._buildSubSoundGraph(info.id);
    }
  }

  setCircadianPhase(phase) {
    if (!CIRCADIAN_TUNING[phase]) return;
    this.circadianPhase = phase;
    if (!this.isInitialized || !this.ctx) return;

    const tuning = CIRCADIAN_TUNING[phase];
    const now = this.ctx.currentTime;
    this.circadianFilter.frequency.setTargetAtTime(tuning.filterHz, now, 0.9);

    for (const entry of this.droneOscs) {
      try {
        // Solfeggio 528Hz keeps exact resonant frequency; others adapt smoothly to circadian pitch
        const ratio = entry.lockPitch ? 1.0 : tuning.pitchRatio;
        const targetHz = entry.baseFreq * ratio + (entry.beatOffsetHz || 0);
        entry.osc.frequency.setTargetAtTime(targetHz, now, 1.1);
      } catch {
        // Ignore disposed oscillators
      }
    }
  }

  setMixer(partial) {
    this.mixer = { ...this.mixer, ...partial };
    if (!this.isInitialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.atmosphereBus.gain.cancelScheduledValues(now);
    this.atmosphereBus.gain.setTargetAtTime(this._curve(this.mixer.atmosphere), now, 0.05);
    this.harmonicsBus.gain.cancelScheduledValues(now);
    this.harmonicsBus.gain.setTargetAtTime(this._curve(this.mixer.harmonics), now, 0.05);
    this.pulseBus.gain.cancelScheduledValues(now);
    this.pulseBus.gain.setTargetAtTime(this._curve(this.mixer.pulse), now, 0.05);
    const masterVal = this.mixer.master <= 0 ? 0 : this._curve(this.mixer.master) * 0.92;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(masterVal, now, 0.035);
  }

  setSleepFadeFactor(factor) {
    const clamped = Math.max(0.0001, Math.min(1, factor));
    this.sleepFadeMultiplier = clamped;
    if (!this.isInitialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.sleepFadeGain.gain.setTargetAtTime(Math.max(0.0001, clamped * clamped), now, 0.4);
  }

  setSoundArcEnabled(enabled) {
    this.soundArcEnabled = Boolean(enabled);
    this._applyArcModulation();
  }

  setSessionProgress(progress01 = 0) {
    const progress = Math.max(0, Math.min(1, Number(progress01) || 0));
    this.sessionProgress = progress;

    let stageObj = SOUND_ARC_STAGES[0];
    for (const s of SOUND_ARC_STAGES) {
      if (progress >= s.start && (progress < s.end || s.end === 1.0)) {
        stageObj = s;
        break;
      }
    }
    this.currentArcStage = stageObj;
    this._applyArcModulation();

    return {
      progress,
      stage: stageObj.id,
      stageName: stageObj.name,
    };
  }

  _applyArcModulation() {
    if (!this.isInitialized || !this.ctx || !this.circadianFilter) return;
    const tuning = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
    const now = this.ctx.currentTime;
    const filterMul = this.soundArcEnabled && this.currentArcStage ? this.currentArcStage.filterMul : 1.0;
    this.circadianFilter.frequency.setTargetAtTime(tuning.filterHz * filterMul, now, 1.2);
  }

  setExternalBreathLevel(levelOrNull) {
    this.externalBreathLevel = levelOrNull;
    if (!this.isInitialized || !this.ctx) return;
    if (levelOrNull === null) return;

    if (
      this.subSound === 'decompress_cortisol_flush' ||
      this.subSound === 'sleep_power_nap'
    ) {
      this.swellLevel = levelOrNull;
      const now = this.ctx.currentTime;
      if (this.oceanGainNode) {
        this.oceanGainNode.gain.setTargetAtTime(0.14 + levelOrNull * 0.26, now, 0.18);
      }
      if (this.oceanFilterNode) {
        this.oceanFilterNode.frequency.setTargetAtTime(200 + levelOrNull * 560, now, 0.2);
      }
      if (this.oceanPulseGainNode) {
        this.oceanPulseGainNode.gain.setTargetAtTime(0.05 + levelOrNull * 0.11, now, 0.22);
      }
    }
  }

  _curve(val) {
    const v = Math.max(0, Math.min(1, Number(val) || 0));
    return v * v;
  }

  _applyMixerImmediate() {
    const now = this.ctx.currentTime;
    this.atmosphereBus.gain.setValueAtTime(this._curve(this.mixer.atmosphere), now);
    this.harmonicsBus.gain.setValueAtTime(this._curve(this.mixer.harmonics), now);
    this.pulseBus.gain.setValueAtTime(this._curve(this.mixer.pulse), now);
    this.masterGain.gain.setValueAtTime(this._curve(this.mixer.master) * 0.92, now);
  }

  _applyCircadianImmediate() {
    const tuning = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
    this.circadianFilter.frequency.setValueAtTime(tuning.filterHz, this.ctx.currentTime);
  }

  _teardownCurrentState(fadeSec = 1.15) {
    for (const id of this.activeStateTimers) {
      clearTimeout(id);
    }
    this.activeStateTimers.clear();

    for (const id of this.activeStateIntervals) {
      clearInterval(id);
    }
    this.activeStateIntervals.clear();

    this.droneOscs = [];
    this.oceanGainNode = null;
    this.oceanFilterNode = null;
    this.oceanPulseGainNode = null;

    if (!this.ctx || !this.activeStateGain) return;

    const oldGain = this.activeStateGain;
    const oldNodes = this.activeStateNodes;
    const oldWorklets = this.activeWorklets;
    this.activeStateGain = null;
    this.activeStateNodes = [];
    this.activeWorklets = [];

    const now = this.ctx.currentTime;
    try {
      oldGain.atmo.gain.setTargetAtTime(0.0001, now, fadeSec / 4);
      oldGain.harm.gain.setTargetAtTime(0.0001, now, fadeSec / 4);
      oldGain.pulse.gain.setTargetAtTime(0.0001, now, fadeSec / 4);
    } catch {
      // ignore
    }

    setTimeout(() => {
      for (const worklet of oldWorklets) {
        try {
          worklet.port.postMessage('stop');
        } catch {
          // ignore
        }
      }
      for (const node of oldNodes) {
        try {
          if (typeof node.stop === 'function') node.stop();
        } catch {
          // ignore
        }
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        oldGain.atmo.disconnect();
        oldGain.harm.disconnect();
        oldGain.pulse.disconnect();
      } catch {
        // ignore
      }
    }, Math.round(fadeSec * 1250));
  }

  /* ========================================================================
     16 Distinct Non-Looping Procedural Sub-Sound Graphs
     ======================================================================== */

  _buildSubSoundGraph(subId) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tuning = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];

    const atmo = ctx.createGain();
    const harm = ctx.createGain();
    const pulse = ctx.createGain();

    atmo.gain.setValueAtTime(0.0001, now);
    harm.gain.setValueAtTime(0.0001, now);
    pulse.gain.setValueAtTime(0.0001, now);

    atmo.connect(this.atmosphereBus);
    harm.connect(this.harmonicsBus);
    pulse.connect(this.pulseBus);

    atmo.gain.setTargetAtTime(1.0, now, 0.4);
    harm.gain.setTargetAtTime(1.0, now, 0.46);
    pulse.gain.setTargetAtTime(1.0, now, 0.4);

    this.activeStateGain = { atmo, harm, pulse };
    const nodes = [];
    const worklets = [];
    const timers = this.activeStateTimers;
    const intervals = this.activeStateIntervals;

    // Self-cleaning timeout helper (prevents memory accumulation on multi-hour sleep sessions)
    const schedule = (fn, delayMs) => {
      const id = setTimeout(() => {
        timers.delete(id);
        if (this.subSound !== subId || !this.activeStateGain) return;
        fn();
      }, delayMs);
      timers.add(id);
      return id;
    };

    const scheduleInterval = (fn, periodMs) => {
      const id = setInterval(() => {
        if (this.subSound !== subId || !this.activeStateGain || !this.ctx) return;
        fn();
      }, periodMs);
      intervals.add(id);
      return id;
    };

    /**
     * Stochastic random walk on any AudioParam so filters & timbres drift organically
     * without ever falling into a predictable periodic loop.
     */
    const addOrganicDrift = (param, center, spread, minMs = 4200, maxMs = 11500, minVal = 40) => {
      const step = () => {
        const waitMs = minMs + Math.random() * (maxMs - minMs);
        if (this.ctx && this.ctx.state === 'running') {
          const target = Math.max(minVal, center + (Math.random() * 2 - 1) * spread);
          param.setTargetAtTime(target, this.ctx.currentTime, waitMs / 3200);
        }
        schedule(step, waitMs);
      };
      schedule(step, minMs * 0.4 + Math.random() * 2000);
    };

    /**
     * Real-time infinite, non-looping procedural stereo noise generator.
     * Uses AudioWorkletNode when available; falls back to freshly synthesized
     * overlapping Hann-windowed stochastic noise grains (never sets loop = true).
     */
    const addNoise = (
      noiseType,
      filterType,
      freq,
      q,
      gainVal,
      dest,
      lfoHz = 0,
      lfoDepth = 0,
      organicDriftSpread = 0
    ) => {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;

      const g = ctx.createGain();
      g.gain.value = gainVal;

      filter.connect(g);
      g.connect(dest);
      nodes.push(filter, g);

      if (this.workletReady && typeof AudioWorkletNode !== 'undefined') {
        const seed = ((Date.now() ^ (this._noiseSeedCounter++ * 2654435761)) >>> 0) || 1;
        const noiseNode = new AudioWorkletNode(ctx, 'stillroom-noise-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
          processorOptions: { noiseType, seed },
        });
        noiseNode.connect(filter);
        nodes.push(noiseNode);
        worklets.push(noiseNode);
      } else {
        // Non-looping procedural grain stream fallback (freshly generated Hann-windowed buffers)
        const grainSec = 5.6;
        const hopMs = 3900;
        const spawnGrain = () => {
          const t = ctx.currentTime;
          const src = ctx.createBufferSource();
          src.buffer = this._createOneShotNoiseBuffer(noiseType, grainSec, true);
          src.loop = false;
          src.connect(filter);
          src.onended = () => {
            try {
              src.disconnect();
            } catch {
              // ignore
            }
          };
          src.start(t);
          schedule(spawnGrain, hopMs);
        };
        spawnGrain();
      }

      if (lfoHz > 0 && lfoDepth > 0) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        // Slight stochastic detune on LFO ensures phase never locks identically across sessions
        lfo.frequency.value = lfoHz * (0.94 + Math.random() * 0.12);
        lfoGain.gain.value = lfoDepth;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start(now);
        nodes.push(lfo, lfoGain);
      }

      if (organicDriftSpread > 0) {
        addOrganicDrift(filter.frequency, freq, organicDriftSpread, 5500, 13000, 60);
      }

      return { filter, gain: g };
    };

    const addDrone = (
      baseFreq,
      type,
      gainVal,
      panVal,
      dest,
      ampLfoHz = 0.06,
      ampDepth = 0.24,
      beatOffsetHz = 0,
      { cutoffHz = null, lockPitch = false, detuneDriftCents = 3.5 } = {}
    ) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = baseFreq * (lockPitch ? 1 : tuning.pitchRatio) + beatOffsetHz;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoffHz ?? Math.max(280, baseFreq * 3.6);

      const g = ctx.createGain();
      g.gain.value = gainVal;

      osc.connect(filter);
      filter.connect(g);

      let panner = null;
      if (ctx.createStereoPanner) {
        panner = ctx.createStereoPanner();
        panner.pan.value = panVal;
        g.connect(panner);
        panner.connect(dest);
        nodes.push(panner);
      } else {
        g.connect(dest);
      }

      if (ampLfoHz > 0 && ampDepth > 0) {
        const lfo = ctx.createOscillator();
        const lfoG = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = ampLfoHz * (0.92 + Math.random() * 0.16);
        lfoG.gain.value = gainVal * ampDepth;
        lfo.connect(lfoG);
        lfoG.connect(g.gain);
        lfo.start(now);
        nodes.push(lfo, lfoG);
      }

      // Ultra-subtle organic analog pitch drift unless pitch is sacred-locked (528Hz)
      if (!lockPitch && detuneDriftCents > 0) {
        addOrganicDrift(osc.detune, 0, detuneDriftCents, 6000, 14000, -20);
      }

      osc.start(now);
      nodes.push(osc, filter, g);
      const entry = { osc, baseFreq, beatOffsetHz, lockPitch };
      this.droneOscs.push(entry);
      return { osc, gain: g, filter, panner, entry };
    };

    const startOceanSwell = (cycleSeconds = 10) => {
      let phaseRad = 0;
      let cycleDrift = cycleSeconds;
      scheduleInterval(() => {
        if (this.externalBreathLevel !== null) return;

        // Subtle organic variation in wave period (keeps ocean surf non-mechanical)
        cycleDrift += (cycleSeconds + Math.sin(phaseRad * 0.17) * 1.4 - cycleDrift) * 0.02;
        phaseRad += (Math.PI * 2) / (cycleDrift * 20);
        const wave = 0.5 - 0.5 * Math.cos(phaseRad);
        this.swellLevel = wave;

        const t = this.ctx.currentTime;
        if (this.oceanGainNode) {
          this.oceanGainNode.gain.setTargetAtTime(0.14 + wave * 0.26, t, 0.22);
        }
        if (this.oceanFilterNode) {
          this.oceanFilterNode.frequency.setTargetAtTime(200 + wave * 560, t, 0.22);
        }
        if (this.oceanPulseGainNode) {
          this.oceanPulseGainNode.gain.setTargetAtTime(0.05 + wave * 0.11, t, 0.24);
        }
      }, 50);
    };

    const connectTransient = (node, targetBus, panValue = null, sendToDelay = false) => {
      if (panValue !== null && ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = panValue;
        node.connect(pan);
        pan.connect(targetBus);
        if (sendToDelay) pan.connect(this.delaySend.input);
        return pan;
      }
      node.connect(targetBus);
      if (sendToDelay) node.connect(this.delaySend.input);
      return null;
    };

    /* --------------------------------------------------------------------
       CATEGORY A: FOCUS (4 Procedural Sub-Soundscapes)
       -------------------------------------------------------------------- */
    if (subId === 'focus_deep_flow') {
      // 1. Deep Flow: Warm real-time brown noise + circadian focus pulse + stochastic pentatonic pings
      addNoise('brown', 'lowpass', 420, 0.72, 0.44, atmo, 0.053, 85, 75);
      addNoise('pink', 'bandpass', 960, 0.55, 0.05, atmo, 0.079, 160, 140);
      addDrone(146.83, 'sine', 0.055, -0.22, harm, 0.043, 0.2);
      addDrone(220.0, 'sine', 0.032, 0.22, harm, 0.067, 0.22);

      let beatCount = 0;
      const scheduleBeat = () => {
        const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
        const intervalMs = Math.round(60000 / ct.focusBpm);

        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const isAccent = beatCount % 4 === 0;
          beatCount++;

          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = (isAccent ? 190 : 138) + (Math.random() * 14 - 7);

          osc.type = 'triangle';
          const rootPulse = (isAccent ? 73.42 : 65.41) * ct.pitchRatio;
          osc.frequency.setValueAtTime(rootPulse * 1.48, t);
          osc.frequency.exponentialRampToValueAtTime(rootPulse * 0.78, t + 0.14);

          const velJitter = 0.92 + Math.random() * 0.14;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime((isAccent ? 0.25 : 0.135) * velJitter, t + 0.014);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);

          osc.connect(lp);
          lp.connect(g);
          g.connect(pulse);
          osc.onended = () => {
            try {
              osc.disconnect();
              lp.disconnect();
              g.disconnect();
            } catch {
              // ignore
            }
          };
          osc.start(t);
          osc.stop(t + 0.29);

          this.pulseEnergy = isAccent ? 1.0 : 0.62;
          this.lastPulseTimestamp = performance.now();
        }
        schedule(scheduleBeat, intervalMs);
      };
      schedule(scheduleBeat, 300);

      // Stochastic Markov-weighted pentatonic melodic pings (never loops)
      let lastNoteIdx = 0;
      const schedulePing = () => {
        const waitMs = 2200 + Math.random() * 3400;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
          // Prefer musical step intervals over pure random jumps
          const stepDelta = [-2, -1, 1, 2, 3][Math.floor(Math.random() * 5)];
          lastNoteIdx =
            (lastNoteIdx + stepDelta + PENTATONIC_RATIOS.length) % PENTATONIC_RATIOS.length;
          const ratio = PENTATONIC_RATIOS[lastNoteIdx];
          const freq = 293.66 * ratio * ct.pitchRatio;

          const osc = ctx.createOscillator();
          const ov = ctx.createOscillator();
          const env = ctx.createGain();
          const ovEnv = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          ov.type = 'triangle';
          ov.frequency.value = freq * 2;

          const decay = 2.2 + Math.random() * 1.1;
          env.gain.setValueAtTime(0.0001, t);
          env.gain.linearRampToValueAtTime(0.072 + Math.random() * 0.025, t + 0.042);
          env.gain.exponentialRampToValueAtTime(0.0001, t + decay);

          ovEnv.gain.setValueAtTime(0.0001, t);
          ovEnv.gain.linearRampToValueAtTime(0.017, t + 0.028);
          ovEnv.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.45);

          osc.connect(env);
          ov.connect(ovEnv);
          const panVal = Math.random() * 1.2 - 0.6;
          const pan = connectTransient(env, harm, panVal, true);
          if (pan) ovEnv.connect(pan);
          else ovEnv.connect(harm);

          osc.onended = () => {
            try {
              osc.disconnect();
              ov.disconnect();
              env.disconnect();
              ovEnv.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };

          osc.start(t);
          ov.start(t);
          osc.stop(t + decay + 0.15);
          ov.stop(t + decay * 0.5 + 0.1);
        }
        schedule(schedulePing, waitMs);
      };
      schedule(schedulePing, 950);
    } else if (subId === 'focus_study_beats') {
      // 2. Study Beats: Crisp low-pass rhythmic tick + evolving minimal warm chord pad
      addNoise('brown', 'lowpass', 320, 0.5, 0.24, atmo, 0.047, 50, 45);
      // Warm Dm9 Rhodes-like pad with slow non-repeating upper-voice harmonic morphing
      addDrone(146.83, 'triangle', 0.085, -0.35, harm, 0.047, 0.22, 0, { cutoffHz: 520 }); // D3
      addDrone(220.0, 'sine', 0.065, 0.3, harm, 0.061, 0.25); // A3
      const chordColorA = addDrone(261.63, 'sine', 0.055, -0.18, harm, 0.073, 0.28); // C4 -> D4
      const chordColorB = addDrone(329.63, 'sine', 0.042, 0.22, harm, 0.053, 0.3); // E4 -> F4 -> G4

      const padVoicings = [
        [261.63, 329.63], // Dm9
        [261.63, 349.23], // Dm7/11
        [293.66, 392.0],  // Dsus4
        [246.94, 329.63], // Dm6/9
      ];
      let voicingIdx = 0;
      const morphPad = () => {
        const waitMs = 13000 + Math.random() * 11000;
        if (this.ctx && this.ctx.state === 'running') {
          voicingIdx = (voicingIdx + 1 + Math.floor(Math.random() * 2)) % padVoicings.length;
          const [fA, fB] = padVoicings[voicingIdx];
          const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
          chordColorA.entry.baseFreq = fA;
          chordColorB.entry.baseFreq = fB;
          const t = ctx.currentTime;
          chordColorA.osc.frequency.setTargetAtTime(fA * ct.pitchRatio, t, 2.6);
          chordColorB.osc.frequency.setTargetAtTime(fB * ct.pitchRatio, t, 2.8);
        }
        schedule(morphPad, waitMs);
      };
      schedule(morphPad, 12000);

      let step = 0;
      const scheduleTick = () => {
        const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
        const bpm = ct.focusBpm + 12;
        const eighthMs = Math.round(60000 / bpm / 2);

        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const pos = step % 8;
          step++;

          // Soft warm sub-kick on beat 1 and syncopated 5 (occasional subtle 7th pickup)
          const triggerKick = pos === 0 || pos === 5 || (pos === 7 && Math.random() < 0.22);
          if (triggerKick) {
            const kick = ctx.createOscillator();
            const kg = ctx.createGain();
            kick.type = 'sine';
            kick.frequency.setValueAtTime(pos === 0 ? 98 : 88, t);
            kick.frequency.exponentialRampToValueAtTime(44, t + 0.11);
            const amp = pos === 0 ? 0.25 : pos === 5 ? 0.16 : 0.1;
            kg.gain.setValueAtTime(0.0001, t);
            kg.gain.linearRampToValueAtTime(amp, t + 0.01);
            kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
            kick.connect(kg);
            kg.connect(pulse);
            kick.onended = () => {
              try {
                kick.disconnect();
                kg.disconnect();
              } catch {
                // ignore
              }
            };
            kick.start(t);
            kick.stop(t + 0.24);
            this.pulseEnergy = pos === 0 ? 1.0 : 0.65;
            this.lastPulseTimestamp = performance.now();
          }

          // Crisp low-pass rhythmic woodblock/rim tick with stochastic ghost variation
          const isMainTick = pos === 2 || pos === 6;
          const isGhostTick = (pos === 3 && Math.random() < 0.65) || (pos === 7 && Math.random() < 0.35);
          if (isMainTick || isGhostTick) {
            const tick = ctx.createOscillator();
            const tg = ctx.createGain();
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = (isGhostTick ? 880 : 1240) + (Math.random() * 140 - 70);
            bp.Q.value = 3.2;

            tick.type = 'triangle';
            tick.frequency.setValueAtTime(isGhostTick ? 620 : 940, t);
            tick.frequency.exponentialRampToValueAtTime(280, t + 0.035);

            tg.gain.setValueAtTime(0.0001, t);
            tg.gain.linearRampToValueAtTime(isGhostTick ? 0.045 : 0.105, t + 0.004);
            tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

            tick.connect(bp);
            bp.connect(tg);
            tg.connect(pulse);
            tick.onended = () => {
              try {
                tick.disconnect();
                bp.disconnect();
                tg.disconnect();
              } catch {
                // ignore
              }
            };
            tick.start(t);
            tick.stop(t + 0.065);

            if (isMainTick) {
              this.pulseEnergy = Math.max(this.pulseEnergy, 0.72);
              this.lastPulseTimestamp = performance.now();
            }
          }
        }
        schedule(scheduleTick, eighthMs);
      };
      schedule(scheduleTick, 250);
    } else if (subId === 'focus_colored_noise') {
      // 3. Colored Noise: Infinite real-time sculpted multi-band Brown + Pink sound masking (zero percussion)
      addNoise('brown', 'lowpass', 360, 0.55, 0.54, atmo, 0.037, 55, 65);
      addNoise('pink', 'bandpass', 720, 0.45, 0.26, harm, 0.053, 130, 140);
      addNoise('pink', 'lowpass', 1650, 0.4, 0.14, pulse, 0.029, 175, 220);
    } else if (subId === 'focus_clarity_drone') {
      // 4. Clarity Drone: Clean 10Hz alpha binaural shimmer + pure evolving harmonic fifths, zero percussion
      addNoise('brown', 'lowpass', 240, 0.5, 0.16, atmo, 0.031, 40, 45);
      // 10Hz alpha clarity binaural stereo pair (exact offset preserved)
      addDrone(220.0, 'sine', 0.11, -1.0, harm, 0.037, 0.16, 0, { detuneDriftCents: 0 });
      addDrone(220.0, 'sine', 0.11, 1.0, harm, 0.041, 0.16, 10.0, { detuneDriftCents: 0 });
      // Pure crystalline fifth & ninth overtones with slow non-repeating amplitude drift
      addDrone(329.63, 'sine', 0.06, -0.55, harm, 0.053, 0.28);
      addDrone(440.0, 'sine', 0.035, 0.55, harm, 0.071, 0.34);
      addDrone(110.0, 'sine', 0.095, 0, pulse, 0.047, 0.22);
    } else if (subId === 'relax_liquid_calm') {
      /* ------------------------------------------------------------------
         CATEGORY B: RELAX (4 Procedural Sub-Soundscapes)
         ------------------------------------------------------------------ */
      // 5. Liquid Calm: Real-time filtered pink/brown silk bed + slowly morphing warm Fmaj9 sine drone
      addNoise('pink', 'lowpass', 760, 0.55, 0.34, atmo, 0.061, 220, 160);
      addNoise('brown', 'lowpass', 240, 0.6, 0.2, atmo, 0.037, 55, 50);

      addDrone(174.61, 'sine', 0.11, -0.38, harm, 0.053, 0.28);
      addDrone(174.61, 'sine', 0.09, 0.38, harm, 0.047, 0.28, 0.52);
      const calmMid = addDrone(261.63, 'sine', 0.075, -0.18, harm, 0.067, 0.32);
      const calmTop = addDrone(329.63, 'sine', 0.044, 0.26, harm, 0.079, 0.36);
      addDrone(87.31, 'sine', 0.11, 0, pulse, 0.131, 0.46);

      // Slow non-repeating harmonic cloud breathing between Fmaj9 and F6/9
      const calmExtensions = [
        [261.63, 329.63],
        [261.63, 392.0],
        [293.66, 349.23],
      ];
      let cIdx = 0;
      const driftCalm = () => {
        const waitMs = 15000 + Math.random() * 12000;
        if (this.ctx && this.ctx.state === 'running') {
          cIdx = (cIdx + 1) % calmExtensions.length;
          const [f1, f2] = calmExtensions[cIdx];
          const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
          calmMid.entry.baseFreq = f1;
          calmTop.entry.baseFreq = f2;
          const t = ctx.currentTime;
          calmMid.osc.frequency.setTargetAtTime(f1 * ct.pitchRatio, t, 3.5);
          calmTop.osc.frequency.setTargetAtTime(f2 * ct.pitchRatio, t, 3.8);
        }
        schedule(driftCalm, waitMs);
      };
      schedule(driftCalm, 14000);
    } else if (subId === 'relax_rainy_window') {
      // 6. Rainy Window: Muffled indoor glass rain bed + stochastic raindrop bursts
      const rainBed = addNoise('pink', 'lowpass', 580, 0.65, 0.44, atmo, 0.053, 120, 140);
      addNoise('brown', 'lowpass', 180, 0.6, 0.34, atmo, 0.029, 35, 40);
      addOrganicDrift(rainBed.gain.gain, 0.42, 0.1, 7000, 16000, 0.25);

      // Cozy indoor room warmth
      addDrone(130.81, 'sine', 0.055, -0.2, harm, 0.037, 0.25);
      addDrone(196.0, 'sine', 0.035, 0.2, harm, 0.053, 0.28);

      // Stochastic Poisson-like glass raindrop droplets (occasional rapid double-drops)
      const scheduleDrop = () => {
        const isCluster = Math.random() < 0.26;
        const waitMs = isCluster ? 55 + Math.random() * 110 : 180 + Math.random() * 540;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const drop = ctx.createOscillator();
          const dg = ctx.createGain();
          const f = 920 + Math.random() * 1650;
          drop.type = 'sine';
          drop.frequency.setValueAtTime(f, t);
          drop.frequency.exponentialRampToValueAtTime(f * (0.44 + Math.random() * 0.12), t + 0.045);

          const amp = 0.012 + Math.random() * 0.032;
          dg.gain.setValueAtTime(0.0001, t);
          dg.gain.linearRampToValueAtTime(amp, t + 0.004);
          dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);

          drop.connect(dg);
          const pan = connectTransient(dg, pulse, Math.random() * 1.6 - 0.8, true);

          drop.onended = () => {
            try {
              drop.disconnect();
              dg.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };

          drop.start(t);
          drop.stop(t + 0.075);
        }
        schedule(scheduleDrop, waitMs);
      };
      schedule(scheduleDrop, 260);
    } else if (subId === 'relax_forest_breeze') {
      // 7. Forest Breeze: Organic wind gusts through leaves + sparse airy wooden flute harmonics
      const gustLow = addNoise('pink', 'bandpass', 520, 1.35, 0.36, atmo, 0.083, 240, 190);
      const gustHigh = addNoise('pink', 'bandpass', 1120, 1.8, 0.14, atmo, 0.059, 360, 280);
      addNoise('brown', 'lowpass', 210, 0.5, 0.22, atmo, 0.037, 60, 50);
      addOrganicDrift(gustLow.gain.gain, 0.34, 0.13, 5000, 12000, 0.16);
      addOrganicDrift(gustHigh.gain.gain, 0.13, 0.07, 4500, 11000, 0.05);
      addDrone(146.83, 'sine', 0.065, 0, pulse, 0.079, 0.38);

      // Sparse airy wooden flute harmonics with natural breath envelope
      const fluteNotes = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
      let lastFlute = 0;
      const scheduleFlute = () => {
        const waitMs = 3400 + Math.random() * 4600;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
          const delta = [-2, -1, 1, 2][Math.floor(Math.random() * 4)];
          lastFlute = (lastFlute + delta + fluteNotes.length) % fluteNotes.length;
          const freq = fluteNotes[lastFlute] * ct.pitchRatio;

          const osc = ctx.createOscillator();
          const vib = ctx.createOscillator();
          const vibG = ctx.createGain();
          const g = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.value = freq;
          vib.type = 'sine';
          vib.frequency.value = 4.2 + Math.random() * 1.1;
          vibG.gain.value = 2.1 + Math.random() * 0.9;
          vib.connect(vibG);
          vibG.connect(osc.frequency);

          const holdDur = 3.2 + Math.random() * 1.6;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.058, t + 0.78);
          g.gain.exponentialRampToValueAtTime(0.0001, t + holdDur);

          osc.connect(g);
          const pan = connectTransient(g, harm, Math.random() * 1.1 - 0.55, true);

          osc.onended = () => {
            try {
              osc.disconnect();
              vib.disconnect();
              vibG.disconnect();
              g.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };

          osc.start(t);
          vib.start(t);
          osc.stop(t + holdDur + 0.2);
          vib.stop(t + holdDur + 0.2);
        }
        schedule(scheduleFlute, waitMs);
      };
      schedule(scheduleFlute, 1100);
    } else if (subId === 'relax_spatial_orbit') {
      // 8. Spatial Orbit: Slow 8D StereoPannerNode orbiting harmonic swells
      addNoise('pink', 'lowpass', 540, 0.5, 0.22, atmo, 0.047, 150, 110);

      const orb1 = addDrone(196.0, 'sine', 0.115, 0, harm, 0.067, 0.25); // G3
      const orb2 = addDrone(293.66, 'sine', 0.08, 0, harm, 0.053, 0.3); // D4
      const orb3 = addDrone(392.0, 'sine', 0.048, 0, harm, 0.089, 0.35); // G4
      const subOrb = addDrone(98.0, 'sine', 0.11, 0, pulse, 0.079, 0.35); // G2

      // Smooth organic 8D stereo panning orbit synced to visuals.js orbitAngle
      let orbitDrift = 0;
      scheduleInterval(() => {
        orbitDrift += 0.004;
        const speedMod = 1 + Math.sin(orbitDrift * 0.7) * 0.18;
        this.orbitAngle = (this.orbitAngle + ((Math.PI * 2) / (14 * 20)) * speedMod) % (Math.PI * 2);
        const t = this.ctx.currentTime;
        const panA = Math.sin(this.orbitAngle) * 0.92;
        const panB = Math.sin(this.orbitAngle + Math.PI) * 0.92;

        if (orb1.panner) orb1.panner.pan.setTargetAtTime(panA, t, 0.08);
        if (orb2.panner) orb2.panner.pan.setTargetAtTime(panB, t, 0.08);
        if (orb3.panner) orb3.panner.pan.setTargetAtTime(Math.cos(this.orbitAngle * 1.15) * 0.85, t, 0.08);
        if (subOrb.panner) subOrb.panner.pan.setTargetAtTime(panA * 0.45, t, 0.1);
      }, 50);
    } else if (subId === 'sleep_deep_sleep') {
      /* ------------------------------------------------------------------
         CATEGORY C: SLEEP (4 Procedural Sub-Soundscapes)
         ------------------------------------------------------------------ */
      // 9. Deep Sleep: Sub-bass warmth + velvet low-pass real-time noise blanket
      addNoise('brown', 'lowpass', 165, 0.65, 0.58, atmo, 0.029, 34, 28);
      addNoise('pink', 'lowpass', 220, 0.5, 0.11, atmo, 0.023, 45, 35);

      addDrone(43.65, 'sine', 0.18, 0, harm, 0.029, 0.18);
      addDrone(55.0, 'sine', 0.16, -0.14, harm, 0.037, 0.22);
      addDrone(82.41, 'sine', 0.1, 0.14, harm, 0.043, 0.25);
      addDrone(55.0, 'sine', 0.085, 0.18, pulse, 0.061, 0.45, 0.35);
    } else if (subId === 'sleep_hibernation') {
      // 10. Hibernation: Cozy muffled hearth crackle + warm cello-like sub-drone
      addNoise('brown', 'lowpass', 195, 0.7, 0.46, atmo, 0.043, 50, 45);
      // Warm cello-like low-pass sawtooth + triangle fifth blend
      addDrone(65.41, 'sawtooth', 0.075, -0.18, harm, 0.037, 0.25, 0, { cutoffHz: 215 });
      addDrone(98.0, 'triangle', 0.065, 0.18, harm, 0.043, 0.28, 0.3, { cutoffHz: 260 });
      addDrone(65.41, 'sine', 0.14, 0, pulse, 0.053, 0.3);

      // Procedural unique hearth crackle micro-pops (synthesized fresh each pop, never looped)
      const scheduleCrackle = () => {
        const isSparkCluster = Math.random() < 0.24;
        const waitMs = isSparkCluster ? 60 + Math.random() * 140 : 210 + Math.random() * 980;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const dur = 0.026 + Math.random() * 0.036;
          const src = ctx.createBufferSource();
          src.buffer = this._createOneShotNoiseBuffer('pink', dur + 0.02, false);
          src.loop = false;

          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 650 + Math.random() * 1450;
          bp.Q.value = 1.6 + Math.random() * 1.4;

          const g = ctx.createGain();
          const amp = 0.035 + Math.random() * 0.068;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(amp, t + 0.003);
          g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

          src.connect(bp);
          bp.connect(g);
          const pan = connectTransient(g, atmo, Math.random() * 0.9 - 0.45, false);

          src.onended = () => {
            try {
              src.disconnect();
              bp.disconnect();
              g.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };

          src.start(t);
          src.stop(t + dur + 0.015);
        }
        schedule(scheduleCrackle, waitMs);
      };
      schedule(scheduleCrackle, 400);
    } else if (subId === 'sleep_night_rain') {
      // 11. Night Rain: Steady dark real-time rain texture + unique procedural distant thunder swells
      const nightRainBed = addNoise('pink', 'lowpass', 390, 0.55, 0.36, atmo, 0.037, 80, 95);
      addNoise('brown', 'lowpass', 180, 0.6, 0.36, atmo, 0.023, 32, 35);
      addOrganicDrift(nightRainBed.gain.gain, 0.35, 0.08, 8000, 17000, 0.22);
      addDrone(55.0, 'sine', 0.11, 0, harm, 0.031, 0.25);

      const scheduleThunder = () => {
        const waitMs = 11500 + Math.random() * 14000;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const rumbleDur = 5.6 + Math.random() * 2.8;
          const src = ctx.createBufferSource();
          src.buffer = this._createOneShotNoiseBuffer('brown', rumbleDur + 0.2, false);
          src.loop = false;

          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(105 + Math.random() * 35, t);
          lp.frequency.exponentialRampToValueAtTime(44, t + rumbleDur * 0.85);

          const g = ctx.createGain();
          const peak = 0.34 + Math.random() * 0.14;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 1.1 + Math.random() * 0.6);
          g.gain.exponentialRampToValueAtTime(0.0001, t + rumbleDur);

          src.connect(lp);
          lp.connect(g);
          const pan = connectTransient(g, pulse, Math.random() * 0.7 - 0.35, false);

          src.onended = () => {
            try {
              src.disconnect();
              lp.disconnect();
              g.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };

          src.start(t);
          src.stop(t + rumbleDur + 0.1);
          this.thunderEnergy = 1.0;
        }
        schedule(scheduleThunder, waitMs);
      };
      schedule(scheduleThunder, 3200);
    } else if (subId === 'sleep_power_nap') {
      // 12. Power Nap: Gentle rolling sleep-onset tidal waves (wakes softly with singing bowl at timer end)
      const waveNoise = addNoise('pink', 'lowpass', 340, 0.6, 0.26, atmo, 0, 0, 0);
      addNoise('brown', 'lowpass', 160, 0.55, 0.28, atmo, 0.029, 28, 30);
      this.oceanGainNode = waveNoise.gain;
      this.oceanFilterNode = waveNoise.filter;

      addDrone(65.41, 'sine', 0.14, -0.25, harm, 0.037, 0.22);
      addDrone(98.0, 'sine', 0.075, 0.25, harm, 0.049, 0.25);
      const tide = addDrone(65.41, 'sine', 0.09, 0, pulse, 0, 0);
      this.oceanPulseGainNode = tide.gain;

      startOceanSwell(12);
    } else if (subId === 'decompress_cortisol_flush') {
      /* ------------------------------------------------------------------
         CATEGORY D: DECOMPRESS (4 Procedural Sub-Soundscapes)
         ------------------------------------------------------------------ */
      // 13. Cortisol Flush: Ocean-like volume swell synced to calm exhale cadence + theta binaural shimmer
      const oceanNoise = addNoise('pink', 'lowpass', 420, 0.65, 0.24, atmo, 0, 0, 0);
      addNoise('brown', 'lowpass', 205, 0.6, 0.24, atmo, 0.037, 36, 35);
      this.oceanGainNode = oceanNoise.gain;
      this.oceanFilterNode = oceanNoise.filter;

      addDrone(196.0, 'sine', 0.105, -1.0, harm, 0.043, 0.18, 0, { detuneDriftCents: 0 });
      addDrone(196.0, 'sine', 0.105, 1.0, harm, 0.047, 0.18, 5.5, { detuneDriftCents: 0 });
      addDrone(293.66, 'sine', 0.05, -0.8, harm, 0.067, 0.34, 0, { detuneDriftCents: 0 });
      addDrone(293.66, 'sine', 0.05, 0.8, harm, 0.073, 0.34, 3.2, { detuneDriftCents: 0 });

      const tide = addDrone(98.0, 'sine', 0.11, 0, pulse, 0, 0);
      this.oceanPulseGainNode = tide.gain;
      startOceanSwell(10);
    } else if (subId === 'decompress_solfeggio_528') {
      // 14. Solfeggio 528Hz: Exact resonant 528Hz fundamental + harmonic sub-octave & crystalline shimmer
      addNoise('pink', 'lowpass', 360, 0.5, 0.14, atmo, 0.037, 75, 70);

      // Lock 528Hz fundamental + sub-octave 264Hz + grounding 132Hz + stereo shimmer
      addDrone(264.0, 'sine', 0.115, -0.25, harm, 0.043, 0.22, 0, { lockPitch: true });
      addDrone(528.0, 'sine', 0.095, 0, harm, 0.059, 0.28, 0, { lockPitch: true });
      addDrone(528.0, 'sine', 0.055, -0.78, harm, 0.071, 0.34, 1.6, { lockPitch: true });
      addDrone(528.0, 'sine', 0.055, 0.78, harm, 0.067, 0.34, -1.6, { lockPitch: true });
      addDrone(1056.0, 'sine', 0.022, 0.45, harm, 0.089, 0.45, 0, { lockPitch: true });
      addDrone(132.0, 'sine', 0.11, 0, pulse, 0.079, 0.38, 0, { lockPitch: true });

      // Stochastic crystalline shimmer chime at 528Hz harmonic ratios
      const scheduleCrystal = () => {
        const waitMs = 3400 + Math.random() * 4000;
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const mults = [1, 1.5, 2, 2.5, 3];
          const freq = 528 * mults[Math.floor(Math.random() * mults.length)];
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const decay = 3.8 + Math.random() * 1.4;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.028 + Math.random() * 0.01, t + 0.18);
          g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
          osc.connect(g);
          const pan = connectTransient(g, harm, Math.random() * 1.2 - 0.6, true);
          osc.onended = () => {
            try {
              osc.disconnect();
              g.disconnect();
              if (pan) pan.disconnect();
            } catch {
              // ignore
            }
          };
          osc.start(t);
          osc.stop(t + decay + 0.2);
        }
        schedule(scheduleCrystal, waitMs);
      };
      schedule(scheduleCrystal, 1200);
    } else if (subId === 'decompress_evening_winddown') {
      // 15. Evening Wind-Down: Warm twilight maj7 pad + sparse procedural singing-bowl intervals
      addNoise('brown', 'lowpass', 260, 0.55, 0.28, atmo, 0.037, 60, 55);
      addDrone(130.81, 'sine', 0.11, -0.4, harm, 0.041, 0.25); // C3
      addDrone(196.0, 'sine', 0.075, 0.35, harm, 0.053, 0.28); // G3
      const duskMaj7 = addDrone(246.94, 'sine', 0.052, -0.25, harm, 0.067, 0.32); // B3
      const duskTop = addDrone(329.63, 'sine', 0.034, 0.3, harm, 0.079, 0.36); // E4
      addDrone(65.41, 'sine', 0.1, 0, pulse, 0.089, 0.35);

      const duskColors = [
        [246.94, 329.63], // Cmaj7
        [220.0, 293.66],  // C6/9
        [246.94, 392.0],  // Cmaj7(add5)
      ];
      let dIdx = 0;
      const driftDusk = () => {
        const waitMs = 16000 + Math.random() * 13000;
        if (this.ctx && this.ctx.state === 'running') {
          dIdx = (dIdx + 1) % duskColors.length;
          const [f1, f2] = duskColors[dIdx];
          const ct = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
          duskMaj7.entry.baseFreq = f1;
          duskTop.entry.baseFreq = f2;
          const t = ctx.currentTime;
          duskMaj7.osc.frequency.setTargetAtTime(f1 * ct.pitchRatio, t, 3.8);
          duskTop.osc.frequency.setTargetAtTime(f2 * ct.pitchRatio, t, 4.1);
        }
        schedule(driftDusk, waitMs);
      };
      schedule(driftDusk, 15000);

      const scheduleBowlInterval = () => {
        const waitMs = 9500 + Math.random() * 7500;
        if (this.isPlaying && this.ctx.state === 'running') {
          this.playSingingBowl(0.3);
        }
        schedule(scheduleBowlInterval, waitMs);
      };
      schedule(scheduleBowlInterval, 2600);
    } else if (subId === 'decompress_mindful_reset') {
      // 16. Mindful Reset: Resting-heart-rate (~58 BPM with gentle HRV drift) soft double pulse + airy pad
      addNoise('pink', 'lowpass', 460, 0.5, 0.2, atmo, 0.047, 110, 95);
      addDrone(174.61, 'sine', 0.085, -0.35, harm, 0.049, 0.24);
      addDrone(261.63, 'sine', 0.06, 0.35, harm, 0.063, 0.28);
      addDrone(349.23, 'sine', 0.032, 0, harm, 0.079, 0.32);

      // Resting heart rate (~58 BPM = 1034ms) with subtle organic HRV modulation
      let hrvPhase = 0;
      const scheduleHeart = () => {
        hrvPhase += 0.42;
        const hrvOffsetMs = Math.round(Math.sin(hrvPhase) * 28 + (Math.random() * 14 - 7));
        if (this.isPlaying && this.ctx.state === 'running') {
          const t = ctx.currentTime;
          const hit = (delay, peakFreq, amp) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(peakFreq, t + delay);
            osc.frequency.exponentialRampToValueAtTime(42, t + delay + 0.14);
            g.gain.setValueAtTime(0.0001, t + delay);
            g.gain.linearRampToValueAtTime(amp, t + delay + 0.018);
            g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.24);
            osc.connect(g);
            g.connect(pulse);
            osc.onended = () => {
              try {
                osc.disconnect();
                g.disconnect();
              } catch {
                // ignore
              }
            };
            osc.start(t + delay);
            osc.stop(t + delay + 0.26);
          };
          hit(0, 74, 0.24);
          hit(0.24, 64, 0.14);

          this.pulseEnergy = 1.0;
          this.lastPulseTimestamp = performance.now();
        }
        schedule(scheduleHeart, 1035 + hrvOffsetMs);
      };
      schedule(scheduleHeart, 350);
    }

    this.activeStateNodes = nodes;
    this.activeWorklets = worklets;
  }

  /**
   * Procedurally synthesizes a resonant Tibetan Singing Bowl chime using
   * inharmonic metallic modal partials with slow beating decay.
   */
  async playSingingBowl(levelScale = 0.85) {
    await this.init();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tuning = CIRCADIAN_TUNING[this.circadianPhase] || CIRCADIAN_TUNING['Afternoon Dip'];
    const base = 246.94 * tuning.pitchRatio;

    const partials = [
      { ratio: 1.0, amp: 0.24, decay: 7.2 },
      { ratio: 1.0038, amp: 0.18, decay: 6.8 },
      { ratio: 2.756, amp: 0.11, decay: 4.8 },
      { ratio: 2.762, amp: 0.08, decay: 4.5 },
      { ratio: 5.404, amp: 0.045, decay: 2.9 },
      { ratio: 8.933, amp: 0.018, decay: 1.5 },
    ];

    if (this.mixer.master <= 0) return;

    const bowlOut = ctx.createGain();
    bowlOut.gain.value = levelScale * Math.max(0.08, this.mixer.master);
    bowlOut.connect(this.compressor);
    bowlOut.connect(this.delaySend.input);

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = base * p.ratio;

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.amp, now + 0.032);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(g);
      g.connect(bowlOut);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(now);
      osc.stop(now + p.decay + 0.15);
    }

    setTimeout(() => {
      try {
        bowlOut.disconnect();
      } catch {
        // ignore
      }
    }, 8200);
  }

  getAnalyserNode() {
    return this.analyser;
  }

  getFrequencyData() {
    if (!this.analyser || !this.freqData) return null;
    this.analyser.getByteFrequencyData(this.freqData);
    return this.freqData;
  }

  getTimeDomainData() {
    if (!this.analyser || !this.timeData) return null;
    this.analyser.getByteTimeDomainData(this.timeData);
    return this.timeData;
  }

  /**
   * Reads real-time FFT spectrum & waveform from the AnalyserNode and populates
   * a reusable metrics object (zero per-frame heap allocations at 60fps).
   */
  getAudioMetrics() {
    this.pulseEnergy *= 0.92;
    this.thunderEnergy *= 0.965;
    const m = this._metrics;

    if (!this.isInitialized || !this.analyser || !this.isPlaying) {
      this.logBands.fill(0.03);
      m.energy = 0.04;
      m.rms = 0.03;
      m.subBass = 0.03;
      m.bass = 0.03;
      m.mid = 0.03;
      m.high = 0.02;
      m.centroid = 0.2;
      m.pulse = this.pulseEnergy;
      m.swell = this.swellLevel;
      m.orbitAngle = this.orbitAngle;
      m.thunder = this.thunderEnergy;
      m.bands = this.logBands;
      m.spectrum = null;
      m.waveform = null;
      return m;
    }

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.timeData);

    const len = this.freqData.length;
    const subEnd = Math.max(2, Math.floor(len * 0.04));
    const bassEnd = Math.floor(len * 0.14);
    const midEnd = Math.floor(len * 0.46);

    let subSum = 0;
    let bassSum = 0;
    let midSum = 0;
    let highSum = 0;
    let weightedFreqSum = 0;
    let magSum = 0;

    for (let i = 0; i < len; i++) {
      const v = this.freqData[i] / 255;
      magSum += v;
      weightedFreqSum += v * (i / len);
      if (i < subEnd) subSum += v;
      if (i < bassEnd) bassSum += v;
      else if (i < midEnd) midSum += v;
      else highSum += v;
    }

    const bandCount = this.logBands.length;
    for (let b = 0; b < bandCount; b++) {
      const start = Math.floor(Math.pow(len, b / bandCount)) - 1;
      const end = Math.max(start + 1, Math.floor(Math.pow(len, (b + 1) / bandCount)));
      let sum = 0;
      let count = 0;
      for (let k = Math.max(0, start); k < Math.min(len, end); k++) {
        sum += this.freqData[k] / 255;
        count++;
      }
      this.logBands[b] = count > 0 ? sum / count : 0;
    }

    let sqSum = 0;
    const tLen = this.timeData.length;
    for (let i = 0; i < tLen; i++) {
      const centered = (this.timeData[i] - 128) / 128;
      sqSum += centered * centered;
    }

    const rms = Math.min(1, Math.sqrt(sqSum / tLen) * 2.4);
    const subBass = subSum / Math.max(1, subEnd);
    const bass = bassSum / Math.max(1, bassEnd);
    const mid = midSum / Math.max(1, midEnd - bassEnd);
    const high = highSum / Math.max(1, len - midEnd);
    const centroid = magSum > 0.001 ? weightedFreqSum / magSum : 0.2;
    const energy = bass * 0.42 + mid * 0.38 + high * 0.2;

    m.energy = energy;
    m.rms = rms;
    m.subBass = subBass;
    m.bass = bass;
    m.mid = mid;
    m.high = high;
    m.centroid = centroid;
    m.pulse = this.pulseEnergy;
    m.swell = this.swellLevel;
    m.orbitAngle = this.orbitAngle;
    m.thunder = this.thunderEnergy;
    m.bands = this.logBands;
    m.spectrum = this.freqData;
    m.waveform = this.timeData;
    return m;
  }

  async dispose() {
    this._teardownCurrentState(0.2);
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        await this.ctx.close();
      } catch {
        // ignore
      }
    }
    this.isInitialized = false;
    this.isPlaying = false;
  }
}
