import type { AuxSettings, PracticePreferences, StoredProgress } from '../types';

const PROGRESS_KEY = 'keycraft_progress_v1';
const AUX_KEY = 'keycraft_aux_settings_v1';
const PREFS_KEY = 'keycraft_practice_prefs_v1';

export const DEFAULT_AUX_SETTINGS: AuxSettings = {
  deviceId: '',
  threshold: 0.018,
  a4Hz: 440,
  confidenceMin: 0.8,
  holdMs: 110,
};

export const DEFAULT_PREFS: PracticePreferences = {
  showNoteNames: true,
  showFingerings: true,
  showKeyShortcuts: false,
  metronomeEnabled: false,
  synthAudioEnabled: true,
  monoChordAssist: true,
  octaveOffset: 0,
};

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createEmptyProgress(): StoredProgress {
  return {
    lessonProgress: {},
    songStats: {},
    totalNotesHit: 0,
    practiceMinutes: 0,
    dailyStreak: 0,
    lastPracticeDate: '',
    customSongs: [],
  };
}

export function loadProgress(): StoredProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return createEmptyProgress();
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    return {
      ...createEmptyProgress(),
      ...parsed,
      lessonProgress: parsed.lessonProgress ?? {},
      songStats: parsed.songStats ?? {},
      customSongs: Array.isArray(parsed.customSongs) ? parsed.customSongs : [],
    };
  } catch {
    return createEmptyProgress();
  }
}

export function saveProgress(progress: StoredProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota failures
  }
}

export function touchDailyStreak(progress: StoredProgress): StoredProgress {
  const today = todayIsoDate();
  if (progress.lastPracticeDate === today) return progress;
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const nextStreak = progress.lastPracticeDate === yesterday ? progress.dailyStreak + 1 : 1;
  return {
    ...progress,
    dailyStreak: nextStreak,
    lastPracticeDate: today,
  };
}

export function loadAuxSettings(): AuxSettings {
  try {
    const raw = localStorage.getItem(AUX_KEY);
    if (!raw) return DEFAULT_AUX_SETTINGS;
    return { ...DEFAULT_AUX_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_AUX_SETTINGS;
  }
}

export function saveAuxSettings(settings: AuxSettings): void {
  try {
    localStorage.setItem(AUX_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadPreferences(): PracticePreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: PracticePreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}
