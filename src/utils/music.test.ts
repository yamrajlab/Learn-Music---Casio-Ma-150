import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPatternMidis,
  buildWaitCheckpoints,
  clampToMA150,
  evaluateCheckpointMatch,
  extractYouTubeVideoId,
  frequencyToMidiInfo,
  getKeyHorizontalGeometry,
  MA150_KEYS,
  MA150_MAX_MIDI,
  MA150_MIN_MIDI,
  MA150_WHITE_KEY_COUNT,
  midiToFrequency,
  midiToNoteName,
  noteNameToMidi,
  sanitizeRawNotes,
  transposeSong,
} from './music';

test('MA-150 layout has exact 49 keys (29 white, 20 black) from C2 to C6 and realistic black key seams', () => {
  assert.equal(MA150_KEYS.length, 49);
  assert.equal(MA150_WHITE_KEY_COUNT, 29);
  assert.equal(MA150_KEYS[0].midi, MA150_MIN_MIDI);
  assert.equal(MA150_KEYS[0].name, 'C2');
  assert.equal(MA150_KEYS[48].midi, MA150_MAX_MIDI);
  assert.equal(MA150_KEYS[48].name, 'C6');

  const c2 = getKeyHorizontalGeometry(36);
  const cs2 = getKeyHorizontalGeometry(37);
  const d2 = getKeyHorizontalGeometry(38);
  const seam = c2.leftFraction + c2.widthFraction;
  assert.ok(cs2.leftFraction < seam && cs2.leftFraction + cs2.widthFraction > seam);
  assert.ok(cs2.leftFraction > c2.leftFraction + c2.widthFraction * 0.5);
  assert.ok(cs2.leftFraction + cs2.widthFraction < d2.leftFraction + d2.widthFraction * 0.5);
});

test('MIDI and note name conversions round-trip cleanly', () => {
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(69), 'A4');
  assert.equal(midiToNoteName(36), 'C2');
  assert.equal(midiToNoteName(84), 'C6');
  assert.equal(noteNameToMidi('C4'), 60);
  assert.equal(noteNameToMidi('Bb3'), 58);
  assert.equal(noteNameToMidi('F#5'), 78);
  assert.equal(noteNameToMidi('invalid'), null);
});

test('frequency conversions match concert A4 tuning', () => {
  assert.ok(Math.abs(midiToFrequency(69, 440) - 440) < 0.01);
  assert.ok(Math.abs(midiToFrequency(60, 440) - 261.63) < 0.1);
  const info = frequencyToMidiInfo(440, 440);
  assert.equal(info?.midi, 69);
  assert.equal(info?.noteName, 'A4');
  assert.equal(info?.cents, 0);
});

test('clampToMA150 folds out-of-range pitches while keeping pitch class', () => {
  assert.equal(clampToMA150(24), 36); // C1 -> C2
  assert.equal(clampToMA150(96), 84); // C7 -> C6
  assert.equal(clampToMA150(64), 64); // E4 untouched
  assert.equal(clampToMA150(35) % 12, 35 % 12); // B1 -> B2
});

test('extractYouTubeVideoId parses standard, short, embed, and music links', () => {
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'dQw4w9WgXcQ'
  );
  assert.equal(
    extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=42'),
    'dQw4w9WgXcQ'
  );
  assert.equal(
    extractYouTubeVideoId('https://music.youtube.com/watch?v=abc123DEF45&feature=share'),
    'abc123DEF45'
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/shorts/xyz789ABC12'),
    'xyz789ABC12'
  );
  assert.equal(extractYouTubeVideoId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('not a url'), null);
});

test('buildPatternMidis constructs valid chords inside MA-150 range', () => {
  assert.deepEqual(buildPatternMidis(0, [0, 4, 7], 4), [60, 64, 67]); // C major
  assert.deepEqual(buildPatternMidis(9, [0, 3, 7], 3), [57, 60, 64]); // A minor
});

test('Wait Mode checkpoints support mono AUX sequential chord matching', () => {
  const notes = sanitizeRawNotes([
    { note: 'C4', beat: 0, duration: 2, hand: 'right' },
    { note: 'E4', beat: 0, duration: 2, hand: 'right' },
    { note: 'G4', beat: 0, duration: 2, hand: 'right' },
    { note: 'F4', beat: 2, duration: 1, hand: 'right' },
  ]);
  const cps = buildWaitCheckpoints(notes, 'right');
  assert.equal(cps.length, 2);
  assert.deepEqual(cps[0].midis, [60, 64, 67]);

  const collected = new Set<number>([60, 64]);
  const step = evaluateCheckpointMatch(cps[0], new Set([67]), collected, true);
  assert.equal(step.matched, true);
  assert.deepEqual(step.newlyMatchedMidis, [67]);
  assert.deepEqual(step.wrongMidis, []);

  const wrong = evaluateCheckpointMatch(cps[0], new Set([62]), new Set(), true);
  assert.equal(wrong.matched, false);
  assert.deepEqual(wrong.wrongMidis, [62]);
});

test('transposeSong keeps all notes clamped inside MA-150 range', () => {
  const song = {
    id: 't1',
    title: 'Test',
    artist: 'Tester',
    difficulty: 'Beginner' as const,
    bpm: 100,
    timeSignature: [4, 4] as [number, number],
    keySignature: 'C Major',
    description: '',
    tips: [],
    notes: sanitizeRawNotes([
      { note: 'C2', beat: 0, duration: 1, hand: 'left' },
      { note: 'C6', beat: 1, duration: 1, hand: 'right' },
    ]),
    source: 'builtin' as const,
    createdAt: 0,
  };
  const up = transposeSong(song, 5);
  assert.equal(up.notes[0].midi, 41); // F2
  assert.equal(up.notes[1].midi, 77); // C6+5=89 -> folded to F5 (77)
});
