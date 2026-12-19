import { useEffect, useRef } from 'react';
import type { ChordCue, HandFilter, SongNote } from '../types';
import { getKeyHorizontalGeometry, MA150_KEYS, midiToShortName } from '../utils/music';

interface WaterfallCanvasProps {
  notes: SongNote[];
  chords?: ChordCue[];
  currentBeat: number;
  handFilter: HandFilter;
  beatsPerBar: number;
  showNoteNames: boolean;
  showFingerings: boolean;
  activeMidis: Set<number>;
  targetMidis: Set<number>;
  loopRange?: [number, number] | null;
  waitPaused?: boolean;
}

const LOOKAHEAD_BEATS = 6;

export function WaterfallCanvas({
  notes,
  chords,
  currentBeat,
  handFilter,
  beatsPerBar,
  showNoteNames,
  showFingerings,
  activeMidis,
  targetMidis,
  loopRange,
  waitPaused = false,
}: WaterfallCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Warm studio graphite background for crisp note visibility
    ctx.fillStyle = '#181715';
    ctx.fillRect(0, 0, width, height);

    const hitY = height - 8;
    const pxPerBeat = (hitY - 12) / LOOKAHEAD_BEATS;

    // Subtle vertical lane dividers aligned to C & F landmarks on the Casio MA-150
    for (const key of MA150_KEYS) {
      if (key.isBlack) continue;
      const geo = getKeyHorizontalGeometry(key.midi);
      const x = geo.leftFraction * width;
      const isOctaveStart = key.shortName === 'C';
      const isF = key.shortName === 'F';
      if (isOctaveStart || isF) {
        ctx.strokeStyle = isOctaveStart ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, hitY);
        ctx.stroke();
      }
      // Faint highlight column for currently pressed keys
      if (activeMidis.has(key.midi)) {
        const grad = ctx.createLinearGradient(0, hitY, 0, hitY - 90);
        grad.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
        grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, hitY - 90, geo.widthFraction * width, 90);
      }
    }

    // Horizontal beat & bar lines
    const firstBeat = Math.floor(Math.max(0, currentBeat));
    const lastBeat = Math.ceil(currentBeat + LOOKAHEAD_BEATS + 1);
    for (let b = firstBeat; b <= lastBeat; b += 1) {
      const y = hitY - (b - currentBeat) * pxPerBeat;
      if (y < 0 || y > hitY) continue;
      const isBar = b % beatsPerBar === 0;
      ctx.strokeStyle = isBar ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.045)';
      ctx.lineWidth = isBar ? 1 : 0.75;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      if (isBar && b >= 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.fillText(`m${Math.floor(b / beatsPerBar) + 1}`, 8, Math.max(12, y - 4));
      }
    }

    // A-B Loop region subtle marker bands
    if (loopRange) {
      const [startB, endB] = loopRange;
      for (const bound of [startB, endB]) {
        const y = hitY - (bound - currentBeat) * pxPerBeat;
        if (y >= 0 && y <= hitY) {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Draw falling note bars
    const radius = 5;
    for (const note of notes) {
      if (handFilter !== 'both' && note.hand !== handFilter) continue;
      const noteStart = note.beat;
      const noteEnd = note.beat + note.duration;
      if (noteEnd < currentBeat - 0.15 || noteStart > currentBeat + LOOKAHEAD_BEATS + 0.5) {
        continue;
      }

      const geo = getKeyHorizontalGeometry(note.midi);
      const x = geo.leftFraction * width + 1;
      const w = Math.max(8, geo.widthFraction * width - 2);
      const yBottom = hitY - (noteStart - currentBeat) * pxPerBeat;
      const yTop = hitY - (noteEnd - currentBeat) * pxPerBeat;
      const rawH = yBottom - yTop;
      const h = Math.max(12, rawH - 3);
      const drawTop = yBottom - h;

      const isTargetNow =
        Math.abs(noteStart - currentBeat) < 0.25 && targetMidis.has(note.midi);
      const isRight = note.hand === 'right';
      const baseColor = isRight
        ? isTargetNow
          ? '#3B82F6'
          : geo.isBlack
          ? '#1E40AF'
          : '#2563EB'
        : isTargetNow
        ? '#F59E0B'
        : geo.isBlack
        ? '#92400E'
        : '#D97706';

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, drawTop, w, h, Math.min(radius, h / 2, w / 2));
      ctx.fillStyle = baseColor;
      ctx.fill();

      if (isTargetNow) {
        ctx.strokeStyle = waitPaused ? '#FFFFFF' : 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Label inside note bar
      if (h >= 16 && w >= 14) {
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = showNoteNames
          ? midiToShortName(note.midi)
          : showFingerings && note.finger
          ? String(note.finger)
          : '';
        if (label) {
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.fillText(label, x + w / 2, Math.min(hitY - 8, yBottom - 9));
        }
        if (showNoteNames && showFingerings && note.finger && h >= 32) {
          ctx.font = '500 9px "IBM Plex Mono", monospace';
          ctx.fillStyle = 'rgba(255,255,255,0.82)';
          ctx.fillText(String(note.finger), x + w / 2, Math.min(hitY - 22, yBottom - 22));
        }
      }
      ctx.restore();
    }

    // Current chord cue overlay (quiet studio label top-left)
    if (chords && chords.length > 0) {
      const activeChord = chords.find(
        (c) => currentBeat >= c.beat - 0.1 && currentBeat < c.beat + c.duration
      );
      if (activeChord) {
        ctx.fillStyle = 'rgba(24, 23, 21, 0.85)';
        ctx.fillRect(12, 10, 128, 30);
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(12, 10, 128, 30);
        ctx.fillStyle = '#FDE68A';
        ctx.font = '600 13px "Outfit", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Chord  ${activeChord.label}`, 22, 25);
      }
    }

    // Crisp strike line above keyboard
    ctx.fillStyle = waitPaused ? '#FBBF24' : '#3B82F6';
    ctx.fillRect(0, hitY, width, 3);

    ctx.restore();
  }, [
    notes,
    chords,
    currentBeat,
    handFilter,
    beatsPerBar,
    showNoteNames,
    showFingerings,
    activeMidis,
    targetMidis,
    loopRange,
    waitPaused,
  ]);

  return (
    <div
      ref={containerRef}
      data-testid="waterfall-stage"
      className="relative h-52 w-full overflow-hidden rounded-t-xl border border-b-0 border-[#D8D4CB] bg-[#181715] sm:h-64 lg:h-72"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div className="pointer-events-none absolute top-3 right-3 flex items-center gap-3 text-[11px] font-medium text-[#D6D3CD]">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-xs bg-[#2563EB]" />
          Right hand
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-xs bg-[#D97706]" />
          Left hand
        </span>
      </div>
    </div>
  );
}
