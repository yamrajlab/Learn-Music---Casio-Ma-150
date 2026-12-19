import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import type {
  HandFilter,
  PracticeMode,
  PracticePreferences,
  Song,
} from '../types';
import {
  buildWaitCheckpoints,
  evaluateCheckpointMatch,
  getSongTotalBeats,
  midiToNoteName,
  transposeSong,
} from '../utils/music';
import { pianoSynth } from '../utils/audioEngine';
import { WaterfallCanvas } from './WaterfallCanvas';
import { PianoKeyboard, type TargetKeyInfo } from './PianoKeyboard';

interface PracticeStudioProps {
  song: Song;
  activeMidis: Set<number>;
  lastHitEvent: { midi: number; seq: number; source: 'mouse' | 'keyboard' | 'aux' } | null;
  prefs: PracticePreferences;
  onUpdatePrefs: (patch: Partial<PracticePreferences>) => void;
  onPressNote: (midi: number, source: 'mouse' | 'keyboard') => void;
  onReleaseNote: (midi: number) => void;
  onCompleteRun: (song: Song, accuracy: number, streak: number, hits: number) => void;
  onNextLesson?: () => void;
  onOpenSongs: () => void;
  onOpenAux: () => void;
  isAuxListening: boolean;
}

export function PracticeStudio({
  song,
  activeMidis,
  lastHitEvent,
  prefs,
  onUpdatePrefs,
  onPressNote,
  onReleaseNote,
  onCompleteRun,
  onNextLesson,
  onOpenSongs,
  onOpenAux,
  isAuxListening,
}: PracticeStudioProps) {
  const [mode, setMode] = useState<PracticeMode>('wait');
  const [handFilter, setHandFilter] = useState<HandFilter>('both');
  const [tempoPercent, setTempoPercent] = useState<number>(100);
  const [transpose, setTranspose] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [checkpointIdx, setCheckpointIdx] = useState<number>(0);
  const [collectedMidis, setCollectedMidis] = useState<Set<number>>(new Set());
  const [wrongMidis, setWrongMidis] = useState<Set<number>>(new Set());
  const [loopRange, setLoopRange] = useState<[number, number] | null>(null);
  const [showYoutubeSplit, setShowYoutubeSplit] = useState<boolean>(Boolean(song.youtubeId));

  // Run telemetry (real session feedback)
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [feedbackLabel, setFeedbackLabel] = useState<string>('Ready');
  const [completed, setCompleted] = useState(false);

  const effectiveSong = useMemo(() => transposeSong(song, transpose), [song, transpose]);
  const totalBeats = useMemo(() => getSongTotalBeats(effectiveSong), [effectiveSong]);
  const checkpoints = useMemo(
    () => buildWaitCheckpoints(effectiveSong.notes, handFilter),
    [effectiveSong.notes, handFilter]
  );

  // Refs for RAF loop stability
  const beatRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const lastMetroBeatRef = useRef<number>(-1);
  const demoPlayedIdsRef = useRef<Set<string>>(new Set());
  const wrongClearTimerRef = useRef<number | null>(null);
  const lastProcessedSeqRef = useRef<number>(-1);

  const resetRun = useCallback(() => {
    setIsPlaying(false);
    setIsDemoMode(false);
    setCompleted(false);
    beatRef.current = loopRange ? loopRange[0] : 0;
    setCurrentBeat(beatRef.current);
    setCheckpointIdx(0);
    setCollectedMidis(new Set());
    setWrongMidis(new Set());
    setHits(0);
    setMisses(0);
    setStreak(0);
    setBestStreak(0);
    setFeedbackLabel('Ready');
    lastMetroBeatRef.current = -1;
    demoPlayedIdsRef.current.clear();
    pianoSynth.stopAll();
  }, [loopRange]);

  // Reset when switching song or transpose or hand filter
  useEffect(() => {
    setTranspose(0);
    setLoopRange(null);
    setShowYoutubeSplit(Boolean(song.youtubeId));
    setHandFilter('both');
    setTempoPercent(100);
    setIsPlaying(false);
    setIsDemoMode(false);
    setCompleted(false);
    beatRef.current = 0;
    setCurrentBeat(0);
    setCheckpointIdx(0);
    setCollectedMidis(new Set());
    setWrongMidis(new Set());
    setHits(0);
    setMisses(0);
    setStreak(0);
    setBestStreak(0);
    setFeedbackLabel('Ready');
    lastMetroBeatRef.current = -1;
    demoPlayedIdsRef.current.clear();
    pianoSynth.stopAll();
  }, [song.id, song.youtubeId]);

  useEffect(() => {
    setCheckpointIdx(0);
    setCollectedMidis(new Set());
    beatRef.current = loopRange ? loopRange[0] : 0;
    setCurrentBeat(beatRef.current);
    demoPlayedIdsRef.current.clear();
  }, [handFilter, transpose, loopRange]);

  // Find current Wait Mode target checkpoint
  const activeCheckpoint = mode === 'wait' && !isDemoMode ? checkpoints[checkpointIdx] : undefined;

  // Target keys to light on the Casio MA-150 keyboard
  const { targetKeys, targetMidis } = useMemo(() => {
    const map = new Map<number, TargetKeyInfo>();
    const set = new Set<number>();

    if (activeCheckpoint) {
      for (const n of activeCheckpoint.notes) {
        map.set(n.midi, { hand: n.hand, finger: n.finger, label: n.lyric });
        set.add(n.midi);
      }
    } else {
      for (const n of effectiveSong.notes) {
        if (handFilter !== 'both' && n.hand !== handFilter) continue;
        if (currentBeat >= n.beat - 0.15 && currentBeat < n.beat + n.duration) {
          map.set(n.midi, { hand: n.hand, finger: n.finger, label: n.lyric });
          set.add(n.midi);
        }
      }
    }
    return { targetKeys: map, targetMidis: set };
  }, [activeCheckpoint, currentBeat, effectiveSong.notes, handFilter]);

  const finishSong = useCallback(
    (finalHits: number, finalMisses: number, finalBestStreak: number) => {
      setIsPlaying(false);
      setIsDemoMode(false);
      setCompleted(true);
      const total = Math.max(1, finalHits + finalMisses);
      const acc = Math.round((finalHits / total) * 100);
      setFeedbackLabel(`Complete · ${acc}% accuracy`);
      onCompleteRun(song, acc, finalBestStreak, finalHits);
    },
    [onCompleteRun, song]
  );

  // Continuous RAF playback for Flow Mode, Demo Mode, and smooth Wait Mode gliding between notes
  useEffect(() => {
    if (!isPlaying && !isDemoMode) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const effectiveBpm = effectiveSong.bpm * (tempoPercent / 100);
    const beatsPerSec = effectiveBpm / 60;

    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const dt = Math.min(0.08, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      let nextBeat = beatRef.current + dt * beatsPerSec;

      // In Wait Mode (non-demo), pause right at the active checkpoint beat
      if (mode === 'wait' && !isDemoMode && activeCheckpoint) {
        if (nextBeat >= activeCheckpoint.beat) {
          nextBeat = activeCheckpoint.beat;
        }
      }

      // Metronome click on beat boundary when moving
      if (prefs.metronomeEnabled && nextBeat > beatRef.current) {
        const integerBeat = Math.floor(nextBeat);
        if (integerBeat > lastMetroBeatRef.current) {
          lastMetroBeatRef.current = integerBeat;
          pianoSynth.playMetronomeClick(integerBeat % effectiveSong.timeSignature[0] === 0);
        }
      }

      // Demo Mode auto-play notes cleanly through synth
      if (isDemoMode) {
        for (const n of effectiveSong.notes) {
          if (handFilter !== 'both' && n.hand !== handFilter) continue;
          if (
            n.beat <= nextBeat &&
            n.beat >= nextBeat - 0.35 &&
            !demoPlayedIdsRef.current.has(n.id)
          ) {
            demoPlayedIdsRef.current.add(n.id);
            const durMs = Math.max(180, ((n.duration / beatsPerSec) * 1000) * 0.92);
            pianoSynth.noteOn(n.midi, n.hand === 'right' ? 0.8 : 0.55, durMs);
          }
        }
      }

      const endBound = loopRange ? loopRange[1] : totalBeats;
      if (nextBeat >= endBound + 0.5) {
        if (loopRange) {
          beatRef.current = loopRange[0];
          setCurrentBeat(loopRange[0]);
          demoPlayedIdsRef.current.clear();
          lastMetroBeatRef.current = -1;
          if (mode === 'wait') {
            const firstInLoop = checkpoints.findIndex((c) => c.beat >= loopRange[0] - 0.05);
            setCheckpointIdx(firstInLoop === -1 ? 0 : firstInLoop);
            setCollectedMidis(new Set());
          }
        } else if (isDemoMode) {
          setIsDemoMode(false);
          setIsPlaying(false);
          beatRef.current = 0;
          setCurrentBeat(0);
          demoPlayedIdsRef.current.clear();
          setFeedbackLabel('Demo finished');
          return;
        } else {
          finishSong(hits, misses, bestStreak);
          return;
        }
      } else {
        beatRef.current = nextBeat;
        setCurrentBeat(nextBeat);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    isDemoMode,
    mode,
    activeCheckpoint,
    effectiveSong,
    tempoPercent,
    handFilter,
    prefs.metronomeEnabled,
    loopRange,
    totalBeats,
    checkpoints,
    hits,
    misses,
    bestStreak,
    finishSong,
  ]);

  // Evaluate incoming hits (from mouse click, PC keyboard, or Casio MA-150 AUX cable!)
  useEffect(() => {
    if (!lastHitEvent || lastHitEvent.seq === lastProcessedSeqRef.current) return;
    lastProcessedSeqRef.current = lastHitEvent.seq;

    if (isDemoMode || completed) return;

    const playedMidi = lastHitEvent.midi;

    if (mode === 'wait' && activeCheckpoint) {
      // Allow playing right away in Wait Mode even before clicking Play!
      if (!isPlaying && checkpointIdx === 0 && Math.abs(currentBeat - activeCheckpoint.beat) <= 0.1) {
        setIsPlaying(true);
      }

      const result = evaluateCheckpointMatch(
        activeCheckpoint,
        new Set([playedMidi]),
        collectedMidis,
        prefs.monoChordAssist
      );

      if (result.newlyMatchedMidis.length > 0 || result.matched) {
        const nextCollected = new Set(collectedMidis);
        result.newlyMatchedMidis.forEach((m) => nextCollected.add(m));

        const nextHits = hits + 1;
        const nextStreak = streak + 1;
        const nextBest = Math.max(bestStreak, nextStreak);
        setHits(nextHits);
        setStreak(nextStreak);
        setBestStreak(nextBest);
        setFeedbackLabel(`Hit ${midiToNoteName(playedMidi)}`);

        if (result.matched) {
          setCollectedMidis(new Set());
          const nextIdx = checkpointIdx + 1;
          const endBound = loopRange ? loopRange[1] : totalBeats + 0.5;
          if (nextIdx >= checkpoints.length || checkpoints[nextIdx].beat >= endBound) {
            if (loopRange) {
              const restartIdx = checkpoints.findIndex((c) => c.beat >= loopRange[0] - 0.05);
              setCheckpointIdx(restartIdx === -1 ? 0 : restartIdx);
              beatRef.current = loopRange[0];
              setCurrentBeat(loopRange[0]);
            } else {
              beatRef.current = totalBeats;
              setCurrentBeat(totalBeats);
              finishSong(nextHits, misses, nextBest);
            }
          } else {
            setCheckpointIdx(nextIdx);
            // Smoothly step close if user was right at the beat
            beatRef.current = Math.max(beatRef.current, activeCheckpoint.beat);
            setCurrentBeat(beatRef.current);
          }
        } else {
          setCollectedMidis(nextCollected);
          setFeedbackLabel(
            `Good! ${activeCheckpoint.midis.length - nextCollected.size} more in chord`
          );
        }
      } else if (result.wrongMidis.length > 0) {
        setMisses((m) => m + 1);
        setStreak(0);
        setFeedbackLabel(`Try ${activeCheckpoint.midis.map(midiToNoteName).join(' + ')}`);
        setWrongMidis(new Set([playedMidi]));
        if (wrongClearTimerRef.current) window.clearTimeout(wrongClearTimerRef.current);
        wrongClearTimerRef.current = window.setTimeout(() => setWrongMidis(new Set()), 360);
      }
      return;
    }

    // Flow Mode scoring: check if played note sits within +/- 0.65 beats of an active note
    if (mode === 'flow' && isPlaying) {
      const hitWindow = 0.65;
      const hitCandidate = effectiveSong.notes.find(
        (n) =>
          (handFilter === 'both' || n.hand === handFilter) &&
          n.midi === playedMidi &&
          Math.abs(n.beat - beatRef.current) <= hitWindow
      );
      if (hitCandidate) {
        const nextHits = hits + 1;
        const nextStreak = streak + 1;
        setHits(nextHits);
        setStreak(nextStreak);
        setBestStreak((b) => Math.max(b, nextStreak));
        setFeedbackLabel(`Hit ${midiToNoteName(playedMidi)}`);
      } else {
        setMisses((m) => m + 1);
        setStreak(0);
        setFeedbackLabel(`Off note ${midiToNoteName(playedMidi)}`);
        setWrongMidis(new Set([playedMidi]));
        if (wrongClearTimerRef.current) window.clearTimeout(wrongClearTimerRef.current);
        wrongClearTimerRef.current = window.setTimeout(() => setWrongMidis(new Set()), 320);
      }
    }
  }, [
    lastHitEvent,
    mode,
    activeCheckpoint,
    collectedMidis,
    prefs.monoChordAssist,
    checkpointIdx,
    checkpoints,
    currentBeat,
    isPlaying,
    isDemoMode,
    completed,
    hits,
    misses,
    streak,
    bestStreak,
    loopRange,
    totalBeats,
    effectiveSong.notes,
    handFilter,
    finishSong,
  ]);

  const accuracy =
    hits + misses > 0 ? Math.round((hits / (hits + misses)) * 100) : 100;

  const progressPct = Math.min(100, Math.round((currentBeat / Math.max(1, totalBeats)) * 100));

  const targetHintText = activeCheckpoint
    ? activeCheckpoint.midis.map(midiToNoteName).join(' + ')
    : null;

  return (
    <section className="mx-auto w-full max-w-[1360px] px-4 py-5 sm:px-6 lg:py-6">
      {/* Compact Song Header */}
      <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-end">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[#78716C]">
            <span>{song.isLesson ? `Lesson ${song.lessonOrder}` : song.source === 'youtube' ? 'YouTube Import' : song.artist}</span>
            <span aria-hidden="true">·</span>
            <span>{song.difficulty}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{effectiveSong.keySignature}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{Math.round(effectiveSong.bpm * (tempoPercent / 100))} BPM</span>
          </div>
          <h1 className="truncate font-display text-2xl font-semibold tracking-tight text-[#171614] sm:text-[28px]">
            {song.title}
          </h1>
        </div>

        {/* Clean single-line secondary workspace actions */}
        <div className="flex flex-wrap items-center gap-2">
          {song.youtubeId && (
            <button
              type="button"
              onClick={() => setShowYoutubeSplit((v) => !v)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                showYoutubeSplit
                  ? 'border-[#171614] bg-[#171614] text-white'
                  : 'border-[#D8D4CB] bg-white text-[#171614] hover:bg-[#EFECE5]'
              }`}
            >
              <Youtube className="h-3.5 w-3.5" />
              {showYoutubeSplit ? 'Hide Video' : 'Show Video'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAux}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              isAuxListening
                ? 'border-[#047857] bg-[#ECFDF5] text-[#065F46]'
                : 'border-[#D8D4CB] bg-white text-[#171614] hover:bg-[#EFECE5]'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            {isAuxListening ? 'AUX Active' : 'AUX Setup'}
          </button>
          <button
            type="button"
            onClick={onOpenSongs}
            className="rounded-lg border border-[#D8D4CB] bg-white px-3 py-1.5 text-xs font-medium text-[#171614] whitespace-nowrap transition-colors hover:bg-[#EFECE5]"
          >
            Change Song
          </button>
        </div>
      </div>

      {/* Transport & Learning Mode Toolbar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E2DC] bg-white px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          {/* Play / Pause */}
          <button
            type="button"
            onClick={() => {
              pianoSynth.unlock();
              setCompleted(false);
              setIsDemoMode(false);
              setIsPlaying((p) => !p);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1E40AF]"
          >
            {isPlaying && !isDemoMode ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Practice
              </>
            )}
          </button>

          {/* Demo Auto-Play */}
          <button
            type="button"
            onClick={() => {
              pianoSynth.unlock();
              if (isDemoMode) {
                setIsDemoMode(false);
                setIsPlaying(false);
                pianoSynth.stopAll();
              } else {
                resetRun();
                setIsDemoMode(true);
                setIsPlaying(true);
                setFeedbackLabel('Listening to demo');
              }
            }}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              isDemoMode
                ? 'border-[#B45309] bg-[#FEF3C7] text-[#92400E]'
                : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#171614] hover:bg-[#EFECE5]'
            }`}
          >
            <Volume2 className="h-3.5 w-3.5" />
            {isDemoMode ? 'Stop Demo' : 'Hear Demo'}
          </button>

          {/* Reset */}
          <button
            type="button"
            onClick={resetRun}
            aria-label="Restart song"
            className="flex items-center justify-center rounded-lg border border-[#D8D4CB] bg-white p-2 text-[#57534E] transition-colors hover:bg-[#EFECE5] hover:text-[#171614]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 hidden h-5 w-px bg-[#E4E2DC] sm:block" aria-hidden="true" />

          {/* Wait vs Flow segmented control */}
          <div className="flex items-center rounded-lg bg-[#EFECE5] p-0.5" role="group" aria-label="Practice mode">
            {(['wait', 'flow'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  resetRun();
                }}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  mode === m
                    ? 'bg-white text-[#171614] shadow-xs'
                    : 'text-[#57534E] hover:text-[#171614]'
                }`}
              >
                {m === 'wait' ? 'Wait Mode' : 'Flow Mode'}
              </button>
            ))}
          </div>

          {/* Hand filter */}
          <div className="flex items-center rounded-lg bg-[#EFECE5] p-0.5" role="group" aria-label="Hands filter">
            {(
              [
                { id: 'right', label: 'Right' },
                { id: 'left', label: 'Left' },
                { id: 'both', label: 'Both' },
              ] as const
            ).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setHandFilter(h.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  handFilter === h.id
                    ? 'bg-white text-[#171614] shadow-xs'
                    : 'text-[#57534E] hover:text-[#171614]'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>

        {/* Speed & Display toggles */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 text-[#57534E]">
            <span className="whitespace-nowrap">Speed</span>
            <input
              type="range"
              min={50}
              max={140}
              step={5}
              value={tempoPercent}
              onChange={(e) => setTempoPercent(parseInt(e.target.value, 10))}
              className="w-20 accent-[#1D4ED8]"
              aria-label="Tempo speed percentage"
            />
            <span className="w-9 font-mono text-[#171614]">{tempoPercent}%</span>
          </label>

          <label className="flex items-center gap-1.5 text-[#57534E]">
            <span className="whitespace-nowrap">Key</span>
            <select
              value={transpose}
              onChange={(e) => setTranspose(parseInt(e.target.value, 10))}
              aria-label="Transpose semitones"
              className="rounded-md border border-[#D8D4CB] bg-[#F7F6F2] px-1.5 py-1 font-mono text-xs text-[#171614]"
            >
              {[-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((st) => (
                <option key={st} value={st}>
                  {st === 0 ? '0' : st > 0 ? `+${st}` : st}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => onUpdatePrefs({ metronomeEnabled: !prefs.metronomeEnabled })}
            className={`rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
              prefs.metronomeEnabled
                ? 'border-[#171614] bg-[#171614] text-white'
                : 'border-[#D8D4CB] bg-white text-[#57534E] hover:text-[#171614]'
            }`}
          >
            Click
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !prefs.synthAudioEnabled;
              pianoSynth.setEnabled(next);
              onUpdatePrefs({ synthAudioEnabled: next });
            }}
            aria-label={prefs.synthAudioEnabled ? 'Mute app piano sound' : 'Unmute app piano sound'}
            className="rounded-md border border-[#D8D4CB] bg-white p-1.5 text-[#57534E] hover:text-[#171614]"
          >
            {prefs.synthAudioEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Live Target & Progress Strip */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {targetHintText ? (
            <span className="font-medium text-[#171614]">
              Play next:{' '}
              <span className="font-mono font-semibold text-[#1D4ED8]">{targetHintText}</span>
            </span>
          ) : (
            <span className="text-[#57534E]">{feedbackLabel}</span>
          )}
          <span aria-hidden="true" className="text-[#D8D4CB]">·</span>
          <span className="text-[#57534E]" aria-live="polite">
            {feedbackLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-mono text-[#57534E]">
          <span>
            Hits <strong className="text-[#171614]">{hits}</strong>
          </span>
          <span>
            Streak <strong className="text-[#171614]">{streak}</strong>
          </span>
          <span>
            Accuracy <strong className="text-[#171614]">{accuracy}%</strong>
          </span>
          <span>{progressPct}%</span>
        </div>
      </div>

      {/* Optional YouTube Side-by-Side Embed */}
      {song.youtubeId && showYoutubeSplit && (
        <div className="mb-3 grid grid-cols-1 gap-4 rounded-xl border border-[#E4E2DC] bg-white p-4 lg:grid-cols-12">
          <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#171614] lg:col-span-5">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${song.youtubeId}?rel=0&modestbranding=1`}
              title={`${song.title} YouTube reference`}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
          <div className="flex flex-col justify-between space-y-3 lg:col-span-7">
            <div>
              <h2 className="font-display text-base font-semibold text-[#171614]">
                Follow along with the original recording
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                {song.description}
              </p>
              {song.tips.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-xs text-[#57534E]">
                  {song.tips.slice(0, 3).map((tip, i) => (
                    <li key={i} className="flex gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E2DC] pt-3 text-xs text-[#78716C]">
              <span>Tip: set YouTube playback speed to 0.75x when matching rhythms.</span>
              {song.youtubeUrl && (
                <a
                  href={song.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#1D4ED8] hover:underline"
                >
                  Open on YouTube
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Interactive Stage: Falling Waterfall + Exact 49-Key Casio MA-150 */}
      <div className="piano-scroll overflow-x-auto pb-1">
        <div className="min-w-[820px]">
          <WaterfallCanvas
            notes={effectiveSong.notes}
            chords={effectiveSong.chords}
            currentBeat={currentBeat}
            handFilter={handFilter}
            beatsPerBar={effectiveSong.timeSignature[0]}
            showNoteNames={prefs.showNoteNames}
            showFingerings={prefs.showFingerings}
            activeMidis={activeMidis}
            targetMidis={targetMidis}
            loopRange={loopRange}
            waitPaused={mode === 'wait' && !isDemoMode && Boolean(activeCheckpoint)}
          />
          <PianoKeyboard
            activeMidis={activeMidis}
            targetKeys={targetKeys}
            collectedMidis={collectedMidis}
            wrongMidis={wrongMidis}
            showNoteNames={prefs.showNoteNames}
            showFingerings={prefs.showFingerings}
            showKeyShortcuts={prefs.showKeyShortcuts}
            octaveOffset={prefs.octaveOffset}
            onPressNote={(midi) => onPressNote(midi, 'mouse')}
            onReleaseNote={onReleaseNote}
          />
        </div>
      </div>

      {/* Completion Banner */}
      {completed && (
        <div className="mt-4 flex flex-col items-start justify-between gap-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="font-display text-lg font-semibold text-[#065F46]">
              Finished {song.title}
            </p>
            <p className="text-sm text-[#047857]">
              {accuracy}% accuracy · Best streak {bestStreak} · {hits} notes hit
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetRun}
              className="rounded-lg border border-[#047857] bg-white px-4 py-2 text-xs font-semibold text-[#065F46] hover:bg-[#D1FAE5]"
            >
              Play Again
            </button>
            {onNextLesson && (
              <button
                type="button"
                onClick={onNextLesson}
                className="rounded-lg bg-[#047857] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065F46]"
              >
                Next Lesson
              </button>
            )}
          </div>
        </div>
      )}

      {/* Below-Keyboard Studio Deck: A-B Section Loop + Display Options + Fast-Learn Coaching */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Coaching & Tips */}
        <div className="rounded-xl border border-[#E4E2DC] bg-white p-5 lg:col-span-7">
          <h2 className="font-display text-sm font-semibold text-[#171614]">
            {song.isLesson ? 'Lesson Goal & Shortcut' : 'Fast-Learn Coaching'}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
            {song.lessonGoal || song.description}
          </p>
          {song.tips.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-xs text-[#57534E]">
              {song.tips.map((tip, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-[#78716C]">{String(i + 1).padStart(2, '0')}</span>
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          )}

          {song.sources && song.sources.length > 0 && (
            <div className="mt-4 border-t border-[#E4E2DC] pt-3">
              <p className="mb-1.5 text-[11px] font-medium text-[#78716C]">
                Reference sources used for key & chords
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                {song.sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                  >
                    {src.title || new URL(src.url).hostname}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Display, A-B Loop & PC Keyboard Controls */}
        <div className="space-y-4 rounded-xl border border-[#E4E2DC] bg-white p-5 lg:col-span-5">
          <div>
            <h2 className="mb-2 font-display text-sm font-semibold text-[#171614]">
              Keyboard Aids
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onUpdatePrefs({ showNoteNames: !prefs.showNoteNames })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  prefs.showNoteNames
                    ? 'border-[#171614] bg-[#171614] text-white'
                    : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#57534E]'
                }`}
              >
                Note Names
              </button>
              <button
                type="button"
                onClick={() => onUpdatePrefs({ showFingerings: !prefs.showFingerings })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  prefs.showFingerings
                    ? 'border-[#171614] bg-[#171614] text-white'
                    : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#57534E]'
                }`}
              >
                Fingerings (1–5)
              </button>
              <button
                type="button"
                onClick={() => onUpdatePrefs({ showKeyShortcuts: !prefs.showKeyShortcuts })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  prefs.showKeyShortcuts
                    ? 'border-[#171614] bg-[#171614] text-white'
                    : 'border-[#D8D4CB] bg-[#F7F6F2] text-[#57534E]'
                }`}
              >
                PC Key Hints
              </button>
            </div>
            <p className="mt-2 text-[11px] text-[#78716C]">
              Tip: Plug in your Casio MA-150 via AUX, click keys directly, or type{' '}
              <span className="font-mono text-[#171614]">A S D F G H J K</span> on your keyboard (
              <span className="font-mono text-[#171614]">Z / X</span> shifts octave).
            </p>
          </div>

          {song.sections && song.sections.length > 0 && (
            <div className="border-t border-[#E4E2DC] pt-3.5">
              <h3 className="mb-2 text-xs font-semibold text-[#171614]">Section Loop</h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setLoopRange(null)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    !loopRange
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#D8D4CB] bg-white text-[#57534E]'
                  }`}
                >
                  Full Song
                </button>
                {song.sections.map((sec) => {
                  const active =
                    loopRange?.[0] === sec.startBeat && loopRange?.[1] === sec.endBeat;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setLoopRange([sec.startBeat, sec.endBeat])}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                        active
                          ? 'border-[#B45309] bg-[#FEF3C7] text-[#92400E]'
                          : 'border-[#D8D4CB] bg-white text-[#57534E] hover:bg-[#F7F6F2]'
                      }`}
                    >
                      Loop: {sec.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
