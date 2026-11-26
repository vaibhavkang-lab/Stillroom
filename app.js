/**
 * Stillroom — Application Controller
 * Orchestrates 4-step visual onboarding + interactive 24-hour circadian curve,
 * 5-second inactivity auto-fade, Cinema mode, breathwork tunnel + haptics,
 * sleep gradual dimming/fade-out, saved rooms, local JSON backup, Media Session, and PWA.
 */

import {
  StillroomAudioEngine,
  CIRCADIAN_TUNING,
  SOUND_ARC_STAGES,
  SOUND_CATALOG,
  findSubSoundInfo,
} from './audio-engine.js';
import { StillroomVisuals } from './visuals.js';

const STORAGE_KEY = 'stillroom_v1_state';
const STATES = ['focus', 'relax', 'sleep', 'decompress'];

const ALL_SUBSOUNDS = STATES.flatMap((cat) =>
  SOUND_CATALOG[cat].subSounds.map((sub) => ({ ...sub, category: cat }))
);

const STATE_LABELS = {
  focus: { name: 'Focus', themeColor: '#000000' },
  relax: { name: 'Relax', themeColor: '#000000' },
  sleep: { name: 'Sleep', themeColor: '#000000' },
  decompress: { name: 'Decompress', themeColor: '#000000' },
};

const BREATH_PATTERNS = {
  off: { label: 'Breathe', phases: [] },
  calm: {
    label: 'Calm 4-4-6',
    phases: [
      { type: 'inhale', label: 'Inhale', seconds: 4 },
      { type: 'hold', label: 'Hold', seconds: 4 },
      { type: 'exhale', label: 'Exhale', seconds: 6 },
    ],
  },
  sleep: {
    label: 'Sleep 4-7-8',
    phases: [
      { type: 'inhale', label: 'Inhale', seconds: 4 },
      { type: 'hold', label: 'Hold', seconds: 7 },
      { type: 'exhale', label: 'Exhale', seconds: 8 },
    ],
  },
  even: {
    label: 'Even 5-5',
    phases: [
      { type: 'inhale', label: 'Inhale', seconds: 5 },
      { type: 'exhale', label: 'Exhale', seconds: 5 },
    ],
  },
  box: {
    label: 'Box 4-4-4-4',
    phases: [
      { type: 'inhale', label: 'Inhale', seconds: 4 },
      { type: 'hold', label: 'Hold', seconds: 4 },
      { type: 'exhale', label: 'Exhale', seconds: 4 },
      { type: 'hold', label: 'Hold', seconds: 4 },
    ],
  },
};

const SEVEN_DAY_PROGRAMS = [
  {
    id: 'stillness_reset',
    shortName: 'Stillness Reset',
    title: '7-Day Stillness Reset',
    description: 'One curated room each day to calm tension, sharpen focus, and deepen rest.',
    days: [
      {
        day: 1,
        title: 'Arrival & Grounding',
        state: 'decompress',
        subSound: 'decompress_cortisol_flush',
        breathPattern: 'calm',
        timerMinutes: 10,
        mixer: { atmosphere: 0.72, harmonics: 0.68, pulse: 0.52, endingChime: 'bowl' },
      },
      {
        day: 2,
        title: 'Clear Focus',
        state: 'focus',
        subSound: 'focus_deep_flow',
        breathPattern: 'box',
        timerMinutes: 25,
        mixer: { atmosphere: 0.76, harmonics: 0.56, pulse: 0.62, endingChime: 'bowl' },
      },
      {
        day: 3,
        title: 'Quiet Rain',
        state: 'relax',
        subSound: 'relax_rainy_window',
        breathPattern: 'even',
        timerMinutes: 15,
        mixer: { atmosphere: 0.82, harmonics: 0.48, pulse: 0.58, endingChime: 'bowl' },
      },
      {
        day: 4,
        title: 'Harmonic Balance',
        state: 'decompress',
        subSound: 'decompress_solfeggio_528',
        breathPattern: 'calm',
        timerMinutes: 20,
        mixer: { atmosphere: 0.46, harmonics: 0.82, pulse: 0.44, endingChime: 'bowl' },
      },
      {
        day: 5,
        title: 'Deep Study',
        state: 'focus',
        subSound: 'focus_study_beats',
        breathPattern: 'off',
        timerMinutes: 30,
        mixer: { atmosphere: 0.64, harmonics: 0.68, pulse: 0.74, endingChime: 'bowl' },
      },
      {
        day: 6,
        title: 'Spatial Unwind',
        state: 'relax',
        subSound: 'relax_spatial_orbit',
        breathPattern: 'even',
        timerMinutes: 20,
        mixer: { atmosphere: 0.58, harmonics: 0.8, pulse: 0.5, endingChime: 'bowl' },
      },
      {
        day: 7,
        title: 'Deep Rest',
        state: 'sleep',
        subSound: 'sleep_deep_sleep',
        breathPattern: 'sleep',
        timerMinutes: 30,
        mixer: { atmosphere: 0.78, harmonics: 0.62, pulse: 0.42, endingChime: 'fade' },
      },
    ],
  },
  {
    id: 'deep_focus',
    shortName: 'Deep Focus',
    title: '7-Day Deep Focus',
    description: 'Progressive cognitive flow rooms built for uninterrupted writing, coding, and study.',
    days: [
      {
        day: 1,
        title: 'Noise Blanket',
        state: 'focus',
        subSound: 'focus_colored_noise',
        breathPattern: 'box',
        timerMinutes: 15,
        mixer: { atmosphere: 0.84, harmonics: 0.48, pulse: 0.42, endingChime: 'bowl' },
      },
      {
        day: 2,
        title: 'Steady Rhythm',
        state: 'focus',
        subSound: 'focus_deep_flow',
        breathPattern: 'off',
        timerMinutes: 25,
        mixer: { atmosphere: 0.72, harmonics: 0.58, pulse: 0.64, endingChime: 'bowl' },
      },
      {
        day: 3,
        title: 'Alpha Clarity',
        state: 'focus',
        subSound: 'focus_clarity_drone',
        breathPattern: 'even',
        timerMinutes: 25,
        mixer: { atmosphere: 0.48, harmonics: 0.82, pulse: 0.46, endingChime: 'bowl' },
      },
      {
        day: 4,
        title: 'Groove Sprint',
        state: 'focus',
        subSound: 'focus_study_beats',
        breathPattern: 'off',
        timerMinutes: 30,
        mixer: { atmosphere: 0.6, harmonics: 0.68, pulse: 0.76, endingChime: 'bowl' },
      },
      {
        day: 5,
        title: 'Midweek Reset',
        state: 'decompress',
        subSound: 'decompress_mindful_reset',
        breathPattern: 'calm',
        timerMinutes: 10,
        mixer: { atmosphere: 0.64, harmonics: 0.62, pulse: 0.66, endingChime: 'bowl' },
      },
      {
        day: 6,
        title: 'Extended Flow',
        state: 'focus',
        subSound: 'focus_deep_flow',
        breathPattern: 'off',
        timerMinutes: 45,
        mixer: { atmosphere: 0.78, harmonics: 0.55, pulse: 0.6, endingChime: 'bowl' },
      },
      {
        day: 7,
        title: 'Quiet Integration',
        state: 'relax',
        subSound: 'relax_forest_breeze',
        breathPattern: 'even',
        timerMinutes: 20,
        mixer: { atmosphere: 0.76, harmonics: 0.64, pulse: 0.44, endingChime: 'bowl' },
      },
    ],
  },
  {
    id: 'better_sleep',
    shortName: 'Better Sleep',
    title: '7-Day Better Sleep',
    description: 'Seven nightly wind-down rooms pairing slow parasympathetic breath with nocturnal beds.',
    days: [
      {
        day: 1,
        title: 'Dusk Transition',
        state: 'decompress',
        subSound: 'decompress_evening_winddown',
        breathPattern: 'calm',
        timerMinutes: 15,
        mixer: { atmosphere: 0.66, harmonics: 0.74, pulse: 0.46, endingChime: 'fade' },
      },
      {
        day: 2,
        title: 'Gentle Rain',
        state: 'relax',
        subSound: 'relax_rainy_window',
        breathPattern: 'sleep',
        timerMinutes: 20,
        mixer: { atmosphere: 0.8, harmonics: 0.52, pulse: 0.54, endingChime: 'fade' },
      },
      {
        day: 3,
        title: 'Cozy Hearth',
        state: 'sleep',
        subSound: 'sleep_hibernation',
        breathPattern: 'sleep',
        timerMinutes: 30,
        mixer: { atmosphere: 0.78, harmonics: 0.66, pulse: 0.48, endingChime: 'fade' },
      },
      {
        day: 4,
        title: 'Night Storm',
        state: 'sleep',
        subSound: 'sleep_night_rain',
        breathPattern: 'off',
        timerMinutes: 30,
        mixer: { atmosphere: 0.82, harmonics: 0.48, pulse: 0.62, endingChime: 'fade' },
      },
      {
        day: 5,
        title: 'Restorative Nap',
        state: 'sleep',
        subSound: 'sleep_power_nap',
        breathPattern: 'calm',
        timerMinutes: 20,
        mixer: { atmosphere: 0.74, harmonics: 0.62, pulse: 0.56, endingChime: 'bowl' },
      },
      {
        day: 6,
        title: 'Cortisol Release',
        state: 'decompress',
        subSound: 'decompress_cortisol_flush',
        breathPattern: 'sleep',
        timerMinutes: 20,
        mixer: { atmosphere: 0.7, harmonics: 0.72, pulse: 0.54, endingChime: 'fade' },
      },
      {
        day: 7,
        title: 'Deep Stillness',
        state: 'sleep',
        subSound: 'sleep_deep_sleep',
        breathPattern: 'sleep',
        timerMinutes: 45,
        mixer: { atmosphere: 0.8, harmonics: 0.64, pulse: 0.4, endingChime: 'fade' },
      },
    ],
  },
];

const PRESET_ROOMS = [
  {
    id: 'preset_deep_writing',
    name: 'Deep Writing',
    desc: 'Warm brown-noise focus pulse tuned for long creative sprints',
    state: 'focus',
    subSound: 'focus_deep_flow',
    breathPattern: 'off',
    timerMinutes: 45,
    mixer: { atmosphere: 0.8, harmonics: 0.52, pulse: 0.58, endingChime: 'bowl' },
  },
  {
    id: 'preset_rainy_reading',
    name: 'Rainy Afternoon',
    desc: 'Muffled glass rain, gentle droplets, and coherent 5-5 breathing',
    state: 'relax',
    subSound: 'relax_rainy_window',
    breathPattern: 'even',
    timerMinutes: 30,
    mixer: { atmosphere: 0.84, harmonics: 0.48, pulse: 0.62, endingChime: 'bowl' },
  },
  {
    id: 'preset_power_nap',
    name: '20m Power Nap',
    desc: 'Rolling sleep-onset ocean waves ending with a soft singing bowl',
    state: 'sleep',
    subSound: 'sleep_power_nap',
    breathPattern: 'calm',
    timerMinutes: 20,
    mixer: { atmosphere: 0.74, harmonics: 0.62, pulse: 0.56, endingChime: 'bowl' },
  },
  {
    id: 'preset_528_reset',
    name: '528Hz Reset',
    desc: 'Locked Solfeggio resonance with square box breathing to clear stress',
    state: 'decompress',
    subSound: 'decompress_solfeggio_528',
    breathPattern: 'box',
    timerMinutes: 15,
    mixer: { atmosphere: 0.44, harmonics: 0.86, pulse: 0.46, endingChime: 'bowl' },
  },
  {
    id: 'preset_midnight_hearth',
    name: 'Midnight Hearth',
    desc: 'Low cello warmth, soft ember crackle, and 4-7-8 sleep cadence',
    state: 'sleep',
    subSound: 'sleep_hibernation',
    breathPattern: 'sleep',
    timerMinutes: 45,
    mixer: { atmosphere: 0.8, harmonics: 0.64, pulse: 0.45, endingChime: 'fade' },
  },
];

function defaultAppData() {
  return {
    onboarded: false,
    profile: {
      name: '',
      wakeTime: '07:00',
      sleepTime: '23:00',
    },
    stats: {
      totalQuietSeconds: 0,
      streakDays: 0,
      lastActiveDate: null,
    },
    activeState: 'focus',
    activeSubSound: SOUND_CATALOG.focus.subSounds[0].id,
    lastSubSoundByCategory: {
      focus: SOUND_CATALOG.focus.subSounds[0].id,
      relax: SOUND_CATALOG.relax.subSounds[0].id,
      sleep: SOUND_CATALOG.sleep.subSounds[0].id,
      decompress: SOUND_CATALOG.decompress.subSounds[0].id,
    },
    timerMinutes: 25,
    breathPattern: 'off',
    hapticsEnabled: true,
    soundArcEnabled: true,
    mixer: {
      atmosphere: 0.72,
      harmonics: 0.64,
      pulse: 0.55,
      master: 0.78,
      endingChime: 'bowl',
    },
    savedRooms: [],
    selectedProgramId: SEVEN_DAY_PROGRAMS[0].id,
    programProgress: {},
  };
}

function resolveSubSoundForCategory(category, candidateId, lastMap) {
  const cat = SOUND_CATALOG[category] ? category : 'focus';
  const validList = SOUND_CATALOG[cat].subSounds;
  if (candidateId && validList.some((s) => s.id === candidateId)) {
    return candidateId;
  }
  const remembered = lastMap?.[cat];
  if (remembered && validList.some((s) => s.id === remembered)) {
    return remembered;
  }
  return validList[0].id;
}

function loadAppData() {
  const base = defaultAppData();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const activeState = STATES.includes(parsed.activeState) ? parsed.activeState : base.activeState;
    const lastSubSoundByCategory = {
      ...base.lastSubSoundByCategory,
      ...(parsed.lastSubSoundByCategory || {}),
    };
    const activeSubSound = resolveSubSoundForCategory(
      activeState,
      parsed.activeSubSound,
      lastSubSoundByCategory
    );
    lastSubSoundByCategory[activeState] = activeSubSound;
    const selectedProgramId = SEVEN_DAY_PROGRAMS.some((p) => p.id === parsed.selectedProgramId)
      ? parsed.selectedProgramId
      : base.selectedProgramId;
    const programProgress =
      parsed.programProgress && typeof parsed.programProgress === 'object'
        ? parsed.programProgress
        : {};
    return {
      ...base,
      ...parsed,
      activeState,
      activeSubSound,
      lastSubSoundByCategory,
      selectedProgramId,
      programProgress,
      profile: { ...base.profile, ...(parsed.profile || {}) },
      stats: { ...base.stats, ...(parsed.stats || {}) },
      mixer: { ...base.mixer, ...(parsed.mixer || {}) },
      savedRooms: Array.isArray(parsed.savedRooms) ? parsed.savedRooms.slice(0, 3) : [],
    };
  } catch {
    return base;
  }
}

function saveAppData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function parseTimeToMinutes(hhmm, fallback) {
  if (typeof hhmm !== 'string' || !hhmm.includes(':')) return fallback;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
  return ((h % 24) * 60 + (m % 60) + 1440) % 1440;
}

function getCircadianPhase(wakeTime, sleepTime) {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const wakeMin = parseTimeToMinutes(wakeTime, 7 * 60);
  const sleepMin = parseTimeToMinutes(sleepTime, 23 * 60);

  const awakeWindow = (sleepMin - wakeMin + 1440) % 1440 || 960;
  const sinceWake = (nowMin - wakeMin + 1440) % 1440;

  if (sinceWake >= awakeWindow) {
    return 'Deep Night';
  }

  const ratio = sinceWake / awakeWindow;
  if (ratio < 0.34) return 'Morning Peak';
  if (ratio < 0.68) return 'Afternoon Dip';
  return 'Evening Wind-Down';
}

/**
 * Evaluates a realistic 24-hour circadian energy curve (0..1) for any minute of the day.
 * Captures morning rise, midday peak, mild afternoon dip, evening wind-down, and deep night trough.
 */
function circadianEnergyAtMinute(minuteOfDay, wakeMin, sleepMin) {
  const awakeWindow = (sleepMin - wakeMin + 1440) % 1440 || 960;
  const sleepWindow = 1440 - awakeWindow || 480;
  const sinceWake = (minuteOfDay - wakeMin + 1440) % 1440;

  if (sinceWake < awakeWindow) {
    const u = sinceWake / awakeWindow; // 0 (wake) -> 1 (sleep)
    // Primary circadian arch + gentle midday peak / afternoon dip modulation
    const primary = Math.sin(u * Math.PI);
    const biphasic = Math.sin(u * Math.PI * 2.15) * 0.16;
    return Math.max(0.14, Math.min(0.96, 0.34 + primary * 0.56 + biphasic));
  } else {
    const v = (sinceWake - awakeWindow) / sleepWindow; // 0 (sleep) -> 1 (wake)
    return 0.34 - Math.sin(v * Math.PI) * 0.24;
  }
}

function getLocalDateKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getYesterdayDateKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatQuietMinutes(totalSeconds) {
  const mins = Math.floor((totalSeconds || 0) / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

/* ==========================================================================
   Main App Bootstrap & DOM References
   ========================================================================== */

const appData = loadAppData();
const audio = new StillroomAudioEngine();
const canvas = document.getElementById('stillroom-canvas');
const visuals = new StillroomVisuals(canvas, audio);

const themeColorMeta = document.getElementById('theme-color-meta');
const roomShell = document.getElementById('room-shell');
const onboardingOverlay = document.getElementById('onboarding-overlay');
const onboardingSteps = Array.from(document.querySelectorAll('.onboarding-step'));
const onboardingPips = Array.from(document.querySelectorAll('.step-pip'));
const onboardingSkipBtn = document.getElementById('onboarding-skip');
const onboardingBeginBtn = document.getElementById('onboarding-begin');
const onboardingIntentNext = document.getElementById('onboarding-intent-next');
const onboardingCalibrateBtn = document.getElementById('onboarding-calibrate');
const intentCards = Array.from(document.querySelectorAll('.intent-card'));
const obNameInput = document.getElementById('ob-name');
const obWakeInput = document.getElementById('ob-wake');
const obSleepInput = document.getElementById('ob-sleep');
const obPhaseName = document.getElementById('ob-phase-name');
const obPhaseSummary = document.getElementById('ob-phase-summary');
const calibrationText = document.getElementById('calibration-text');
const calibrationSub = document.getElementById('calibration-sub');

// Circadian SVG elements
const svgCurvePath = document.getElementById('svg-curve-path');
const svgCurveArea = document.getElementById('svg-curve-area');
const svgWakeLine = document.getElementById('svg-wake-line');
const svgSleepLine = document.getElementById('svg-sleep-line');
const svgNowDot = document.getElementById('svg-now-dot');
const svgNowHalo = document.getElementById('svg-now-halo');

const headerContext = document.getElementById('header-context');
const centerStageEl = document.querySelector('.center-stage');
const topBarEl = document.querySelector('.top-bar');
const bottomDockEl = document.getElementById('bottom-dock');
const btnVolumeToggle = document.getElementById('btn-volume-toggle');
const volumePopover = document.getElementById('volume-popover');
const iconTopVolOn = document.getElementById('icon-top-vol-on');
const iconTopVolMuted = document.getElementById('icon-top-vol-muted');
const btnVolumeMute = document.getElementById('btn-volume-mute');
const iconVolOn = document.getElementById('icon-vol-on');
const iconVolMuted = document.getElementById('icon-vol-muted');
const btnVolumeDown = document.getElementById('btn-volume-down');
const btnVolumeUp = document.getElementById('btn-volume-up');
const quickVolumeSlider = document.getElementById('quick-volume-slider');
const quickVolumeValue = document.getElementById('quick-volume-value');
const btnDim = document.getElementById('btn-dim');
const dimWakeLayer = document.getElementById('dim-wake-layer');
const btnProfile = document.getElementById('btn-profile');

const soundArcBar = document.getElementById('sound-arc-bar');
const soundArcFill = document.getElementById('sound-arc-fill');
const arcStageButtons = Array.from(document.querySelectorAll('[data-arc-stage]'));
const activeSubSoundLabel = document.getElementById('active-subsound-label');
const btnPlayToggle = document.getElementById('btn-play-toggle');
const iconPlay = document.getElementById('icon-play');
const iconPause = document.getElementById('icon-pause');
const timerDisplay = document.getElementById('timer-display');
const sleepFadeNote = document.getElementById('sleep-fade-note');
const timerButtons = Array.from(document.querySelectorAll('.timer-btn'));
const subSoundBar = document.getElementById('subsound-bar');
const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));

const breathReadout = document.getElementById('breath-readout');
const breathPhaseLabel = document.getElementById('breath-phase-label');
const breathPhaseCount = document.getElementById('breath-phase-count');
const btnBreathSheet = document.getElementById('btn-breath-sheet');
const breathBtnLabel = document.getElementById('breath-btn-label');
const btnMixerSheet = document.getElementById('btn-mixer-sheet');
const btnRoomsSheet = document.getElementById('btn-rooms-sheet');

const sheetBackdrop = document.getElementById('sheet-backdrop');
const sheets = {
  mixer: document.getElementById('sheet-mixer'),
  breath: document.getElementById('sheet-breath'),
  rooms: document.getElementById('sheet-rooms'),
  profile: document.getElementById('sheet-profile'),
};

// Mixer elements
const mixAtmosphere = document.getElementById('mix-atmosphere');
const mixHarmonics = document.getElementById('mix-harmonics');
const mixPulse = document.getElementById('mix-pulse');
const mixMaster = document.getElementById('mix-master');
const valAtmosphere = document.getElementById('val-atmosphere');
const valHarmonics = document.getElementById('val-harmonics');
const valPulse = document.getElementById('val-pulse');
const valMaster = document.getElementById('val-master');
const chimeButtons = Array.from(document.querySelectorAll('[data-chime]'));
const btnPreviewBowl = document.getElementById('btn-preview-bowl');
const mixerCircadianNote = document.getElementById('mixer-circadian-note');
const btnArcToggle = document.getElementById('btn-arc-toggle');

// Breath elements
const breathOptions = Array.from(document.querySelectorAll('#breath-options .option-row'));
const btnHapticsToggle = document.getElementById('btn-haptics-toggle');

// Rooms Drawer elements (7-Day Programs, Pre-Rooms & Saved Rooms)
const roomsTabButtons = Array.from(document.querySelectorAll('[data-rooms-tab]'));
const roomsPanels = {
  programs: document.getElementById('rooms-panel-programs'),
  presets: document.getElementById('rooms-panel-presets'),
  saved: document.getElementById('rooms-panel-saved'),
};
const programSelectorEl = document.getElementById('program-selector');
const programTitleEl = document.getElementById('program-title');
const programDescEl = document.getElementById('program-desc');
const btnResetProgram = document.getElementById('btn-reset-program');
const programProgressFill = document.getElementById('program-progress-fill');
const programProgressLabel = document.getElementById('program-progress-label');
const programDaysList = document.getElementById('program-days-list');
const presetRoomsList = document.getElementById('preset-rooms-list');
const saveRoomForm = document.getElementById('save-room-form');
const roomNameInput = document.getElementById('room-name-input');
const btnSaveRoom = document.getElementById('btn-save-room');
const savedRoomsList = document.getElementById('saved-rooms-list');

// Profile elements
const statPhase = document.getElementById('stat-phase');
const statMinutes = document.getElementById('stat-minutes');
const statStreak = document.getElementById('stat-streak');
const profName = document.getElementById('prof-name');
const profWake = document.getElementById('prof-wake');
const profSleep = document.getElementById('prof-sleep');
const btnExportBackup = document.getElementById('btn-export-backup');
const btnImportBackup = document.getElementById('btn-import-backup');
const inputImportFile = document.getElementById('input-import-file');
const backupFeedback = document.getElementById('backup-feedback');
const btnReplayOnboarding = document.getElementById('btn-replay-onboarding');

// PWA elements
const btnTopInstall = document.getElementById('btn-top-install');
const pwaInstallBox = document.getElementById('pwa-install-box');
const btnPwaInstall = document.getElementById('btn-pwa-install');
const iosInstallGuide = document.getElementById('ios-install-guide');
const offlineNotice = document.getElementById('offline-notice');
const toastEl = document.getElementById('toast');

// Runtime state
let currentCircadianPhase = getCircadianPhase(appData.profile.wakeTime, appData.profile.sleepTime);
let remainingSeconds = appData.timerMinutes ? appData.timerMinutes * 60 : null;
let infiniteArcSeconds = 0;
const INFINITE_ARC_CYCLE_SEC = 1080; // 18-minute gentle macro-arc for infinite sessions
let lastArcStageId = 'settle';
let openSheetKey = null;
let toastTimer = null;
let idleTimer = null;
let onboardingSelectedIntent = null;
let deferredInstallPrompt = null;
let activeRoomsTab = 'programs';
let activeProgramSession = null;
let activePresetRoomId = null;
let volumePopoverOpen = false;
let volumeHideTimer = null;
let isDraggingVolume = false;
let lastNonZeroMasterPct = Math.max(20, Math.round((appData.mixer.master || 0.78) * 100));

// Breath engine runtime state
let breathStartTime = performance.now();
let lastBreathPhaseIndex = -1;

/* ==========================================================================
   5-Second Inactivity Auto-Fade Controller
   ========================================================================== */

function resetIdleTimer() {
  document.body.classList.remove('is-idle');
  clearTimeout(idleTimer);

  // Only auto-fade when inside the active room, with no drawer open and not in explicit Cinema mode
  if (!appData.onboarded || openSheetKey || document.body.classList.contains('is-dimmed')) {
    return;
  }

  idleTimer = setTimeout(() => {
    if (appData.onboarded && !openSheetKey && !document.body.classList.contains('is-dimmed')) {
      document.body.classList.add('is-idle');
    }
  }, 5000);
}

['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach((evt) => {
  window.addEventListener(evt, resetIdleTimer, { passive: true });
});

/* ==========================================================================
   Toast & Offline Status
   ========================================================================== */

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2600);
}

function updateOnlineIndicator() {
  offlineNotice.classList.toggle('is-visible', !navigator.onLine);
}

window.addEventListener('online', updateOnlineIndicator);
window.addEventListener('offline', updateOnlineIndicator);
updateOnlineIndicator();

/* ==========================================================================
   Interactive 24-Hour Circadian SVG Curve & Header Sync
   ========================================================================== */

function renderCircadianCurve(wakeTime, sleepTime) {
  if (!svgCurvePath) return;

  const wakeMin = parseTimeToMinutes(wakeTime, 7 * 60);
  const sleepMin = parseTimeToMinutes(sleepTime, 23 * 60);
  const padX = 10;
  const width = 440;
  const topY = 18;
  const bottomY = 110;
  const spanY = bottomY - topY;

  const samples = 72;
  let pathD = '';
  for (let i = 0; i <= samples; i++) {
    const frac = i / samples;
    const min = frac * 1440;
    const energy = circadianEnergyAtMinute(min, wakeMin, sleepMin);
    const x = padX + frac * width;
    const y = bottomY - energy * spanY;
    pathD += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }

  const areaD = `${pathD} L ${(padX + width).toFixed(1)} ${bottomY} L ${padX} ${bottomY} Z`;
  svgCurvePath.setAttribute('d', pathD);
  svgCurveArea.setAttribute('d', areaD);

  // Position wake & sleep subtle guide markers
  const wakeX = padX + (wakeMin / 1440) * width;
  const sleepX = padX + (sleepMin / 1440) * width;
  svgWakeLine.setAttribute('x1', wakeX.toFixed(1));
  svgWakeLine.setAttribute('x2', wakeX.toFixed(1));
  svgSleepLine.setAttribute('x1', sleepX.toFixed(1));
  svgSleepLine.setAttribute('x2', sleepX.toFixed(1));

  // Position live glowing dot at current local time
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowEnergy = circadianEnergyAtMinute(nowMin, wakeMin, sleepMin);
  const nowX = padX + (nowMin / 1440) * width;
  const nowY = bottomY - nowEnergy * spanY;

  svgNowDot.setAttribute('cx', nowX.toFixed(1));
  svgNowDot.setAttribute('cy', nowY.toFixed(1));
  svgNowHalo.setAttribute('cx', nowX.toFixed(1));
  svgNowHalo.setAttribute('cy', nowY.toFixed(1));
}

function updateHeaderContext() {
  const parts = [];
  const name = (appData.profile.name || '').trim();
  if (name) parts.push(name);
  parts.push(currentCircadianPhase);
  const quietMin = Math.floor((appData.stats.totalQuietSeconds || 0) / 60);
  if (quietMin > 0 || appData.stats.streakDays > 0) {
    parts.push(`${formatQuietMinutes(appData.stats.totalQuietSeconds)} quiet`);
    if (appData.stats.streakDays > 0) {
      parts.push(`${appData.stats.streakDays}d streak`);
    }
  }
  headerContext.textContent = parts.join(' · ');
}

function refreshCircadian() {
  currentCircadianPhase = getCircadianPhase(appData.profile.wakeTime, appData.profile.sleepTime);
  const tuning = CIRCADIAN_TUNING[currentCircadianPhase];

  audio.setCircadianPhase(currentCircadianPhase);
  updateHeaderContext();

  mixerCircadianNote.textContent = `Auto-tuned for ${currentCircadianPhase} · ${tuning.summary}`;
  statPhase.textContent = currentCircadianPhase;

  // Onboarding Step 3 curve + live phase readout
  const previewPhase = getCircadianPhase(obWakeInput.value, obSleepInput.value);
  obPhaseName.textContent = previewPhase;
  obPhaseSummary.textContent = CIRCADIAN_TUNING[previewPhase].summary;
  renderCircadianCurve(obWakeInput.value, obSleepInput.value);

  updateMediaSession();
}

/* ==========================================================================
   State & 16 Sub-Soundscape Switching + Visual / Audio Sync
   ========================================================================== */

function renderSubSoundBar(category, activeSubId) {
  if (!subSoundBar || !SOUND_CATALOG[category]) return;
  subSoundBar.innerHTML = '';

  const list = SOUND_CATALOG[category].subSounds;
  for (const sub of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'subsound-btn';
    btn.setAttribute('role', 'tab');
    const isActive = sub.id === activeSubId;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
    btn.dataset.subsound = sub.id;
    btn.title = `${sub.name} · ${sub.visual}`;
    btn.textContent = sub.name;

    btn.addEventListener('click', async () => {
      applyState(category, sub.id);
      if (audio.isInitialized && !audio.isPlaying) {
        await audio.play(1.2);
        updatePlayButtonUI();
      }
    });

    subSoundBar.appendChild(btn);
    if (isActive) {
      requestAnimationFrame(() => {
        try {
          btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        } catch {
          // Ignore scrollIntoView option errors
        }
      });
    }
  }
}

function syncVisualStageBounds(immediate = false) {
  const isDimmed = document.body.classList.contains('is-dimmed');
  if (isDimmed) {
    visuals.setStageBounds({ top: 0, bottom: window.innerHeight, fullStage: true, immediate });
    return;
  }

  const stageRect = centerStageEl?.getBoundingClientRect();
  const topRect = topBarEl?.getBoundingClientRect();
  const dockRect = bottomDockEl?.getBoundingClientRect();

  if (stageRect && stageRect.height > 80) {
    visuals.setStageBounds({
      top: stageRect.top + 6,
      bottom: stageRect.bottom - 6,
      fullStage: false,
      immediate,
    });
  } else if (topRect && dockRect && dockRect.top > topRect.bottom + 80) {
    visuals.setStageBounds({
      top: topRect.bottom + 6,
      bottom: dockRect.top - 6,
      fullStage: false,
      immediate,
    });
  }
}

window.addEventListener('resize', () => syncVisualStageBounds(false), { passive: true });
if (typeof ResizeObserver !== 'undefined') {
  const stageObserver = new ResizeObserver(() => syncVisualStageBounds(false));
  if (centerStageEl) stageObserver.observe(centerStageEl);
  if (bottomDockEl) stageObserver.observe(bottomDockEl);
}

function applyState(state, subSoundId = null, { persist = true, preserveRoomSession = false } = {}) {
  if (!STATES.includes(state)) return;

  const targetSub = resolveSubSoundForCategory(
    state,
    subSoundId,
    appData.lastSubSoundByCategory
  );

  if (!preserveRoomSession) {
    activeProgramSession = null;
    activePresetRoomId = null;
  }

  appData.activeState = state;
  appData.activeSubSound = targetSub;
  appData.lastSubSoundByCategory[state] = targetSub;

  document.documentElement.setAttribute('data-state', state);
  themeColorMeta.setAttribute('content', STATE_LABELS[state].themeColor);

  visuals.setState(state, targetSub);
  audio.setState(state, targetSub);

  const subInfo = findSubSoundInfo(targetSub);
  if (activeSubSoundLabel) {
    activeSubSoundLabel.textContent = activeProgramSession
      ? `Day ${activeProgramSession.day} · ${subInfo.name}`
      : subInfo.name;
  }

  if (state !== 'sleep' || targetSub === 'sleep_power_nap') {
    audio.setSleepFadeFactor(1.0);
  }
  if (state !== 'sleep') {
    visuals.setSleepLuminance(1.0);
    sleepFadeNote.classList.remove('is-visible');
  }

  for (const tab of modeTabs) {
    const active = tab.dataset.state === state;
    tab.classList.toggle('is-active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }

  renderSubSoundBar(state, targetSub);

  if (persist) saveAppData(appData);
  updateMediaSession();
  requestAnimationFrame(syncVisualStageBounds);
}

function updatePlayButtonUI() {
  const playing = audio.isPlaying;
  btnPlayToggle.classList.toggle('is-playing', playing);
  btnPlayToggle.setAttribute('aria-label', playing ? 'Pause soundscape' : 'Play soundscape');
  iconPlay.style.display = playing ? 'none' : 'block';
  iconPause.style.display = playing ? 'block' : 'none';
  updateMediaSession();
}

/* ==========================================================================
   Session Timer, 3-Stage Sound Arc & Sleep 2-Minute Gradual Fade
   ========================================================================== */

function getCurrentArcProgress() {
  if (appData.timerMinutes && remainingSeconds !== null) {
    const total = Math.max(1, appData.timerMinutes * 60);
    return Math.max(0, Math.min(1, (total - remainingSeconds) / total));
  }
  return (infiniteArcSeconds % INFINITE_ARC_CYCLE_SEC) / INFINITE_ARC_CYCLE_SEC;
}

function updateSoundArcUI(progress01 = getCurrentArcProgress(), { notifyTransition = false } = {}) {
  const enabled = appData.soundArcEnabled !== false;
  audio.setSoundArcEnabled(enabled);

  if (soundArcBar) {
    soundArcBar.classList.toggle('is-hidden', !enabled);
  }
  if (btnArcToggle) {
    btnArcToggle.setAttribute('aria-checked', String(enabled));
  }

  const state = audio.setSessionProgress(progress01);

  if (soundArcFill) {
    soundArcFill.style.width = `${Math.round(state.progress * 100)}%`;
  }

  for (const btn of arcStageButtons) {
    const active = btn.dataset.arcStage === state.stage;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }

  if (notifyTransition && enabled && state.stage !== lastArcStageId) {
    showToast(`Arc · ${state.stageName}`);
  }
  lastArcStageId = state.stage;
}

function jumpToArcStage(stageId) {
  const stageMeta = SOUND_ARC_STAGES.find((s) => s.id === stageId);
  if (!stageMeta) return;

  // Jump cleanly into the active zone of the requested stage
  const targetProgress =
    stageId === 'settle' ? 0.04 : stageId === 'breathe' ? 0.34 : 0.8;

  if (appData.timerMinutes) {
    const total = appData.timerMinutes * 60;
    remainingSeconds = Math.max(5, Math.round(total * (1 - targetProgress)));
    renderTimerDisplay();
  } else {
    infiniteArcSeconds = Math.round(INFINITE_ARC_CYCLE_SEC * targetProgress);
  }

  lastArcStageId = stageMeta.id;
  updateSoundArcUI(targetProgress, { notifyTransition: false });
  showToast(`${stageMeta.name} · ${stageMeta.description}`);
}

for (const btn of arcStageButtons) {
  btn.addEventListener('click', () => {
    jumpToArcStage(btn.dataset.arcStage);
  });
}

function setTimerDuration(minutesOrNull, { persist = true } = {}) {
  appData.timerMinutes = minutesOrNull;
  remainingSeconds = minutesOrNull ? minutesOrNull * 60 : null;
  infiniteArcSeconds = 0;
  lastArcStageId = 'settle';
  audio.setSleepFadeFactor(1.0);
  visuals.setSleepLuminance(1.0);
  sleepFadeNote.classList.remove('is-visible');

  for (const btn of timerButtons) {
    const val = btn.dataset.minutes;
    const active =
      (minutesOrNull === null && val === 'inf') ||
      (minutesOrNull !== null && Number(val) === minutesOrNull);
    btn.classList.toggle('is-active', active);
  }

  renderTimerDisplay();
  updateSoundArcUI(0, { notifyTransition: false });
  if (persist) saveAppData(appData);
}

function renderTimerDisplay() {
  timerDisplay.textContent = remainingSeconds === null ? '∞' : formatClock(remainingSeconds);
}

function recordQuietSecond() {
  appData.stats.totalQuietSeconds = (appData.stats.totalQuietSeconds || 0) + 1;

  const today = getLocalDateKey();
  if (appData.stats.lastActiveDate !== today) {
    if (appData.stats.lastActiveDate === getYesterdayDateKey()) {
      appData.stats.streakDays = (appData.stats.streakDays || 0) + 1;
    } else {
      appData.stats.streakDays = 1;
    }
    appData.stats.lastActiveDate = today;
  }

  if (appData.stats.totalQuietSeconds % 15 === 0) {
    saveAppData(appData);
    renderProfileStats();
    updateHeaderContext();
  }
}

async function handleSessionComplete() {
  remainingSeconds = appData.timerMinutes ? appData.timerMinutes * 60 : null;
  infiniteArcSeconds = 0;
  lastArcStageId = 'settle';
  renderTimerDisplay();
  updateSoundArcUI(0, { notifyTransition: false });
  sleepFadeNote.classList.remove('is-visible');
  visuals.setSleepLuminance(1.0);

  let completedDayToast = null;
  if (activeProgramSession) {
    markProgramDayComplete(activeProgramSession.programId, activeProgramSession.day, true);
    completedDayToast = `Day ${activeProgramSession.day} complete · ${activeProgramSession.title}`;
    activeProgramSession = null;
    const subInfo = findSubSoundInfo(appData.activeSubSound);
    if (activeSubSoundLabel) activeSubSoundLabel.textContent = subInfo.name;
  }

  if (appData.activeSubSound === 'sleep_power_nap') {
    audio.pause(1.8);
    updatePlayButtonUI();
    await audio.playSingingBowl(0.75);
    showToast(completedDayToast || 'Power Nap complete · Soft wake chime');
    return;
  }

  if (appData.activeState === 'sleep') {
    audio.pause(1.2);
    updatePlayButtonUI();
    showToast(completedDayToast || 'Sleep session complete');
    return;
  }

  if (appData.mixer.endingChime === 'bowl') {
    audio.pause(2.0);
    updatePlayButtonUI();
    await audio.playSingingBowl();
    showToast(completedDayToast || 'Session complete');
  } else {
    audio.pause(4.5);
    updatePlayButtonUI();
    showToast(completedDayToast || 'Session gently faded out');
  }
}

setInterval(() => {
  if (!audio.isPlaying) return;

  recordQuietSecond();

  if (remainingSeconds !== null) {
    remainingSeconds = Math.max(0, remainingSeconds - 1);
    renderTimerDisplay();
    updateSoundArcUI(getCurrentArcProgress(), { notifyTransition: true });

    // Sleep mode: automatic 2-minute gradual fade-out + visual luminance dimming
    // Power Nap keeps tidal waves warm until the soft singing-bowl wake chime at 00:00
    if (appData.activeState === 'sleep' && remainingSeconds <= 120 && remainingSeconds > 0) {
      const fadeFactor = remainingSeconds / 120;
      if (appData.activeSubSound === 'sleep_power_nap') {
        audio.setSleepFadeFactor(1.0);
        visuals.setSleepLuminance(0.42 + fadeFactor * 0.58);
        sleepFadeNote.textContent = 'Power Nap · Soft wake chime at 00:00';
      } else {
        audio.setSleepFadeFactor(fadeFactor);
        visuals.setSleepLuminance(0.28 + fadeFactor * 0.72);
        sleepFadeNote.textContent = 'Gradual 2-minute fade-out active';
      }
      sleepFadeNote.classList.add('is-visible');
    } else {
      visuals.setSleepLuminance(1.0);
      sleepFadeNote.classList.remove('is-visible');
    }

    if (remainingSeconds <= 0) {
      handleSessionComplete();
    }
  } else {
    infiniteArcSeconds = (infiniteArcSeconds + 1) % INFINITE_ARC_CYCLE_SEC;
    updateSoundArcUI(getCurrentArcProgress(), { notifyTransition: true });
  }
}, 1000);

setInterval(refreshCircadian, 60000);

/* ==========================================================================
   Breathwork Tunnel Sync + Tactile Haptics
   ========================================================================== */

function triggerHaptic(phaseType) {
  if (!appData.hapticsEnabled) return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    if (phaseType === 'inhale') navigator.vibrate(18);
    else if (phaseType === 'hold') navigator.vibrate([10, 45, 10]);
    else if (phaseType === 'exhale') navigator.vibrate(14);
  } catch {
    // Ignore blocked vibration calls
  }
}

function setBreathPattern(patternKey, { persist = true } = {}) {
  if (!BREATH_PATTERNS[patternKey]) return;
  appData.breathPattern = patternKey;
  breathStartTime = performance.now();
  lastBreathPhaseIndex = -1;

  for (const row of breathOptions) {
    row.classList.toggle('is-active', row.dataset.breath === patternKey);
  }

  const isOn = patternKey !== 'off';
  btnBreathSheet.classList.toggle('is-active', isOn);
  breathBtnLabel.textContent = isOn ? BREATH_PATTERNS[patternKey].label : 'Breathe';
  breathReadout.classList.toggle('is-visible', isOn && appData.onboarded);

  if (!isOn) {
    visuals.setBreathState({ active: false, scale: 1, level: 0.5, progress: 0, phaseType: 'idle' });
    audio.setExternalBreathLevel(null);
  }

  if (persist) saveAppData(appData);
}

function breathLoop(now) {
  const pattern = BREATH_PATTERNS[appData.breathPattern];
  if (pattern && pattern.phases.length > 0 && appData.onboarded) {
    const totalCycle = pattern.phases.reduce((acc, p) => acc + p.seconds, 0);
    const elapsed = ((now - breathStartTime) / 1000) % totalCycle;

    let acc = 0;
    let phaseIdx = 0;
    let phaseElapsed = 0;
    for (let i = 0; i < pattern.phases.length; i++) {
      const dur = pattern.phases[i].seconds;
      if (elapsed < acc + dur) {
        phaseIdx = i;
        phaseElapsed = elapsed - acc;
        break;
      }
      acc += dur;
    }

    const phase = pattern.phases[phaseIdx];
    const prevPhase = pattern.phases[(phaseIdx - 1 + pattern.phases.length) % pattern.phases.length];
    const progress = Math.min(1, phaseElapsed / phase.seconds);
    const smoothEase = 0.5 - 0.5 * Math.cos(progress * Math.PI);

    let level = 0;
    if (phase.type === 'inhale') {
      level = smoothEase;
    } else if (phase.type === 'exhale') {
      level = 1 - smoothEase;
    } else {
      level = prevPhase.type === 'inhale' ? 1 : 0;
    }

    const scale = 0.74 + level * 0.46;
    visuals.setBreathState({
      active: true,
      scale,
      level,
      progress,
      phaseType: phase.type,
    });
    audio.setExternalBreathLevel(level);

    if (phaseIdx !== lastBreathPhaseIndex) {
      lastBreathPhaseIndex = phaseIdx;
      breathPhaseLabel.textContent = phase.label;
      triggerHaptic(phase.type);
    }

    const secsLeft = Math.max(1, Math.ceil(phase.seconds - phaseElapsed));
    if (breathPhaseCount.textContent !== String(secsLeft)) {
      breathPhaseCount.textContent = String(secsLeft);
    }
  }

  requestAnimationFrame(breathLoop);
}
requestAnimationFrame(breathLoop);

/* ==========================================================================
   Mixer & Toggleable Auto-Hide Volume Control Sync
   ========================================================================== */

function syncVolumeControlsUI() {
  const pct = Math.max(0, Math.min(100, Math.round((appData.mixer.master ?? 0.78) * 100)));
  const isMuted = pct === 0;

  if (quickVolumeSlider) quickVolumeSlider.value = String(pct);
  if (quickVolumeValue) quickVolumeValue.textContent = `${pct}%`;

  if (iconTopVolOn) iconTopVolOn.style.display = isMuted ? 'none' : 'block';
  if (iconTopVolMuted) iconTopVolMuted.style.display = isMuted ? 'block' : 'none';
  if (iconVolOn) iconVolOn.style.display = isMuted ? 'none' : 'block';
  if (iconVolMuted) iconVolMuted.style.display = isMuted ? 'block' : 'none';

  if (btnVolumeMute) {
    btnVolumeMute.setAttribute('aria-pressed', String(isMuted));
    btnVolumeMute.setAttribute('aria-label', isMuted ? 'Unmute volume' : 'Mute volume');
  }
}

function scheduleVolumePopoverAutoHide(delayMs = 1350) {
  clearTimeout(volumeHideTimer);
  if (!volumePopoverOpen || isDraggingVolume) return;
  volumeHideTimer = setTimeout(() => {
    if (!isDraggingVolume) {
      closeVolumePopover();
    }
  }, delayMs);
}

function openVolumePopover(autoHideDelayMs = 4000) {
  if (!volumePopover || !btnVolumeToggle) return;
  volumePopoverOpen = true;
  volumePopover.classList.add('is-open');
  volumePopover.setAttribute('aria-hidden', 'false');
  btnVolumeToggle.setAttribute('aria-expanded', 'true');
  syncVolumeControlsUI();
  resetIdleTimer();
  scheduleVolumePopoverAutoHide(autoHideDelayMs);
}

function closeVolumePopover() {
  clearTimeout(volumeHideTimer);
  volumePopoverOpen = false;
  isDraggingVolume = false;
  if (volumePopover) {
    volumePopover.classList.remove('is-open');
    volumePopover.setAttribute('aria-hidden', 'true');
  }
  if (btnVolumeToggle) {
    btnVolumeToggle.setAttribute('aria-expanded', 'false');
  }
}

function setMasterVolumePct(nextPct, { scheduleHide = false } = {}) {
  const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
  if (clamped > 0) lastNonZeroMasterPct = clamped;
  appData.mixer.master = clamped / 100;
  audio.setMixer({ master: appData.mixer.master });
  syncMixerUI();
  saveAppData(appData);
  if (scheduleHide) {
    scheduleVolumePopoverAutoHide(1350);
  }
}

if (btnVolumeToggle) {
  btnVolumeToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    if (volumePopoverOpen) closeVolumePopover();
    else openVolumePopover(4000);
  });
}

if (volumePopover) {
  volumePopover.addEventListener('click', (e) => {
    e.stopPropagation();
  });
}

if (quickVolumeSlider) {
  quickVolumeSlider.addEventListener('pointerdown', () => {
    isDraggingVolume = true;
    clearTimeout(volumeHideTimer);
  });

  quickVolumeSlider.addEventListener(
    'touchstart',
    () => {
      isDraggingVolume = true;
      clearTimeout(volumeHideTimer);
    },
    { passive: true }
  );

  quickVolumeSlider.addEventListener('input', () => {
    clearTimeout(volumeHideTimer);
    setMasterVolumePct(Number(quickVolumeSlider.value), { scheduleHide: false });
  });

  const finishDrag = () => {
    if (!volumePopoverOpen) return;
    isDraggingVolume = false;
    scheduleVolumePopoverAutoHide(1250);
  };

  quickVolumeSlider.addEventListener('change', finishDrag);
  quickVolumeSlider.addEventListener('pointerup', finishDrag);
  quickVolumeSlider.addEventListener('touchend', finishDrag, { passive: true });
}

if (btnVolumeDown) {
  btnVolumeDown.addEventListener('click', () => {
    const current = Math.round((appData.mixer.master ?? 0.78) * 100);
    setMasterVolumePct(current - 10, { scheduleHide: true });
  });
}

if (btnVolumeUp) {
  btnVolumeUp.addEventListener('click', () => {
    const current = Math.round((appData.mixer.master ?? 0.78) * 100);
    setMasterVolumePct(current + 10, { scheduleHide: true });
  });
}

if (btnVolumeMute) {
  btnVolumeMute.addEventListener('click', () => {
    const current = Math.round((appData.mixer.master ?? 0.78) * 100);
    if (current > 0) {
      lastNonZeroMasterPct = current;
      setMasterVolumePct(0, { scheduleHide: true });
    } else {
      setMasterVolumePct(lastNonZeroMasterPct || 75, { scheduleHide: true });
    }
  });
}

document.addEventListener('pointerdown', (e) => {
  if (!volumePopoverOpen) return;
  const target = e.target;
  if (
    volumePopover &&
    !volumePopover.contains(target) &&
    btnVolumeToggle &&
    !btnVolumeToggle.contains(target)
  ) {
    closeVolumePopover();
  }
});

function syncMixerUI() {
  const m = appData.mixer;
  mixAtmosphere.value = Math.round(m.atmosphere * 100);
  mixHarmonics.value = Math.round(m.harmonics * 100);
  mixPulse.value = Math.round(m.pulse * 100);
  mixMaster.value = Math.round(m.master * 100);

  valAtmosphere.textContent = `${mixAtmosphere.value}%`;
  valHarmonics.textContent = `${mixHarmonics.value}%`;
  valPulse.textContent = `${mixPulse.value}%`;
  valMaster.textContent = `${mixMaster.value}%`;

  for (const btn of chimeButtons) {
    btn.classList.toggle('is-active', btn.dataset.chime === m.endingChime);
  }
  if (btnArcToggle) {
    btnArcToggle.setAttribute('aria-checked', String(appData.soundArcEnabled !== false));
  }
  syncVolumeControlsUI();
}

if (btnArcToggle) {
  btnArcToggle.addEventListener('click', () => {
    appData.soundArcEnabled = !(appData.soundArcEnabled !== false);
    updateSoundArcUI(getCurrentArcProgress(), { notifyTransition: false });
    saveAppData(appData);
    showToast(appData.soundArcEnabled ? '3-Stage Sound Arc enabled' : 'Steady mix mode');
    requestAnimationFrame(() => syncVisualStageBounds(false));
  });
}

function bindMixerSlider(inputEl, labelEl, key) {
  inputEl.addEventListener('input', () => {
    const pct = Number(inputEl.value);
    labelEl.textContent = `${pct}%`;
    if (key === 'master' && pct > 0) {
      lastNonZeroMasterPct = pct;
    }
    appData.mixer[key] = pct / 100;
    audio.setMixer({ [key]: appData.mixer[key] });
    if (key === 'master') syncVolumeControlsUI();
    saveAppData(appData);
  });
}

bindMixerSlider(mixAtmosphere, valAtmosphere, 'atmosphere');
bindMixerSlider(mixHarmonics, valHarmonics, 'harmonics');
bindMixerSlider(mixPulse, valPulse, 'pulse');
bindMixerSlider(mixMaster, valMaster, 'master');

for (const btn of chimeButtons) {
  btn.addEventListener('click', () => {
    appData.mixer.endingChime = btn.dataset.chime;
    syncMixerUI();
    saveAppData(appData);
  });
}

btnPreviewBowl.addEventListener('click', async () => {
  await audio.playSingingBowl();
});

/* ==========================================================================
   Rooms Drawer: 7-Day Programs, Curated Pre-Rooms & Saved Rooms
   ========================================================================== */

function getProgramCompletedDays(programId) {
  const arr = appData.programProgress?.[programId];
  return Array.isArray(arr) ? arr : [];
}

function markProgramDayComplete(programId, dayNum, completed) {
  if (!appData.programProgress || typeof appData.programProgress !== 'object') {
    appData.programProgress = {};
  }
  const current = new Set(getProgramCompletedDays(programId));
  if (completed) current.add(dayNum);
  else current.delete(dayNum);
  appData.programProgress[programId] = Array.from(current).sort((a, b) => a - b);
  saveAppData(appData);
  renderSevenDayPrograms();
}

function setRoomsTab(tabKey) {
  if (!roomsPanels[tabKey]) return;
  activeRoomsTab = tabKey;

  for (const btn of roomsTabButtons) {
    const active = btn.dataset.roomsTab === tabKey;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }

  for (const [key, panel] of Object.entries(roomsPanels)) {
    const active = key === tabKey;
    panel.classList.toggle('is-active', active);
    panel.hidden = !active;
  }
}

for (const btn of roomsTabButtons) {
  btn.addEventListener('click', () => {
    setRoomsTab(btn.dataset.roomsTab);
  });
}

async function launchRoomPreset(config, { programSession = null, presetId = null, toastMessage = '' } = {}) {
  activeProgramSession = programSession;
  activePresetRoomId = presetId;

  applyState(config.state, config.subSound || null, { preserveRoomSession: true });
  appData.mixer = { ...appData.mixer, ...(config.mixer || {}) };
  audio.setMixer(appData.mixer);
  syncMixerUI();
  setBreathPattern(config.breathPattern || 'off');
  setTimerDuration(config.timerMinutes ?? null);
  saveAppData(appData);

  closeSheets();
  if (!audio.isPlaying) {
    await audio.play(1.3);
    updatePlayButtonUI();
  }
  if (toastMessage) showToast(toastMessage);
}

function renderSevenDayPrograms() {
  if (!programSelectorEl || !programDaysList) return;

  const activeProg =
    SEVEN_DAY_PROGRAMS.find((p) => p.id === appData.selectedProgramId) || SEVEN_DAY_PROGRAMS[0];
  appData.selectedProgramId = activeProg.id;

  programSelectorEl.innerHTML = '';
  for (const prog of SEVEN_DAY_PROGRAMS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'program-chip';
    chip.setAttribute('role', 'tab');
    const isSel = prog.id === activeProg.id;
    chip.classList.toggle('is-active', isSel);
    chip.setAttribute('aria-selected', String(isSel));
    chip.textContent = prog.shortName;
    chip.addEventListener('click', () => {
      appData.selectedProgramId = prog.id;
      saveAppData(appData);
      renderSevenDayPrograms();
    });
    programSelectorEl.appendChild(chip);
  }

  const completedDays = getProgramCompletedDays(activeProg.id);
  const doneCount = completedDays.length;
  programTitleEl.textContent = activeProg.title;
  programDescEl.textContent = activeProg.description;
  programProgressFill.style.width = `${Math.round((doneCount / activeProg.days.length) * 100)}%`;
  programProgressLabel.textContent = `${doneCount} / ${activeProg.days.length} days`;
  btnResetProgram.style.display = doneCount > 0 ? 'inline-flex' : 'none';

  programDaysList.innerHTML = '';
  for (const item of activeProg.days) {
    const isDone = completedDays.includes(item.day);
    const isRunning =
      activeProgramSession &&
      activeProgramSession.programId === activeProg.id &&
      activeProgramSession.day === item.day;

    const card = document.createElement('div');
    card.className = 'program-day-card';
    card.classList.toggle('is-completed', isDone);
    card.classList.toggle('is-running', Boolean(isRunning));

    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'day-check-btn tabular';
    checkBtn.classList.toggle('is-done', isDone);
    checkBtn.setAttribute(
      'aria-label',
      isDone ? `Mark Day ${item.day} incomplete` : `Mark Day ${item.day} complete`
    );
    checkBtn.innerHTML = isDone
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>`
      : `0${item.day}`;
    checkBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      markProgramDayComplete(activeProg.id, item.day, !isDone);
    });

    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.className = 'program-day-launch';

    const textWrap = document.createElement('div');
    textWrap.className = 'program-day-text';

    const title = document.createElement('div');
    title.className = 'option-title';
    title.textContent = `Day ${item.day} · ${item.title}`;

    const subInfo = findSubSoundInfo(item.subSound);
    const breathLabel =
      item.breathPattern && item.breathPattern !== 'off'
        ? BREATH_PATTERNS[item.breathPattern]?.label
        : 'Ambient';
    const desc = document.createElement('div');
    desc.className = 'option-desc';
    desc.textContent = `${subInfo.name} · ${breathLabel} · ${item.timerMinutes}m`;

    textWrap.appendChild(title);
    textWrap.appendChild(desc);

    const actionLabel = document.createElement('span');
    actionLabel.className = 'program-day-action';
    actionLabel.textContent = isRunning ? 'Active' : isDone ? 'Replay' : 'Start';

    launchBtn.appendChild(textWrap);
    launchBtn.appendChild(actionLabel);
    launchBtn.addEventListener('click', () => {
      launchRoomPreset(item, {
        programSession: {
          programId: activeProg.id,
          day: item.day,
          title: item.title,
          subSound: item.subSound,
        },
        toastMessage: `Day ${item.day} · ${item.title}`,
      });
    });

    card.appendChild(checkBtn);
    card.appendChild(launchBtn);
    programDaysList.appendChild(card);
  }
}

if (btnResetProgram) {
  btnResetProgram.addEventListener('click', () => {
    if (appData.programProgress) {
      appData.programProgress[appData.selectedProgramId] = [];
      saveAppData(appData);
      renderSevenDayPrograms();
      showToast('Program progress reset');
    }
  });
}

function renderPresetRooms() {
  if (!presetRoomsList) return;
  presetRoomsList.innerHTML = '';

  for (const preset of PRESET_ROOMS) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'option-row';
    const isActive = activePresetRoomId === preset.id;
    row.classList.toggle('is-active', isActive);

    const left = document.createElement('div');
    left.className = 'program-day-text';

    const title = document.createElement('div');
    title.className = 'option-title';
    title.textContent = preset.name;

    const subInfo = findSubSoundInfo(preset.subSound);
    const breathLabel =
      preset.breathPattern && preset.breathPattern !== 'off'
        ? BREATH_PATTERNS[preset.breathPattern]?.label
        : 'Ambient';

    const desc = document.createElement('div');
    desc.className = 'option-desc';
    desc.textContent = `${subInfo.name} · ${breathLabel} · ${preset.timerMinutes}m`;

    left.appendChild(title);
    left.appendChild(desc);

    const meta = document.createElement('span');
    meta.className = 'option-meta';
    meta.textContent = isActive ? 'Active' : 'Enter';

    row.appendChild(left);
    row.appendChild(meta);
    row.addEventListener('click', () => {
      launchRoomPreset(preset, {
        presetId: preset.id,
        toastMessage: `Entered "${preset.name}"`,
      });
    });

    presetRoomsList.appendChild(row);
  }
}

function renderSavedRooms() {
  const rooms = appData.savedRooms;
  const full = rooms.length >= 3;
  btnSaveRoom.disabled = full;
  roomNameInput.disabled = full;
  roomNameInput.placeholder = full
    ? '3 of 3 rooms saved — remove one to add'
    : 'Name current room (e.g. Deep Writing)';

  savedRoomsList.innerHTML = '';

  if (rooms.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-note';
    empty.textContent = 'No saved rooms yet. Shape your mix and save up to 3 favorites.';
    savedRoomsList.appendChild(empty);
    return;
  }

  for (const room of rooms) {
    const card = document.createElement('div');
    card.className = 'saved-room-card';

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'saved-room-load';

    const title = document.createElement('div');
    title.className = 'option-title';
    title.textContent = room.name;

    const desc = document.createElement('div');
    desc.className = 'option-desc';
    const subInfo = room.subSound ? findSubSoundInfo(room.subSound) : null;
    const soundLabel = subInfo
      ? `${subInfo.name} (${STATE_LABELS[room.state]?.name || subInfo.categoryName})`
      : STATE_LABELS[room.state]?.name || 'Focus';
    const breathLabel =
      room.breathPattern && room.breathPattern !== 'off'
        ? BREATH_PATTERNS[room.breathPattern]?.label
        : 'Ambient';
    const timeLabel = room.timerMinutes ? `${room.timerMinutes}m` : '∞';
    desc.textContent = `${soundLabel} · ${breathLabel} · ${timeLabel}`;

    loadBtn.appendChild(title);
    loadBtn.appendChild(desc);
    loadBtn.addEventListener('click', () => {
      launchRoomPreset(room, {
        toastMessage: `Loaded "${room.name}"`,
      });
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'delete-room-btn';
    delBtn.setAttribute('aria-label', `Delete ${room.name}`);
    delBtn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`;
    delBtn.addEventListener('click', () => {
      appData.savedRooms = appData.savedRooms.filter((r) => r.id !== room.id);
      saveAppData(appData);
      renderSavedRooms();
      showToast('Room removed');
    });

    card.appendChild(loadBtn);
    card.appendChild(delBtn);
    savedRoomsList.appendChild(card);
  }
}

saveRoomForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (appData.savedRooms.length >= 3) return;
  const rawName = roomNameInput.value.trim();
  const subInfo = findSubSoundInfo(appData.activeSubSound);
  const name = rawName || `${subInfo.name} Mix`;

  appData.savedRooms.push({
    id: String(Date.now()),
    name,
    state: appData.activeState,
    subSound: appData.activeSubSound,
    mixer: { ...appData.mixer },
    breathPattern: appData.breathPattern,
    timerMinutes: appData.timerMinutes,
  });

  roomNameInput.value = '';
  saveAppData(appData);
  renderSavedRooms();
  showToast(`Saved "${name}"`);
});

/* ==========================================================================
   Profile, Stats & Local JSON Export / Import Backup
   ========================================================================== */

function renderProfileStats() {
  statPhase.textContent = currentCircadianPhase;
  statMinutes.textContent = formatQuietMinutes(appData.stats.totalQuietSeconds);
  statStreak.textContent = `${appData.stats.streakDays || 0}d`;

  profName.value = appData.profile.name || '';
  profWake.value = appData.profile.wakeTime || '07:00';
  profSleep.value = appData.profile.sleepTime || '23:00';
}

function handleProfileChange() {
  appData.profile.name = profName.value.trim();
  appData.profile.wakeTime = profWake.value || '07:00';
  appData.profile.sleepTime = profSleep.value || '23:00';
  saveAppData(appData);
  refreshCircadian();
}

profName.addEventListener('input', handleProfileChange);
profWake.addEventListener('change', handleProfileChange);
profSleep.addEventListener('change', handleProfileChange);

btnExportBackup.addEventListener('click', () => {
  const payload = {
    app: 'Stillroom',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: appData,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stillroom-backup-${getLocalDateKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  backupFeedback.textContent = 'Local backup downloaded.';
});

btnImportBackup.addEventListener('click', () => {
  inputImportFile.value = '';
  inputImportFile.click();
});

inputImportFile.addEventListener('change', async () => {
  const file = inputImportFile.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const incoming = parsed?.data || parsed;
    if (!incoming || typeof incoming !== 'object' || !incoming.profile) {
      throw new Error('Invalid backup format');
    }

    const base = defaultAppData();
    const restoredState = STATES.includes(incoming.activeState) ? incoming.activeState : base.activeState;
    const restoredLastMap = {
      ...base.lastSubSoundByCategory,
      ...(incoming.lastSubSoundByCategory || {}),
    };
    const restoredSub = resolveSubSoundForCategory(
      restoredState,
      incoming.activeSubSound,
      restoredLastMap
    );
    restoredLastMap[restoredState] = restoredSub;

    const restoredProgramId = SEVEN_DAY_PROGRAMS.some((p) => p.id === incoming.selectedProgramId)
      ? incoming.selectedProgramId
      : base.selectedProgramId;

    Object.assign(appData, {
      ...base,
      ...incoming,
      onboarded: true,
      activeState: restoredState,
      activeSubSound: restoredSub,
      lastSubSoundByCategory: restoredLastMap,
      selectedProgramId: restoredProgramId,
      programProgress:
        incoming.programProgress && typeof incoming.programProgress === 'object'
          ? incoming.programProgress
          : {},
      profile: { ...base.profile, ...(incoming.profile || {}) },
      stats: { ...base.stats, ...(incoming.stats || {}) },
      mixer: { ...base.mixer, ...(incoming.mixer || {}) },
      savedRooms: Array.isArray(incoming.savedRooms) ? incoming.savedRooms.slice(0, 3) : [],
    });

    saveAppData(appData);
    applyState(appData.activeState, appData.activeSubSound, { persist: false });
    audio.setMixer(appData.mixer);
    syncMixerUI();
    setBreathPattern(appData.breathPattern, { persist: false });
    setTimerDuration(appData.timerMinutes, { persist: false });
    refreshCircadian();
    renderProfileStats();
    renderSevenDayPrograms();
    renderPresetRooms();
    renderSavedRooms();

    backupFeedback.textContent = 'Local backup restored cleanly.';
    showToast('Backup imported');
  } catch {
    backupFeedback.textContent = 'Could not read that file. Choose a valid Stillroom JSON backup.';
  }
});

/* ==========================================================================
   Slide-Up Sheet Drawer Controller
   ========================================================================== */

function openSheet(key) {
  if (!sheets[key]) return;
  closeVolumePopover();
  if (openSheetKey && sheets[openSheetKey]) {
    sheets[openSheetKey].classList.remove('is-open');
  }

  if (key === 'profile') {
    backupFeedback.textContent = '';
    renderProfileStats();
  } else if (key === 'rooms') {
    setRoomsTab(activeRoomsTab);
    renderSevenDayPrograms();
    renderPresetRooms();
    renderSavedRooms();
  }

  openSheetKey = key;
  document.body.classList.remove('is-idle');
  clearTimeout(idleTimer);
  sheetBackdrop.classList.add('is-open');
  sheets[key].classList.add('is-open');
}

function closeSheets() {
  if (openSheetKey && sheets[openSheetKey]) {
    sheets[openSheetKey].classList.remove('is-open');
  }
  openSheetKey = null;
  sheetBackdrop.classList.remove('is-open');
  resetIdleTimer();
}

sheetBackdrop.addEventListener('click', closeSheets);
document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
  btn.addEventListener('click', closeSheets);
});

btnMixerSheet.addEventListener('click', () => openSheet('mixer'));
btnBreathSheet.addEventListener('click', () => openSheet('breath'));
btnRoomsSheet.addEventListener('click', () => openSheet('rooms'));
btnProfile.addEventListener('click', () => openSheet('profile'));

/* ==========================================================================
   Cinema / Dim Screen Mode
   ========================================================================== */

function setDimmed(dimmed) {
  document.body.classList.toggle('is-dimmed', dimmed);
  btnDim.setAttribute('aria-pressed', String(dimmed));
  if (dimmed) {
    closeVolumePopover();
    closeSheets();
    clearTimeout(idleTimer);
    showToast('Cinema mode · Tap anywhere to restore');
  } else {
    resetIdleTimer();
  }
  syncVisualStageBounds();
}

btnDim.addEventListener('click', (e) => {
  e.stopPropagation();
  const next = !document.body.classList.contains('is-dimmed');
  setDimmed(next);
});

dimWakeLayer.addEventListener('click', () => {
  if (document.body.classList.contains('is-dimmed')) {
    setDimmed(false);
  }
});

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA';

  if (e.key === 'Escape') {
    if (volumePopoverOpen) closeVolumePopover();
    else if (document.body.classList.contains('is-dimmed')) setDimmed(false);
    else if (openSheetKey) closeSheets();
  } else if (e.key === ' ' && appData.onboarded && !openSheetKey) {
    if (!isTyping && tag !== 'BUTTON') {
      e.preventDefault();
      btnPlayToggle.click();
    }
  } else if (appData.onboarded && !openSheetKey && !isTyping) {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      openVolumePopover(1400);
      setMasterVolumePct(Math.round((appData.mixer.master ?? 0.78) * 100) + 5, {
        scheduleHide: true,
      });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      openVolumePopover(1400);
      setMasterVolumePct(Math.round((appData.mixer.master ?? 0.78) * 100) - 5, {
        scheduleHide: true,
      });
    } else if (e.key.toLowerCase() === 'm') {
      openVolumePopover(1400);
      btnVolumeMute?.click();
    }
  }
});

/* ==========================================================================
   Room Control Event Listeners
   ========================================================================== */

btnPlayToggle.addEventListener('click', async () => {
  await audio.togglePlay();
  updatePlayButtonUI();
});

for (const tab of modeTabs) {
  tab.addEventListener('click', async () => {
    const nextState = tab.dataset.state;
    applyState(nextState);
    if (audio.isInitialized && !audio.isPlaying) {
      await audio.play(1.2);
      updatePlayButtonUI();
    }
  });
}

for (const btn of timerButtons) {
  btn.addEventListener('click', () => {
    const val = btn.dataset.minutes;
    setTimerDuration(val === 'inf' ? null : Number(val));
  });
}

for (const row of breathOptions) {
  row.addEventListener('click', () => {
    setBreathPattern(row.dataset.breath);
  });
}

btnHapticsToggle.addEventListener('click', () => {
  appData.hapticsEnabled = !appData.hapticsEnabled;
  btnHapticsToggle.setAttribute('aria-checked', String(appData.hapticsEnabled));
  if (appData.hapticsEnabled) triggerHaptic('inhale');
  saveAppData(appData);
});

/* ==========================================================================
   4-Step Visual Onboarding Flow
   ========================================================================== */

function showOnboardingStep(stepNum) {
  for (const el of onboardingSteps) {
    el.classList.toggle('is-active', Number(el.dataset.step) === stepNum);
  }
  for (const pip of onboardingPips) {
    pip.classList.toggle('is-active', Number(pip.dataset.pip) === stepNum);
  }

  onboardingSkipBtn.style.visibility = stepNum === 4 ? 'hidden' : 'visible';
  onboardingOverlay.classList.toggle('is-calibrating', stepNum === 4);

  if (stepNum === 1 || stepNum === 2) {
    visuals.setMode('blank');
  } else if (stepNum === 3) {
    visuals.setMode('blank');
    refreshCircadian();
  } else if (stepNum === 4) {
    visuals.setMode('calibrating');
  }
}

function startOnboarding() {
  closeSheets();
  setDimmed(false);
  clearTimeout(idleTimer);
  document.body.classList.remove('is-idle');

  onboardingSelectedIntent = null;
  onboardingIntentNext.disabled = true;
  intentCards.forEach((c) => {
    c.classList.remove('is-selected');
    c.setAttribute('aria-checked', 'false');
  });

  obNameInput.value = appData.profile.name || '';
  obWakeInput.value = appData.profile.wakeTime || '07:00';
  obSleepInput.value = appData.profile.sleepTime || '23:00';

  roomShell.classList.add('is-hidden');
  onboardingOverlay.classList.remove('is-hidden');
  showOnboardingStep(1);
}

function finishOnboardingToRoom() {
  appData.onboarded = true;
  saveAppData(appData);

  onboardingOverlay.classList.remove('is-calibrating');
  onboardingOverlay.classList.add('is-hidden');
  roomShell.classList.remove('is-hidden');
  syncVisualStageBounds(true);
  visuals.setMode('room');
  refreshCircadian();
  renderProfileStats();
  breathReadout.classList.toggle('is-visible', appData.breathPattern !== 'off');
  resetIdleTimer();
}

onboardingBeginBtn.addEventListener('click', () => {
  showOnboardingStep(2);
});

for (const card of intentCards) {
  card.addEventListener('click', () => {
    const intent = card.dataset.intent;
    onboardingSelectedIntent = intent;

    // Keep start selection screen completely blank black with zero visuals behind it
    visuals.setMode('blank');
    applyState(intent, SOUND_CATALOG[intent].subSounds[0].id, { persist: false });

    intentCards.forEach((c) => {
      const sel = c === card;
      c.classList.toggle('is-selected', sel);
      c.setAttribute('aria-checked', String(sel));
    });

    onboardingIntentNext.disabled = false;
  });
}

onboardingIntentNext.addEventListener('click', () => {
  if (!onboardingSelectedIntent) return;
  showOnboardingStep(3);
});

obWakeInput.addEventListener('input', refreshCircadian);
obSleepInput.addEventListener('input', refreshCircadian);

onboardingCalibrateBtn.addEventListener('click', async () => {
  appData.profile.name = obNameInput.value.trim();
  appData.profile.wakeTime = obWakeInput.value || '07:00';
  appData.profile.sleepTime = obSleepInput.value || '23:00';
  const chosen = onboardingSelectedIntent || appData.activeState || 'focus';
  const chosenSub = resolveSubSoundForCategory(
    chosen,
    appData.lastSubSoundByCategory[chosen],
    appData.lastSubSoundByCategory
  );
  appData.activeState = chosen;
  appData.activeSubSound = chosenSub;
  appData.lastSubSoundByCategory[chosen] = chosenSub;
  saveAppData(appData);

  const subInfo = findSubSoundInfo(chosenSub);
  const phase = getCircadianPhase(appData.profile.wakeTime, appData.profile.sleepTime);
  calibrationText.textContent = 'Tuning your room…';
  calibrationSub.textContent = `${STATE_LABELS[chosen].name} · ${subInfo.name} · ${phase}`;

  showOnboardingStep(4);

  // Resume Web Audio AudioContext from user gesture & fade in soundscape
  audio.setState(chosen, chosenSub);
  audio.setCircadianPhase(phase);
  audio.setMixer(appData.mixer);
  await audio.play(2.1);
  updatePlayButtonUI();

  // 2-second calibration bloom before dissolving cleanly into full-screen room
  setTimeout(() => {
    applyState(chosen, chosenSub, { persist: true });
    finishOnboardingToRoom();
  }, 2000);
});

onboardingSkipBtn.addEventListener('click', () => {
  const chosen = onboardingSelectedIntent || appData.activeState || 'focus';
  applyState(chosen, null, { persist: true });
  finishOnboardingToRoom();
});

btnReplayOnboarding.addEventListener('click', () => {
  startOnboarding();
});

/* ==========================================================================
   Media Session API (Lock-Screen Controls across 16 Sub-Soundscapes)
   ========================================================================== */

function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;

  const subInfo = findSubSoundInfo(appData.activeSubSound);
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${subInfo.name} · ${subInfo.categoryName}`,
      artist: `${subInfo.visual} · ${currentCircadianPhase}`,
      album: 'Stillroom Procedural Soundscapes',
      artwork: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
      ],
    });

    navigator.mediaSession.playbackState = audio.isPlaying ? 'playing' : 'paused';

    navigator.mediaSession.setActionHandler('play', async () => {
      await audio.play(1.1);
      updatePlayButtonUI();
    });
    navigator.mediaSession.setActionHandler('pause', () => {
      audio.pause(0.8);
      updatePlayButtonUI();
    });
    navigator.mediaSession.setActionHandler('stop', () => {
      audio.pause(0.8);
      updatePlayButtonUI();
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      const idx = ALL_SUBSOUNDS.findIndex((s) => s.id === appData.activeSubSound);
      const next = ALL_SUBSOUNDS[(idx + 1 + ALL_SUBSOUNDS.length) % ALL_SUBSOUNDS.length];
      applyState(next.category, next.id);
    });
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      const idx = ALL_SUBSOUNDS.findIndex((s) => s.id === appData.activeSubSound);
      const prev = ALL_SUBSOUNDS[(idx - 1 + ALL_SUBSOUNDS.length) % ALL_SUBSOUNDS.length];
      applyState(prev.category, prev.id);
    });
  } catch {
    // Ignore unsupported MediaSession actions
  }
}

/* ==========================================================================
   PWA Service Worker & In-App Install Prompt
   ========================================================================== */

function initPWA() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore registration errors in restricted preview frames
      });
    });
  }

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone) return;

  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);

  const triggerInstall = async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      if (outcome === 'accepted') {
        pwaInstallBox.style.display = 'none';
        btnTopInstall.style.display = 'none';
        deferredInstallPrompt = null;
        showToast('Stillroom installed');
      }
    } else if (isIOS) {
      openSheet('profile');
      iosInstallGuide.style.display = 'block';
    }
  };

  if (isIOS) {
    pwaInstallBox.style.display = 'flex';
    btnTopInstall.style.display = 'inline-flex';
    btnPwaInstall.textContent = 'How to Install';
    btnPwaInstall.addEventListener('click', () => {
      const showing = iosInstallGuide.style.display === 'block';
      iosInstallGuide.style.display = showing ? 'none' : 'block';
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    pwaInstallBox.style.display = 'flex';
    btnTopInstall.style.display = 'inline-flex';
    btnPwaInstall.textContent = 'Install App';
    iosInstallGuide.style.display = 'none';
  });

  btnPwaInstall.addEventListener('click', () => {
    if (deferredInstallPrompt) triggerInstall();
  });

  btnTopInstall.addEventListener('click', triggerInstall);

  window.addEventListener('appinstalled', () => {
    pwaInstallBox.style.display = 'none';
    btnTopInstall.style.display = 'none';
    deferredInstallPrompt = null;
  });
}

/* ==========================================================================
   Initial Hydrate & Start
   ========================================================================== */

function bootstrap() {
  audio.setMixer(appData.mixer);
  syncMixerUI();
  btnHapticsToggle.setAttribute('aria-checked', String(appData.hapticsEnabled));
  setTimerDuration(appData.timerMinutes, { persist: false });
  setBreathPattern(appData.breathPattern, { persist: false });
  applyState(appData.activeState, appData.activeSubSound, { persist: false });
  updateSoundArcUI(getCurrentArcProgress(), { notifyTransition: false });
  refreshCircadian();
  renderProfileStats();
  renderSevenDayPrograms();
  renderPresetRooms();
  renderSavedRooms();
  updatePlayButtonUI();
  initPWA();

  visuals.start();

  if (appData.onboarded) {
    onboardingOverlay.classList.add('is-hidden');
    roomShell.classList.remove('is-hidden');
    syncVisualStageBounds(true);
    visuals.setMode('room');
    breathReadout.classList.toggle('is-visible', appData.breathPattern !== 'off');
    resetIdleTimer();
  } else {
    startOnboarding();
  }
}

bootstrap();
