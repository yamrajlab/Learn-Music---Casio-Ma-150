import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
  Youtube,
} from 'lucide-react';
import type { Difficulty, Song, SongStats } from '../types';
import {
  extractYouTubeVideoId,
  formatDuration,
  getSongTotalBeats,
  sanitizeRawNotes,
} from '../utils/music';

interface SongsViewProps {
  builtinSongs: Song[];
  customSongs: Song[];
  songStats: Record<string, SongStats>;
  onSelectSong: (song: Song) => void;
  onAddSong: (song: Song) => void;
  onDeleteSong: (songId: string) => void;
}

export function SongsView({
  builtinSongs,
  customSongs,
  songStats,
  onSelectSong,
  onAddSong,
  onDeleteSong,
}: SongsViewProps) {
  const [ytInput, setYtInput] = useState('');
  const [titleOverride, setTitleOverride] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('Beginner');
  const [preferEasyKey, setPreferEasyKey] = useState(true);
  const [loading, setLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<{
    title: string;
    author: string;
    thumbnailUrl: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterDiff, setFilterDiff] = useState<'All' | Difficulty>('All');

  // Custom Quick-Chart modal
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customBpm, setCustomBpm] = useState(96);
  const [customTokens, setCustomTokens] = useState('C4 C4 G4 G4 A4 A4 G4');
  const [customError, setCustomError] = useState<string | null>(null);

  const handleFetchMeta = async () => {
    setImportError(null);
    const id = extractYouTubeVideoId(ytInput);
    if (!id) {
      setImportError('Paste a valid YouTube link (for example https://www.youtube.com/watch?v=...).');
      return;
    }
    try {
      const resp = await fetch('/api/songs/youtube-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: ytInput.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setImportError(data.error || 'Could not load YouTube video details.');
        return;
      }
      setPreviewMeta({
        title: data.title || '',
        author: data.author || '',
        thumbnailUrl: data.thumbnailUrl || '',
      });
      if (!titleOverride && data.title) {
        setTitleOverride(data.title);
      }
    } catch {
      setImportError('Network error while checking YouTube link.');
    }
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    const trimmedUrl = ytInput.trim();
    const trimmedTitle = titleOverride.trim();

    if (!trimmedUrl && !trimmedTitle) {
      setImportError('Paste a YouTube link or enter a song title to generate a playable lesson.');
      return;
    }

    if (trimmedUrl && !extractYouTubeVideoId(trimmedUrl)) {
      setImportError('That link does not look like a valid YouTube URL. Fix it or leave it blank and enter a song title.');
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch('/api/songs/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          youtubeUrl: trimmedUrl || undefined,
          title: trimmedTitle || undefined,
          difficulty,
          preferEasyKey,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data?.song) {
        setImportError(data?.error || 'Could not generate a Casio MA-150 arrangement.');
        return;
      }

      const rawSong = data.song as Song;
      const sanitizedSong: Song = {
        ...rawSong,
        notes: sanitizeRawNotes(
          rawSong.notes as unknown as Array<{
            note?: string;
            midi?: number;
            beat?: number;
            duration?: number;
            hand?: string;
            finger?: number;
            lyric?: string;
          }>,
          rawSong.id
        ),
      };

      onAddSong(sanitizedSong);
      setYtInput('');
      setTitleOverride('');
      setPreviewMeta(null);
      onSelectSong(sanitizedSong);
    } catch {
      setImportError('Network error while contacting the song arranger. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateCustom = (e: FormEvent) => {
    e.preventDefault();
    setCustomError(null);
    const title = customTitle.trim();
    if (!title) {
      setCustomError('Give your song a title.');
      return;
    }
    const tokens = customTokens
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean);
    const raw = tokens.map((tok, i) => ({ note: tok, beat: i, duration: 1, hand: 'right' }));
    const notes = sanitizeRawNotes(raw, `custom-${Date.now()}`);
    if (notes.length === 0) {
      setCustomError('Enter valid note names with octaves like C4 D4 E4 G4 F#4.');
      return;
    }

    const created: Song = {
      id: `custom-${Date.now()}`,
      title,
      artist: 'Custom Chart',
      difficulty: 'Beginner',
      bpm: Math.max(40, Math.min(180, customBpm)),
      timeSignature: [4, 4],
      keySignature: 'Custom',
      description: 'Custom melody created in the quick-chart editor.',
      tips: ['Start in Wait Mode to lock the sequence into muscle memory.'],
      notes,
      source: 'custom',
      createdAt: Date.now(),
    };

    onAddSong(created);
    setShowCustomModal(false);
    setCustomTitle('');
    onSelectSong(created);
  };

  const allSongs = [...customSongs, ...builtinSongs];
  const filteredSongs = allSongs.filter((s) => {
    if (filterDiff !== 'All' && s.difficulty !== filterDiff) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      s.artist.toLowerCase().includes(q) ||
      s.keySignature.toLowerCase().includes(q)
    );
  });

  return (
    <section className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6 lg:py-10">
      {/* YouTube Song Importer Split Hero */}
      <div className="mb-10 grid grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#E4E2DC] bg-white lg:grid-cols-12">
        <div className="relative min-h-[220px] bg-[#232220] lg:col-span-5">
          <img
            src="/src/assets/images/songs_editorial_desk_1797710076109.jpg"
            alt="Piano keys beside brass metronome and blank staff paper"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-6 flex flex-col justify-end">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-white text-balance">
              Turn any YouTube song into a Casio MA-150 lesson
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-white/85">
              Paste a YouTube link or type a title. We look up the key, chords, and hook, then build
              falling notes mapped cleanly to your 49 keys (C2–C6).
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate} className="space-y-4 p-6 lg:col-span-7">
          <div className="space-y-1.5">
            <label htmlFor="yt-link-input" className="block text-xs font-semibold text-[#171614]">
              YouTube Song Link
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="yt-link-input"
                type="text"
                value={ytInput}
                onChange={(e) => {
                  setYtInput(e.target.value);
                  setImportError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="flex-1 rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-sm text-[#171614] placeholder:text-[#A8A29E] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleFetchMeta}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D8D4CB] bg-white px-3.5 py-2 text-xs font-medium text-[#171614] whitespace-nowrap hover:bg-[#EFECE5]"
              >
                <Youtube className="h-3.5 w-3.5" />
                Load Title
              </button>
            </div>
          </div>

          {previewMeta && (
            <div className="flex items-center gap-3 rounded-lg border border-[#E4E2DC] bg-[#F7F6F2] p-2.5">
              {previewMeta.thumbnailUrl && (
                <img
                  src={previewMeta.thumbnailUrl}
                  alt={previewMeta.title}
                  referrerPolicy="no-referrer"
                  className="h-12 w-20 rounded object-cover"
                />
              )}
              <div className="min-w-0 text-xs">
                <p className="truncate font-semibold text-[#171614]">{previewMeta.title}</p>
                <p className="truncate text-[#78716C]">{previewMeta.author}</p>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="song-title-input" className="block text-xs font-semibold text-[#171614]">
              Song Title (optional if YouTube link loads)
            </label>
            <input
              id="song-title-input"
              type="text"
              value={titleOverride}
              onChange={(e) => {
                setTitleOverride(e.target.value);
                setImportError(null);
              }}
              placeholder="e.g., Let It Be, Comptine d'un autre été, Perfect"
              className="w-full rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-sm text-[#171614] placeholder:text-[#A8A29E] focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex rounded-lg bg-[#EFECE5] p-0.5">
                {(['Beginner', 'Easy', 'Intermediate'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      difficulty === d
                        ? 'bg-white text-[#171614] shadow-xs'
                        : 'text-[#57534E] hover:text-[#171614]'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-[#57534E]">
                <input
                  type="checkbox"
                  checked={preferEasyKey}
                  onChange={(e) => setPreferEasyKey(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1D4ED8]"
                />
                Transpose to easy white keys
              </label>
            </div>
          </div>

          {importError && (
            <div
              role="alert"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
            >
              {importError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Arranging for Casio MA-150...
                </>
              ) : (
                <>
                  Create Lesson & Practice
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowCustomModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D4CB] bg-white px-4 py-2.5 text-xs font-medium text-[#171614] whitespace-nowrap hover:bg-[#EFECE5]"
            >
              <Plus className="h-3.5 w-3.5" />
              Quick Note Chart
            </button>
          </div>
        </form>
      </div>

      {/* Song Library Toolbar */}
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <h2 className="font-display text-xl font-semibold text-[#171614]">Song Library</h2>
          <span className="text-xs text-[#78716C]">{filteredSongs.length} songs</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search songs or keys..."
              aria-label="Search songs"
              className="w-52 rounded-lg border border-[#D8D4CB] bg-white py-1.5 pr-3 pl-8 text-xs text-[#171614] placeholder:text-[#A8A29E] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>

          <div className="flex rounded-lg bg-[#EFECE5] p-0.5">
            {(['All', 'Beginner', 'Easy', 'Intermediate'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setFilterDiff(d)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  filterDiff === d
                    ? 'bg-white text-[#171614] shadow-xs'
                    : 'text-[#57534E] hover:text-[#171614]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Song Grid */}
      {filteredSongs.length === 0 ? (
        <div className="rounded-xl border border-[#E4E2DC] bg-white p-10 text-center">
          <p className="text-sm font-medium text-[#171614]">No matching songs found</p>
          <p className="mt-1 text-xs text-[#78716C]">
            Try clearing your search filter or import a song from YouTube above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredSongs.map((song) => {
            const st = songStats[song.id];
            const totalBeats = getSongTotalBeats(song);
            const isUserSong = song.source !== 'builtin';
            return (
              <article
                key={song.id}
                className="flex flex-col justify-between rounded-xl border border-[#E4E2DC] bg-white p-5 transition-colors hover:border-[#C8C3B9]"
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-[#78716C]">
                    <span className="truncate">
                      {song.source === 'youtube'
                        ? 'YouTube'
                        : song.source === 'custom'
                        ? 'Custom'
                        : song.artist}
                    </span>
                    <span className="shrink-0 font-mono">
                      {formatDuration(totalBeats, song.bpm)}
                    </span>
                  </div>

                  <h3 className="font-display text-lg font-semibold leading-snug text-[#171614]">
                    {song.title}
                  </h3>
                  <p className="mt-1 text-xs text-[#78716C]">
                    {song.difficulty} · {song.keySignature} · {song.bpm} BPM
                  </p>
                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                    {song.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#F0EDE7] pt-3">
                  <span className="font-mono text-[11px] text-[#78716C]">
                    {st ? `Best ${st.bestAccuracy}%` : `${song.notes.length} notes`}
                  </span>
                  <div className="flex items-center gap-2">
                    {isUserSong && (
                      <button
                        type="button"
                        onClick={() => onDeleteSong(song.id)}
                        aria-label={`Delete ${song.title}`}
                        className="rounded-lg border border-[#E4E2DC] p-1.5 text-[#78716C] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectSong(song)}
                      className="rounded-lg bg-[#171614] px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#1D4ED8]"
                    >
                      Practice
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Quick Custom Note Chart Modal */}
      {showCustomModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => setShowCustomModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Create custom quick note chart"
        >
          <form
            onSubmit={handleCreateCustom}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-[#E4E2DC] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#171614]">
                Quick Note Chart
              </h2>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[#78716C] hover:bg-[#F7F6F2] hover:text-[#171614]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="custom-song-title" className="mb-1 block text-xs font-medium text-[#171614]">
                  Song Title
                </label>
                <input
                  id="custom-song-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="My Melody"
                  className="w-full rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-sm text-[#171614]"
                />
              </div>
              <div>
                <label htmlFor="custom-song-bpm" className="mb-1 block text-xs font-medium text-[#171614]">
                  BPM
                </label>
                <input
                  id="custom-song-bpm"
                  type="number"
                  min={40}
                  max={180}
                  value={customBpm}
                  onChange={(e) => setCustomBpm(parseInt(e.target.value, 10) || 96)}
                  className="w-full rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 font-mono text-sm text-[#171614]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="custom-song-notes" className="mb-1 block text-xs font-medium text-[#171614]">
                Notes (space-separated, C2 to C6)
              </label>
              <textarea
                id="custom-song-notes"
                rows={4}
                value={customTokens}
                onChange={(e) => setCustomTokens(e.target.value)}
                className="w-full rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 font-mono text-sm text-[#171614]"
              />
            </div>

            {customError && (
              <p className="text-xs text-[#991B1B]" role="alert">
                {customError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="rounded-lg border border-[#D8D4CB] px-4 py-2 text-xs font-medium text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                Save & Practice
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
