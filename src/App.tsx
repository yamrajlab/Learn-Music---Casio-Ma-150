/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuxSettings,
  NavTab,
  PracticePreferences,
  Song,
  StoredProgress,
} from './types';
import { ACCELERATED_LESSONS, BUILTIN_SONGS } from './data/library';
import { keyboardKeyToMidi } from './utils/music';
import { pianoSynth } from './utils/audioEngine';
import {
  loadAuxSettings,
  loadPreferences,
  loadProgress,
  saveAuxSettings,
  savePreferences,
  saveProgress,
  touchDailyStreak,
} from './utils/storage';
import { useAuxPitchInput } from './hooks/useAuxPitchInput';
import { PracticeStudio } from './components/PracticeStudio';
import { LessonsView } from './components/LessonsView';
import { DrillsView } from './components/DrillsView';
import { SongsView } from './components/SongsView';
import { AuxSetupDrawer } from './components/AuxSetupDrawer';

export default function App() {
  const [tab, setTab] = useState<NavTab>('practice');
  const [progress, setProgress] = useState<StoredProgress>(() => loadProgress());
  const [auxSettings, setAuxSettings] = useState<AuxSettings>(() => loadAuxSettings());
  const [prefs, setPrefs] = useState<PracticePreferences>(() => loadPreferences());
  const [activeSong, setActiveSong] = useState<Song>(() => BUILTIN_SONGS[0]);
  const [auxDrawerOpen, setAuxDrawerOpen] = useState(false);

  const [activeMidis, setActiveMidis] = useState<Set<number>>(new Set());
  const [lastHitEvent, setLastHitEvent] = useState<{
    midi: number;
    seq: number;
    source: 'mouse' | 'keyboard' | 'aux';
  } | null>(null);
  const hitSeqRef = useRef(0);
  const pressedKeysRef = useRef<Set<string>>(new Set());

  // Sync synth preference on boot
  useEffect(() => {
    pianoSynth.setEnabled(prefs.synthAudioEnabled);
  }, [prefs.synthAudioEnabled]);

  const registerNoteOn = useCallback(
    (midi: number, source: 'mouse' | 'keyboard' | 'aux') => {
      if (source !== 'aux') {
        pianoSynth.noteOn(midi, 0.78);
      }
      setActiveMidis((prev) => {
        if (prev.has(midi)) return prev;
        const next = new Set(prev);
        next.add(midi);
        return next;
      });
      hitSeqRef.current += 1;
      setLastHitEvent({ midi, seq: hitSeqRef.current, source });
    },
    []
  );

  const registerNoteOff = useCallback((midi: number, isAux = false) => {
    if (!isAux) {
      pianoSynth.noteOff(midi);
    }
    setActiveMidis((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  }, []);

  const aux = useAuxPitchInput({
    settings: auxSettings,
    onNoteOn: (midi) => registerNoteOn(midi, 'aux'),
    onNoteOff: (midi) => registerNoteOff(midi, true),
  });

  // Global PC keyboard bindings (A..L + W E T Y U O P, Z/X shifts octave)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z') {
        setPrefs((prev) => {
          const next = { ...prev, octaveOffset: Math.max(-1, prev.octaveOffset - 1) };
          savePreferences(next);
          return next;
        });
        return;
      }
      if (key === 'x') {
        setPrefs((prev) => {
          const next = { ...prev, octaveOffset: Math.min(1, prev.octaveOffset + 1) };
          savePreferences(next);
          return next;
        });
        return;
      }

      if (pressedKeysRef.current.has(key)) return;
      const midi = keyboardKeyToMidi(key, prefs.octaveOffset);
      if (midi !== null) {
        e.preventDefault();
        pressedKeysRef.current.add(key);
        registerNoteOn(midi, 'keyboard');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!pressedKeysRef.current.has(key)) return;
      pressedKeysRef.current.delete(key);
      const midi = keyboardKeyToMidi(key, prefs.octaveOffset);
      if (midi !== null) {
        registerNoteOff(midi, false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [prefs.octaveOffset, registerNoteOn, registerNoteOff]);

  const handleUpdatePrefs = useCallback((patch: Partial<PracticePreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  const handleUpdateAuxSettings = useCallback((patch: Partial<AuxSettings>) => {
    setAuxSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAuxSettings(next);
      return next;
    });
  }, []);

  const handleCompleteRun = useCallback(
    (song: Song, accuracy: number, streak: number, hits: number) => {
      setProgress((prev) => {
        const streaked = touchDailyStreak(prev);
        const now = Date.now();
        const next: StoredProgress = {
          ...streaked,
          totalNotesHit: streaked.totalNotesHit + hits,
          songStats: {
            ...streaked.songStats,
            [song.id]: {
              bestAccuracy: Math.max(streaked.songStats[song.id]?.bestAccuracy ?? 0, accuracy),
              bestStreak: Math.max(streaked.songStats[song.id]?.bestStreak ?? 0, streak),
              plays: (streaked.songStats[song.id]?.plays ?? 0) + 1,
              lastPlayedAt: now,
            },
          },
          lessonProgress: song.isLesson
            ? {
                ...streaked.lessonProgress,
                [song.id]: {
                  completed: true,
                  bestAccuracy: Math.max(
                    streaked.lessonProgress[song.id]?.bestAccuracy ?? 0,
                    accuracy
                  ),
                  bestStreak: Math.max(streaked.lessonProgress[song.id]?.bestStreak ?? 0, streak),
                  attempts: (streaked.lessonProgress[song.id]?.attempts ?? 0) + 1,
                  lastPracticedAt: now,
                },
              }
            : streaked.lessonProgress,
        };
        saveProgress(next);
        return next;
      });
    },
    []
  );

  const handleAddSong = useCallback((song: Song) => {
    setProgress((prev) => {
      const next: StoredProgress = {
        ...prev,
        customSongs: [song, ...prev.customSongs.filter((s) => s.id !== song.id)],
      };
      saveProgress(next);
      return next;
    });
  }, []);

  const handleDeleteSong = useCallback(
    (songId: string) => {
      setProgress((prev) => {
        const next: StoredProgress = {
          ...prev,
          customSongs: prev.customSongs.filter((s) => s.id !== songId),
        };
        saveProgress(next);
        return next;
      });
      if (activeSong.id === songId) {
        setActiveSong(BUILTIN_SONGS[0]);
      }
    },
    [activeSong.id]
  );

  const openSongInStudio = useCallback((song: Song) => {
    setActiveSong(song);
    setTab('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const nextLesson = activeSong.isLesson
    ? ACCELERATED_LESSONS.find((l) => l.lessonOrder === (activeSong.lessonOrder ?? 0) + 1)
    : undefined;

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'practice', label: 'Practice' },
    { id: 'lessons', label: 'Lessons' },
    { id: 'drills', label: 'Drills' },
    { id: 'songs', label: 'Songs' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#171614]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#E4E2DC] bg-[#F7F6F2]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setTab('practice')}
            className="font-display text-lg font-bold tracking-tight text-[#171614] whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
          >
            Keycraft
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav className="hidden items-center gap-7 md:flex" aria-label="Main navigation">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded ${
                    active ? 'text-[#171614]' : 'text-[#57534E] hover:text-[#171614]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute right-0 -bottom-[17px] left-0 h-[2px] bg-[#1D4ED8]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={() => setAuxDrawerOpen(true)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
              aux.isListening
                ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                : 'bg-[#171614] text-white hover:bg-[#1D4ED8]'
            }`}
          >
            {aux.isListening ? 'AUX Live' : 'Connect AUX'}
          </button>
        </div>

        {/* Compact mobile navigation row */}
        <nav
          className="flex items-center justify-around border-t border-[#E4E2DC] px-2 py-1.5 md:hidden"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active ? 'bg-white text-[#171614] shadow-xs' : 'text-[#57534E]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {tab === 'practice' && (
          <PracticeStudio
            song={activeSong}
            activeMidis={activeMidis}
            lastHitEvent={lastHitEvent}
            prefs={prefs}
            onUpdatePrefs={handleUpdatePrefs}
            onPressNote={(midi, src) => registerNoteOn(midi, src)}
            onReleaseNote={(midi) => registerNoteOff(midi, false)}
            onCompleteRun={handleCompleteRun}
            onNextLesson={nextLesson ? () => openSongInStudio(nextLesson) : undefined}
            onOpenSongs={() => setTab('songs')}
            onOpenAux={() => setAuxDrawerOpen(true)}
            isAuxListening={aux.isListening}
          />
        )}

        {tab === 'lessons' && (
          <LessonsView
            lessons={ACCELERATED_LESSONS}
            progress={progress.lessonProgress}
            onSelectLesson={openSongInStudio}
          />
        )}

        {tab === 'drills' && (
          <DrillsView
            activeMidis={activeMidis}
            lastHitEvent={lastHitEvent}
            onPressNote={(midi, src) => registerNoteOn(midi, src)}
            onReleaseNote={(midi) => registerNoteOff(midi, false)}
            octaveOffset={prefs.octaveOffset}
            monoChordAssist={prefs.monoChordAssist}
          />
        )}

        {tab === 'songs' && (
          <SongsView
            builtinSongs={BUILTIN_SONGS}
            customSongs={progress.customSongs}
            songStats={progress.songStats}
            onSelectSong={openSongInStudio}
            onAddSong={handleAddSong}
            onDeleteSong={handleDeleteSong}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E4E2DC] bg-[#F7F6F2] px-4 py-4 text-xs text-[#78716C] sm:px-6">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2">
          <span>Keycraft · Tailored for Casio MA-150 (49 keys, C2–C6)</span>
          <span className="font-mono">
            {progress.totalNotesHit} notes played · {progress.dailyStreak || 0} day streak
          </span>
        </div>
      </footer>

      {/* AUX Cable Input & Calibration Drawer */}
      <AuxSetupDrawer
        open={auxDrawerOpen}
        onClose={() => setAuxDrawerOpen(false)}
        isListening={aux.isListening}
        error={aux.error}
        devices={aux.devices}
        rmsLevel={aux.rmsLevel}
        detected={aux.detected}
        settings={auxSettings}
        monoChordAssist={prefs.monoChordAssist}
        onUpdateSettings={handleUpdateAuxSettings}
        onToggleMonoChordAssist={(val) => handleUpdatePrefs({ monoChordAssist: val })}
        onStart={aux.start}
        onStop={aux.stop}
        onRefreshDevices={aux.refreshDevices}
      />
    </div>
  );
}
