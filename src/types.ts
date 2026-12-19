export type Hand = 'right' | 'left';
export type PracticeMode = 'wait' | 'flow';
export type HandFilter = 'both' | 'right' | 'left';
export type NavTab = 'practice' | 'lessons' | 'drills' | 'songs';
export type Difficulty = 'Beginner' | 'Easy' | 'Intermediate';

export interface SongNote {
  id: string;
  midi: number; // Strictly clamped to Casio MA-150: 36 (C2) to 84 (C6)
  beat: number; // Start beat (0-indexed)
  duration: number; // Length in beats
  hand: Hand;
  finger?: number; // 1 (thumb) to 5 (pinky)
  lyric?: string;
}

export interface ChordCue {
  beat: number;
  label: string; // e.g., "C", "Am", "F", "G7"
  duration: number;
}

export interface SongSection {
  id: string;
  label: string;
  startBeat: number;
  endBeat: number;
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  difficulty: Difficulty;
  bpm: number;
  timeSignature: [number, number];
  keySignature: string;
  description: string;
  tips: string[];
  notes: SongNote[];
  chords?: ChordCue[];
  sections?: SongSection[];
  youtubeId?: string;
  youtubeUrl?: string;
  thumbnailUrl?: string;
  source: 'builtin' | 'youtube' | 'custom';
  createdAt: number;
  isLesson?: boolean;
  lessonOrder?: number;
  lessonGoal?: string;
  lessonMinutes?: number;
  sources?: Array<{ url: string; title?: string }>;
}

export interface LessonProgress {
  completed: boolean;
  bestAccuracy: number;
  bestStreak: number;
  attempts: number;
  lastPracticedAt: number;
}

export interface SongStats {
  bestAccuracy: number;
  bestStreak: number;
  plays: number;
  lastPlayedAt: number;
}

export interface AuxSettings {
  deviceId: string;
  threshold: number; // RMS noise gate 0.005 - 0.12
  a4Hz: number; // Calibration default 440
  confidenceMin: number; // 0.65 - 0.95
  holdMs: number; // Note release debounce
}

export interface PracticePreferences {
  showNoteNames: boolean;
  showFingerings: boolean;
  showKeyShortcuts: boolean;
  metronomeEnabled: boolean;
  synthAudioEnabled: boolean;
  monoChordAssist: boolean; // Helpful for mono AUX cable input
  octaveOffset: number; // PC keyboard octave shift (-1, 0, +1)
}

export interface StoredProgress {
  lessonProgress: Record<string, LessonProgress>;
  songStats: Record<string, SongStats>;
  totalNotesHit: number;
  practiceMinutes: number;
  dailyStreak: number;
  lastPracticeDate: string;
  customSongs: Song[];
}

export interface DetectedPitch {
  frequency: number;
  midi: number;
  noteName: string;
  cents: number;
  confidence: number;
  rms: number;
}
