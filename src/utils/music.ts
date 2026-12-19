import type { Hand, HandFilter, Song, SongNote } from '../types';

/** Casio MA-150 exact hardware range: 49 mini-size keys, C2 (36) to C6 (84). */
export const MA150_MIN_MIDI = 36; // C2
export const MA150_MAX_MIDI = 84; // C6
export const MA150_KEY_COUNT = 49;

export const NOTE_NAMES_SHARP = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

const NOTE_NAME_TO_SEMITONE: Record<string, number> = {
  C: 0,
  'B#': 0,
  'C#': 1,
  DB: 1,
  D: 2,
  'D#': 3,
  EB: 3,
  E: 4,
  FB: 4,
  F: 5,
  'E#': 5,
  'F#': 6,
  GB: 6,
  G: 7,
  'G#': 8,
  AB: 8,
  A: 9,
  'A#': 10,
  BB: 10,
  B: 11,
  CB: 11,
};

export interface PianoKeyMeta {
  midi: number;
  name: string;
  shortName: string;
  octave: number;
  isBlack: boolean;
  whiteIndex: number; // Position among the 29 white keys (0..28)
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES_SHARP[pc]}${octave}`;
}

export function midiToShortName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  return NOTE_NAMES_SHARP[pc];
}

export function noteNameToMidi(input: string): number | null {
  const cleaned = input.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const match = /^([A-Ga-g][#b]?)(-?\d)$/.exec(cleaned);
  if (!match) return null;
  const pitchClass = match[1].toUpperCase();
  const octave = parseInt(match[2], 10);
  const semitone = NOTE_NAME_TO_SEMITONE[pitchClass];
  if (semitone === undefined || Number.isNaN(octave)) return null;
  return (octave + 1) * 12 + semitone;
}

export function midiToFrequency(midi: number, a4Hz = 440): number {
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidiInfo(
  frequency: number,
  a4Hz = 440
): { midi: number; cents: number; noteName: string } | null {
  if (!Number.isFinite(frequency) || frequency <= 0 || a4Hz <= 0) return null;
  const exactMidi = 69 + 12 * Math.log2(frequency / a4Hz);
  const midi = Math.round(exactMidi);
  const cents = Math.round((exactMidi - midi) * 100);
  return {
    midi,
    cents,
    noteName: midiToNoteName(midi),
  };
}

/**
 * Octave-folds any MIDI pitch into the Casio MA-150 range [C2=36, C6=84]
 * while preserving the exact pitch class (note letter + accidental).
 */
export function clampToMA150(midi: number): number {
  let value = Math.round(midi);
  while (value < MA150_MIN_MIDI) value += 12;
  while (value > MA150_MAX_MIDI) value -= 12;
  return value;
}

export function buildMA150Keys(): PianoKeyMeta[] {
  const keys: PianoKeyMeta[] = [];
  let whiteIndex = 0;
  for (let midi = MA150_MIN_MIDI; midi <= MA150_MAX_MIDI; midi += 1) {
    const black = isBlackKey(midi);
    const shortName = midiToShortName(midi);
    const octave = Math.floor(midi / 12) - 1;
    keys.push({
      midi,
      name: `${shortName}${octave}`,
      shortName,
      octave,
      isBlack: black,
      whiteIndex: black ? whiteIndex - 1 : whiteIndex,
    });
    if (!black) whiteIndex += 1;
  }
  return keys;
}

export const MA150_KEYS = buildMA150Keys();
export const MA150_WHITE_KEY_COUNT = MA150_KEYS.filter((k) => !k.isBlack).length; // 29

/** Normalized horizontal center (0..1) of a key on the 49-key MA-150 layout. */
export function getKeyHorizontalGeometry(midi: number): {
  leftFraction: number;
  widthFraction: number;
  isBlack: boolean;
} {
  const whiteW = 1 / MA150_WHITE_KEY_COUNT;
  const blackW = whiteW * 0.62;
  const key = MA150_KEYS.find((k) => k.midi === midi);
  if (!key) {
    return { leftFraction: 0, widthFraction: whiteW, isBlack: false };
  }
  if (!key.isBlack) {
    return {
      leftFraction: key.whiteIndex * whiteW,
      widthFraction: whiteW,
      isBlack: false,
    };
  }
  // Realistic piano black-key positioning straddling the seam (whiteIndex + 1)
  // between adjacent white keys within groups of 2 and 3.
  const pc = ((midi % 12) + 12) % 12;
  const offsetMap: Record<number, number> = {
    1: 0.94, // C# slightly left of C/D seam
    3: 1.06, // D# slightly right of D/E seam
    6: 0.92, // F# slightly left of F/G seam
    8: 1.0,  // G# centered on G/A seam
    10: 1.08, // A# slightly right of A/B seam
  };
  const offset = offsetMap[pc] ?? 1.0;
  return {
    leftFraction: (key.whiteIndex + offset) * whiteW - blackW / 2,
    widthFraction: blackW,
    isBlack: true,
  };
}

/** PC keyboard mapping: two rows covering C4..E5 (shifted by octaveOffset). */
const BASE_KEY_BINDINGS: Record<string, number> = {
  // Lower white keys C4..E5
  a: 60, // C4
  s: 62, // D4
  d: 64, // E4
  f: 65, // F4
  g: 67, // G4
  h: 69, // A4
  j: 71, // B4
  k: 72, // C5
  l: 74, // D5
  ';': 76, // E5
  "'": 77, // F5
  // Upper black keys C#4..D#5
  w: 61, // C#4
  e: 63, // D#4
  t: 66, // F#4
  y: 68, // G#4
  u: 70, // A#4
  o: 73, // C#5
  p: 75, // D#5
};

export function keyboardKeyToMidi(key: string, octaveOffset = 0): number | null {
  const normalized = key.toLowerCase();
  const base = BASE_KEY_BINDINGS[normalized];
  if (base === undefined) return null;
  const shifted = base + octaveOffset * 12;
  if (shifted < MA150_MIN_MIDI || shifted > MA150_MAX_MIDI) return null;
  return shifted;
}

export function midiToKeyboardHint(midi: number, octaveOffset = 0): string | null {
  const target = midi - octaveOffset * 12;
  for (const [k, m] of Object.entries(BASE_KEY_BINDINGS)) {
    if (m === target) return k.toUpperCase();
  }
  return null;
}

export interface PatternFormula {
  id: string;
  label: string;
  category: 'chord' | 'scale';
  intervals: number[];
  description: string;
  fingering: string;
}

export const CHORD_AND_SCALE_PATTERNS: PatternFormula[] = [
  {
    id: 'maj',
    label: 'Major Triad',
    category: 'chord',
    intervals: [0, 4, 7],
    description: 'Bright, stable home sound. Root + 4 semitones + 3 semitones.',
    fingering: 'RH 1-3-5 · LH 5-3-1',
  },
  {
    id: 'min',
    label: 'Minor Triad',
    category: 'chord',
    intervals: [0, 3, 7],
    description: 'Warm, reflective mood. Lower the middle note of a major triad by one key.',
    fingering: 'RH 1-3-5 · LH 5-3-1',
  },
  {
    id: 'dom7',
    label: 'Dominant 7th',
    category: 'chord',
    intervals: [0, 4, 7, 10],
    description: 'Pulls strongly back to home chord. Essential for blues, pop, and jazz.',
    fingering: 'RH 1-2-3-5',
  },
  {
    id: 'maj7',
    label: 'Major 7th',
    category: 'chord',
    intervals: [0, 4, 7, 11],
    description: 'Dreamy, lush ballad color used across lo-fi and modern pop.',
    fingering: 'RH 1-2-3-5',
  },
  {
    id: 'sus4',
    label: 'Sus4',
    category: 'chord',
    intervals: [0, 5, 7],
    description: 'Open tension that loves resolving down one key to a Major triad.',
    fingering: 'RH 1-4-5',
  },
  {
    id: 'major_scale',
    label: 'Major Scale',
    category: 'scale',
    intervals: [0, 2, 4, 5, 7, 9, 11, 12],
    description: 'Pattern: W-W-H-W-W-W-H. Foundation of melodies and chord building.',
    fingering: 'RH 1-2-3-1-2-3-4-5',
  },
  {
    id: 'minor_scale',
    label: 'Natural Minor',
    category: 'scale',
    intervals: [0, 2, 3, 5, 7, 8, 10, 12],
    description: 'Pattern: W-H-W-W-H-W-W. Shares all notes with its relative major.',
    fingering: 'RH 1-2-3-1-2-3-4-5',
  },
  {
    id: 'pentatonic',
    label: 'Major Pentatonic',
    category: 'scale',
    intervals: [0, 2, 4, 7, 9, 12],
    description: 'Five-note scale where almost any note sounds musical for improvising.',
    fingering: 'RH 1-2-3-1-2-3',
  },
  {
    id: 'blues',
    label: 'Minor Blues',
    category: 'scale',
    intervals: [0, 3, 5, 6, 7, 10, 12],
    description: 'Instant soulful riff vocabulary with the expressive flat-5 blue note.',
    fingering: 'RH 1-2-3-4-1-3-5',
  },
];

export function buildPatternMidis(rootSemitone: number, intervals: number[], octave = 4): number[] {
  const base = (octave + 1) * 12 + (((rootSemitone % 12) + 12) % 12);
  return intervals.map((step) => clampToMA150(base + step));
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Bare 11-character ID is not treated as a URL unless formatted like YouTube
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProtocol);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;

      const pathParts = url.pathname.split('/').filter(Boolean);
      const markerIndex = pathParts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (markerIndex !== -1 && pathParts[markerIndex + 1]) {
        const id = pathParts[markerIndex + 1];
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function getSongTotalBeats(song: Song): number {
  if (!song.notes.length) return 4;
  return song.notes.reduce((max, note) => Math.max(max, note.beat + note.duration), 0);
}

export function filterNotesByHand(notes: SongNote[], filter: HandFilter): SongNote[] {
  if (filter === 'both') return notes;
  return notes.filter((n) => n.hand === filter);
}

export function transposeSong(song: Song, semitones: number): Song {
  if (semitones === 0) return song;
  return {
    ...song,
    notes: song.notes.map((note) => ({
      ...note,
      midi: clampToMA150(note.midi + semitones),
    })),
    keySignature: `${song.keySignature} (${semitones > 0 ? `+${semitones}` : semitones} st)`,
  };
}

/**
 * Groups simultaneous notes (within beatTolerance) into sequential step checkpoints
 * for Wait Mode so the learner plays each note/chord cleanly before advancing.
 */
export interface BeatCheckpoint {
  beat: number;
  notes: SongNote[];
  pitchClasses: number[];
  midis: number[];
}

export function buildWaitCheckpoints(
  notes: SongNote[],
  handFilter: HandFilter,
  beatTolerance = 0.08
): BeatCheckpoint[] {
  const filtered = filterNotesByHand(notes, handFilter)
    .slice()
    .sort((a, b) => a.beat - b.beat || a.midi - b.midi);

  const checkpoints: BeatCheckpoint[] = [];
  for (const note of filtered) {
    const last = checkpoints[checkpoints.length - 1];
    if (last && Math.abs(note.beat - last.beat) <= beatTolerance) {
      last.notes.push(note);
      if (!last.midis.includes(note.midi)) last.midis.push(note.midi);
      const pc = ((note.midi % 12) + 12) % 12;
      if (!last.pitchClasses.includes(pc)) last.pitchClasses.push(pc);
    } else {
      checkpoints.push({
        beat: note.beat,
        notes: [note],
        midis: [note.midi],
        pitchClasses: [((note.midi % 12) + 12) % 12],
      });
    }
  }
  return checkpoints;
}

export function evaluateCheckpointMatch(
  checkpoint: BeatCheckpoint,
  activeMidis: Set<number>,
  collectedMidis: Set<number>,
  monoChordAssist: boolean
): {
  matched: boolean;
  newlyMatchedMidis: number[];
  wrongMidis: number[];
} {
  const newlyMatchedMidis: number[] = [];
  const wrongMidis: number[] = [];

  for (const played of activeMidis) {
    if (checkpoint.midis.includes(played)) {
      if (!collectedMidis.has(played)) {
        newlyMatchedMidis.push(played);
      }
    } else {
      wrongMidis.push(played);
    }
  }

  const effectiveSet = monoChordAssist
    ? new Set<number>([...collectedMidis, ...newlyMatchedMidis])
    : activeMidis;

  const matched = checkpoint.midis.every((req) => effectiveSet.has(req));
  return { matched, newlyMatchedMidis, wrongMidis };
}

export function sanitizeRawNotes(
  rawNotes: Array<{
    midi?: number;
    note?: string;
    beat?: number;
    duration?: number;
    hand?: string;
    finger?: number;
    lyric?: string;
  }>,
  prefix = 'n'
): SongNote[] {
  const cleaned: SongNote[] = [];
  for (let i = 0; i < rawNotes.length; i += 1) {
    const item = rawNotes[i];
    let midi: number | null = null;
    if (typeof item.note === 'string') {
      midi = noteNameToMidi(item.note);
    }
    if (midi === null && typeof item.midi === 'number' && Number.isFinite(item.midi)) {
      midi = Math.round(item.midi);
    }
    if (midi === null) continue;

    const beat =
      typeof item.beat === 'number' && Number.isFinite(item.beat) && item.beat >= 0
        ? Math.round(item.beat * 4) / 4
        : i;
    const duration =
      typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0
        ? Math.min(8, Math.max(0.25, Math.round(item.duration * 4) / 4))
        : 1;
    const hand: Hand = item.hand === 'left' || (item.hand !== 'right' && midi < 58) ? 'left' : 'right';
    const finger =
      typeof item.finger === 'number' && item.finger >= 1 && item.finger <= 5
        ? Math.round(item.finger)
        : undefined;

    cleaned.push({
      id: `${prefix}-${i}`,
      midi: clampToMA150(midi),
      beat,
      duration,
      hand,
      finger,
      lyric: typeof item.lyric === 'string' && item.lyric.trim() ? item.lyric.trim().slice(0, 20) : undefined,
    });
  }

  return cleaned.sort((a, b) => a.beat - b.beat || a.midi - b.midi);
}

export function formatDuration(totalBeats: number, bpm: number): string {
  const safeBpm = Math.max(30, bpm);
  const seconds = Math.round((totalBeats / safeBpm) * 60);
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
