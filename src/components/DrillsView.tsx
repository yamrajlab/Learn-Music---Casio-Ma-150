import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Play, RotateCcw, Volume2 } from 'lucide-react';
import {
  buildPatternMidis,
  CHORD_AND_SCALE_PATTERNS,
  midiToNoteName,
  NOTE_NAMES_SHARP,
} from '../utils/music';
import { pianoSynth } from '../utils/audioEngine';
import { PianoKeyboard, type TargetKeyInfo } from './PianoKeyboard';

type DrillMode = 'notes' | 'chords' | 'ear' | 'rhythm' | 'explorer';

interface DrillsViewProps {
  activeMidis: Set<number>;
  lastHitEvent: { midi: number; seq: number; source: 'mouse' | 'keyboard' | 'aux' } | null;
  onPressNote: (midi: number, source: 'mouse' | 'keyboard') => void;
  onReleaseNote: (midi: number) => void;
  octaveOffset: number;
  monoChordAssist: boolean;
}

const CHORD_DECK = [
  { label: 'C Major', midis: [60, 64, 67], hint: 'All white keys: skip one between each note (C-E-G).' },
  { label: 'A Minor', midis: [57, 60, 64], hint: 'Sad home chord in C major (A-C-E).' },
  { label: 'F Major', midis: [53, 57, 60], hint: 'Start on F beside 3 black keys (F-A-C).' },
  { label: 'G Major', midis: [55, 59, 62], hint: 'Bright dominant pull (G-B-D).' },
  { label: 'D Minor', midis: [50, 53, 57], hint: 'Warm minor triad (D-F-A).' },
  { label: 'E Minor', midis: [52, 55, 59], hint: 'Moody all-white triad (E-G-B).' },
  { label: 'G7', midis: [55, 59, 62, 65], hint: 'Add F for strong pull home to C.' },
  { label: 'D Major', midis: [50, 54, 57], hint: 'Black key in the middle: F#.' },
  { label: 'A Major', midis: [57, 61, 64], hint: 'Black key in the middle: C#.' },
];

const WHITE_SPRINT_POOL_MID = [60, 62, 64, 65, 67, 69, 71, 72];
const WHITE_SPRINT_POOL_FULL = [36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];

function randomFrom<T>(arr: T[], exclude?: T): T {
  const candidates = exclude !== undefined && arr.length > 1 ? arr.filter((x) => x !== exclude) : arr;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function DrillsView({
  activeMidis,
  lastHitEvent,
  onPressNote,
  onReleaseNote,
  octaveOffset,
  monoChordAssist,
}: DrillsViewProps) {
  const [drill, setDrill] = useState<DrillMode>('notes');
  const lastSeqRef = useRef(-1);

  // Note Sprint state
  const [sprintRunning, setSprintRunning] = useState(false);
  const [sprintWide, setSprintWide] = useState(false);
  const [sprintTarget, setSprintTarget] = useState(60);
  const [sprintScore, setSprintScore] = useState(0);
  const [sprintStreak, setSprintStreak] = useState(0);
  const [sprintTimeLeft, setSprintTimeLeft] = useState(60);
  const [sprintFeedback, setSprintFeedback] = useState('Click Start Sprint or hit the key directly.');

  // Chord Builder state
  const [chordIdx, setChordIdx] = useState(0);
  const [chordCollected, setChordCollected] = useState<Set<number>>(new Set());
  const [chordShowHint, setChordShowHint] = useState(true);
  const [chordCount, setChordCount] = useState(0);
  const [chordFeedback, setChordFeedback] = useState('Play all notes in the chord.');

  // Ear Echo state
  const [earLength, setEarLength] = useState(3);
  const [earSeq, setEarSeq] = useState<number[]>([60, 64, 67]);
  const [earStep, setEarStep] = useState(0);
  const [earReveal, setEarReveal] = useState(false);
  const [earSolved, setEarSolved] = useState(0);
  const [earFeedback, setEarFeedback] = useState('Listen to the phrase, then play it back.');

  // Rhythm Tap state
  const [rhythmBpm, setRhythmBpm] = useState(90);
  const [rhythmRunning, setRhythmRunning] = useState(false);
  const [rhythmOffsetMs, setRhythmOffsetMs] = useState<number | null>(null);
  const [rhythmGoodCount, setRhythmGoodCount] = useState(0);
  const [rhythmFeedback, setRhythmFeedback] = useState('Press Start Click and tap any piano key on each beat.');
  const lastBeatTimeRef = useRef<number>(0);

  // Chord & Scale Explorer state
  const [expRoot, setExpRoot] = useState(0); // C
  const [expPatternId, setExpPatternId] = useState('maj');

  const [wrongMidis, setWrongMidis] = useState<Set<number>>(new Set());

  const flashWrong = useCallback((midi: number) => {
    setWrongMidis(new Set([midi]));
    window.setTimeout(() => setWrongMidis(new Set()), 300);
  }, []);

  // Note Sprint timer
  useEffect(() => {
    if (!sprintRunning || drill !== 'notes') return;
    if (sprintTimeLeft <= 0) {
      setSprintRunning(false);
      setSprintFeedback(`Time! Final score: ${sprintScore} notes.`);
      return;
    }
    const id = window.setInterval(() => setSprintTimeLeft((t) => t - 1), 1000);
    return () => window.clearInterval(id);
  }, [sprintRunning, sprintTimeLeft, drill, sprintScore]);

  // Rhythm Tap metronome
  useEffect(() => {
    if (!rhythmRunning || drill !== 'rhythm') return;
    pianoSynth.unlock();
    const msPerBeat = (60 / rhythmBpm) * 1000;
    let beatCount = 0;
    const playBeat = () => {
      lastBeatTimeRef.current = performance.now();
      pianoSynth.playMetronomeClick(beatCount % 4 === 0);
      beatCount += 1;
    };
    playBeat();
    const id = window.setInterval(playBeat, msPerBeat);
    return () => window.clearInterval(id);
  }, [rhythmRunning, rhythmBpm, drill]);

  const playEarMotif = useCallback((notes: number[]) => {
    pianoSynth.unlock();
    notes.forEach((m, i) => {
      window.setTimeout(() => pianoSynth.noteOn(m, 0.72, 420), i * 480);
    });
  }, []);

  const newEarMotif = useCallback(
    (len = earLength) => {
      const pool = [60, 62, 64, 65, 67, 69, 71, 72];
      const next: number[] = [];
      for (let i = 0; i < len; i += 1) {
        next.push(randomFrom(pool, next[i - 1]));
      }
      setEarSeq(next);
      setEarStep(0);
      setEarReveal(false);
      setEarFeedback('Listen carefully, then echo the notes.');
      playEarMotif(next);
    },
    [earLength, playEarMotif]
  );

  // Process incoming note hits across active drill
  useEffect(() => {
    if (!lastHitEvent || lastHitEvent.seq === lastSeqRef.current) return;
    lastSeqRef.current = lastHitEvent.seq;
    const played = lastHitEvent.midi;

    if (drill === 'notes') {
      const pool = sprintWide ? WHITE_SPRINT_POOL_FULL : WHITE_SPRINT_POOL_MID;
      const matches = sprintWide ? played === sprintTarget : played % 12 === sprintTarget % 12;
      if (matches) {
        const nextScore = sprintScore + 1;
        const nextStreak = sprintStreak + 1;
        setSprintScore(nextScore);
        setSprintStreak(nextStreak);
        setSprintFeedback(`Hit ${midiToNoteName(played)}!`);
        setSprintTarget(randomFrom(pool, sprintTarget));
      } else {
        setSprintStreak(0);
        setSprintFeedback(`You hit ${midiToNoteName(played)} — look for ${midiToNoteName(sprintTarget)}`);
        flashWrong(played);
      }
      return;
    }

    if (drill === 'chords') {
      const target = CHORD_DECK[chordIdx];
      if (target.midis.includes(played)) {
        const nextCollected = new Set(chordCollected);
        nextCollected.add(played);
        const allDone = monoChordAssist
          ? target.midis.every((m) => nextCollected.has(m))
          : target.midis.every((m) => activeMidis.has(m) || m === played);

        if (allDone) {
          setChordCount((c) => c + 1);
          setChordCollected(new Set());
          setChordFeedback(`Nailed ${target.label}!`);
          setChordIdx((i) => (i + 1) % CHORD_DECK.length);
        } else {
          setChordCollected(nextCollected);
          setChordFeedback(`Nice! ${target.midis.length - nextCollected.size} notes left in ${target.label}.`);
        }
      } else {
        setChordFeedback(`Try notes in ${target.label}: ${target.midis.map(midiToNoteName).join(' - ')}`);
        flashWrong(played);
      }
      return;
    }

    if (drill === 'ear') {
      const expected = earSeq[earStep];
      if (played === expected) {
        if (earStep + 1 >= earSeq.length) {
          setEarSolved((s) => s + 1);
          setEarReveal(true);
          setEarFeedback(`Exact match! ${earSeq.map(midiToNoteName).join(' → ')}`);
        } else {
          setEarStep((s) => s + 1);
          setEarFeedback(`Good (${earStep + 1}/${earSeq.length})`);
        }
      } else {
        setEarFeedback(`Try listening again — note ${earStep + 1} was different.`);
        flashWrong(played);
      }
      return;
    }

    if (drill === 'rhythm' && rhythmRunning) {
      const msPerBeat = (60 / rhythmBpm) * 1000;
      const sinceLast = performance.now() - lastBeatTimeRef.current;
      const toNext = msPerBeat - sinceLast;
      const delta = sinceLast <= toNext ? sinceLast : -toNext;
      const rounded = Math.round(delta);
      setRhythmOffsetMs(rounded);
      const absMs = Math.abs(rounded);
      if (absMs <= 75) {
        setRhythmGoodCount((c) => c + 1);
        setRhythmFeedback(`Locked in (${rounded >= 0 ? `+${rounded}` : rounded} ms)`);
      } else {
        setRhythmFeedback(
          rounded > 0 ? `Slightly late (+${rounded} ms)` : `Slightly early (${rounded} ms)`
        );
      }
    }
  }, [
    lastHitEvent,
    drill,
    sprintWide,
    sprintTarget,
    sprintScore,
    sprintStreak,
    chordIdx,
    chordCollected,
    monoChordAssist,
    activeMidis,
    earSeq,
    earStep,
    rhythmRunning,
    rhythmBpm,
    flashWrong,
  ]);

  const currentChord = CHORD_DECK[chordIdx];
  const explorerPattern = useMemo(
    () => CHORD_AND_SCALE_PATTERNS.find((p) => p.id === expPatternId) ?? CHORD_AND_SCALE_PATTERNS[0],
    [expPatternId]
  );
  const explorerMidis = useMemo(
    () => buildPatternMidis(expRoot, explorerPattern.intervals, 4),
    [expRoot, explorerPattern]
  );

  // Target highlights for PianoKeyboard per drill
  const { targetKeys, highlightKeys } = useMemo(() => {
    const tMap = new Map<number, TargetKeyInfo>();
    const hSet = new Set<number>();

    if (drill === 'chords' && chordShowHint) {
      currentChord.midis.forEach((m, idx) => {
        tMap.set(m, { hand: 'right', finger: idx + 1 });
      });
    } else if (drill === 'ear' && earReveal) {
      earSeq.forEach((m) => hSet.add(m));
    } else if (drill === 'explorer') {
      explorerMidis.forEach((m) => {
        tMap.set(m, { hand: explorerPattern.category === 'chord' ? 'right' : 'left' });
      });
    }
    return { targetKeys: tMap, highlightKeys: hSet };
  }, [drill, chordShowHint, currentChord, earReveal, earSeq, explorerMidis, explorerPattern]);

  const tabs: Array<{ id: DrillMode; label: string }> = [
    { id: 'notes', label: 'Note Sprint' },
    { id: 'chords', label: 'Chord Builder' },
    { id: 'ear', label: 'Ear Echo' },
    { id: 'rhythm', label: 'Rhythm Tap' },
    { id: 'explorer', label: 'Chord & Scale Map' },
  ];

  return (
    <section className="mx-auto w-full max-w-[1260px] px-4 py-7 sm:px-6 lg:py-9">
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="mb-1 text-xs font-medium text-[#78716C]">
            Rapid-Fire Skill Labs · Casio MA-150
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#171614]">
            Speed Drills & Theory Map
          </h1>
        </div>

        {/* Drill Mode Switcher */}
        <div
          className="flex flex-wrap items-center gap-1 rounded-xl bg-[#EFECE5] p-1"
          role="tablist"
          aria-label="Speed drill modes"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={drill === t.id}
              onClick={() => setDrill(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                drill === t.id
                  ? 'bg-white text-[#171614] shadow-xs'
                  : 'text-[#57534E] hover:text-[#171614]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Drill Stage Card */}
      <div className="mb-5 rounded-xl border border-[#E4E2DC] bg-white p-6">
        {drill === 'notes' && (
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs text-[#78716C]">
                {sprintWide ? 'Full MA-150 range (exact octave C2–C6)' : 'Middle octave focus (any octave matches)'}
              </p>
              <div className="mt-2 flex items-baseline gap-4">
                <span className="font-display text-5xl font-bold tracking-tight text-[#1D4ED8]">
                  {sprintWide ? midiToNoteName(sprintTarget) : midiToNoteName(sprintTarget).replace(/\d/, '')}
                </span>
                <span className="text-sm text-[#57534E]">{sprintFeedback}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex gap-5 font-mono text-sm">
                <div>
                  <span className="block text-[11px] text-[#78716C]">Score</span>
                  <strong className="text-lg text-[#171614]">{sprintScore}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-[#78716C]">Streak</span>
                  <strong className="text-lg text-[#171614]">{sprintStreak}</strong>
                </div>
                <div>
                  <span className="block text-[11px] text-[#78716C]">Time</span>
                  <strong className="text-lg text-[#171614]">{sprintTimeLeft}s</strong>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSprintWide((w) => !w)}
                  className="rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-xs font-medium text-[#171614]"
                >
                  {sprintWide ? 'Full 49 Keys' : 'Letter Only'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSprintScore(0);
                    setSprintStreak(0);
                    setSprintTimeLeft(60);
                    setSprintRunning(true);
                    setSprintTarget(
                      randomFrom(sprintWide ? WHITE_SPRINT_POOL_FULL : WHITE_SPRINT_POOL_MID)
                    );
                    setSprintFeedback('Go! Hit the matching key.');
                  }}
                  className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                >
                  {sprintRunning ? 'Restart' : 'Start 60s Sprint'}
                </button>
              </div>
            </div>
          </div>
        )}

        {drill === 'chords' && (
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs text-[#78716C]">
                {currentChord.hint}
              </p>
              <div className="mt-2 flex flex-wrap items-baseline gap-4">
                <span className="font-display text-4xl font-bold text-[#171614]">
                  {currentChord.label}
                </span>
                <span className="text-sm text-[#57534E]">{chordFeedback}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm text-[#57534E]">
                Mastered <strong className="text-[#171614]">{chordCount}</strong>
              </span>
              <button
                type="button"
                onClick={() => pianoSynth.playChord(currentChord.midis, 900, 35)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Hear Chord
              </button>
              <button
                type="button"
                onClick={() => setChordShowHint((h) => !h)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  chordShowHint
                    ? 'border-[#171614] bg-[#171614] text-white'
                    : 'border-[#D8D4CB] bg-white text-[#57534E]'
                }`}
              >
                {chordShowHint ? 'Hide Keys' : 'Show Keys'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setChordCollected(new Set());
                  setChordIdx((i) => (i + 1) % CHORD_DECK.length);
                }}
                className="rounded-lg border border-[#D8D4CB] bg-white px-3 py-2 text-xs font-medium text-[#171614]"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {drill === 'ear' && (
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs text-[#78716C]">
                Trains your ear to map sounds straight to fingers ({earLength}-note phrase)
              </p>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex gap-1.5">
                  {earSeq.map((m, idx) => (
                    <span
                      key={idx}
                      className={`flex h-9 w-11 items-center justify-center rounded-lg border font-mono text-sm font-semibold ${
                        idx < earStep || earReveal
                          ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                          : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#78716C]'
                      }`}
                    >
                      {idx < earStep || earReveal ? midiToNoteName(m).replace(/\d/, '') : '?'}
                    </span>
                  ))}
                </div>
                <span className="text-sm text-[#57534E]">{earFeedback}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-2 font-mono text-xs text-[#57534E]">
                Solved <strong className="text-[#171614]">{earSolved}</strong>
              </span>
              <select
                value={earLength}
                onChange={(e) => {
                  const len = parseInt(e.target.value, 10);
                  setEarLength(len);
                  newEarMotif(len);
                }}
                aria-label="Ear echo phrase length"
                className="rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-2.5 py-2 text-xs text-[#171614]"
              >
                <option value={2}>2 notes</option>
                <option value={3}>3 notes</option>
                <option value={4}>4 notes</option>
                <option value={5}>5 notes</option>
              </select>
              <button
                type="button"
                onClick={() => playEarMotif(earSeq)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D4CB] bg-white px-3 py-2 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
              >
                <Play className="h-3.5 w-3.5" />
                Replay
              </button>
              <button
                type="button"
                onClick={() => newEarMotif(earLength)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                New Phrase
              </button>
            </div>
          </div>
        )}

        {drill === 'rhythm' && (
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
            <div>
              <p className="text-xs text-[#78716C]">
                Tap any piano key right on the metronome click to lock in timing
              </p>
              <div className="mt-2 flex items-baseline gap-4">
                <span className="font-mono text-4xl font-bold text-[#171614]">
                  {rhythmOffsetMs === null ? '— ms' : `${rhythmOffsetMs >= 0 ? `+${rhythmOffsetMs}` : rhythmOffsetMs} ms`}
                </span>
                <span className="text-sm text-[#57534E]">{rhythmFeedback}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs text-[#57534E]">
                <Check className="mr-1 inline h-3.5 w-3.5 text-[#047857]" />
                {rhythmGoodCount} in groove
              </span>
              <label className="flex items-center gap-2 text-xs text-[#57534E]">
                BPM
                <input
                  type="range"
                  min={60}
                  max={140}
                  value={rhythmBpm}
                  onChange={(e) => setRhythmBpm(parseInt(e.target.value, 10))}
                  className="w-24 accent-[#1D4ED8]"
                />
                <span className="w-7 font-mono text-[#171614]">{rhythmBpm}</span>
              </label>
              <button
                type="button"
                onClick={() => setRhythmRunning((r) => !r)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  rhythmRunning ? 'bg-[#B91C1C] hover:bg-[#991B1B]' : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                }`}
              >
                {rhythmRunning ? 'Stop Click' : 'Start Click'}
              </button>
            </div>
          </div>
        )}

        {drill === 'explorer' && (
          <div className="space-y-4">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#171614]">
                  {NOTE_NAMES_SHARP[expRoot]} {explorerPattern.label}
                </h2>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  {explorerPattern.description} ·{' '}
                  <span className="font-mono text-[#171614]">{explorerPattern.fingering}</span>
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => pianoSynth.playChord(explorerMidis, 1100, 0)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Play Together
                </button>
                <button
                  type="button"
                  onClick={() => pianoSynth.playChord(explorerMidis, 450, 210)}
                  className="rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3.5 py-2 text-xs font-medium text-[#171614] hover:bg-[#EFECE5]"
                >
                  Arpeggiate
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {NOTE_NAMES_SHARP.map((name, idx) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setExpRoot(idx)}
                  className={`h-8 w-9 rounded-md border font-mono text-xs font-medium transition-colors ${
                    expRoot === idx
                      ? 'border-[#171614] bg-[#171614] text-white'
                      : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#171614] hover:bg-[#EFECE5]'
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CHORD_AND_SCALE_PATTERNS.map((pat) => (
                <button
                  key={pat.id}
                  type="button"
                  onClick={() => setExpPatternId(pat.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    expPatternId === pat.id
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#D8D4CB] bg-white text-[#57534E] hover:bg-[#F7F6F2]'
                  }`}
                >
                  {pat.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Shared Interactive Casio MA-150 Keyboard */}
      <div className="piano-scroll overflow-x-auto pb-1">
        <div className="min-w-[820px]">
          <div className="rounded-t-xl border border-b-0 border-[#D8D4CB] bg-[#EFECE5] px-4 py-2 text-xs text-[#57534E]">
            Casio MA-150 · 49 keys (C2–C6) · Play on your keyboard via AUX, click keys, or type A–K
          </div>
          <PianoKeyboard
            activeMidis={activeMidis}
            targetKeys={targetKeys}
            highlightKeys={highlightKeys}
            collectedMidis={drill === 'chords' ? chordCollected : undefined}
            wrongMidis={wrongMidis}
            showNoteNames={true}
            showFingerings={drill === 'chords' && chordShowHint}
            showKeyShortcuts={false}
            octaveOffset={octaveOffset}
            onPressNote={(midi) => onPressNote(midi, 'mouse')}
            onReleaseNote={onReleaseNote}
          />
        </div>
      </div>
    </section>
  );
}
