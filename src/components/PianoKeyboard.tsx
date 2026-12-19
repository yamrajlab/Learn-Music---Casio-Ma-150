import { useRef } from 'react';
import type { Hand } from '../types';
import {
  getKeyHorizontalGeometry,
  MA150_KEYS,
  midiToKeyboardHint,
} from '../utils/music';

export interface TargetKeyInfo {
  hand: Hand;
  finger?: number;
  label?: string;
}

interface PianoKeyboardProps {
  activeMidis: Set<number>;
  targetKeys?: Map<number, TargetKeyInfo>;
  highlightKeys?: Set<number>;
  collectedMidis?: Set<number>;
  wrongMidis?: Set<number>;
  showNoteNames: boolean;
  showFingerings: boolean;
  showKeyShortcuts: boolean;
  octaveOffset: number;
  onPressNote: (midi: number) => void;
  onReleaseNote: (midi: number) => void;
  compact?: boolean;
}

export function PianoKeyboard({
  activeMidis,
  targetKeys,
  highlightKeys,
  collectedMidis,
  wrongMidis,
  showNoteNames,
  showFingerings,
  showKeyShortcuts,
  octaveOffset,
  onPressNote,
  onReleaseNote,
  compact = false,
}: PianoKeyboardProps) {
  const draggingMidiRef = useRef<number | null>(null);

  const whiteKeys = MA150_KEYS.filter((k) => !k.isBlack);
  const blackKeys = MA150_KEYS.filter((k) => k.isBlack);

  const handlePointerDown = (midi: number) => {
    draggingMidiRef.current = midi;
    onPressNote(midi);
  };

  const handlePointerEnter = (midi: number, buttons: number) => {
    if (buttons === 1 && draggingMidiRef.current !== midi) {
      if (draggingMidiRef.current !== null) {
        onReleaseNote(draggingMidiRef.current);
      }
      draggingMidiRef.current = midi;
      onPressNote(midi);
    }
  };

  const handlePointerUp = (midi: number) => {
    onReleaseNote(midi);
    if (draggingMidiRef.current === midi) {
      draggingMidiRef.current = null;
    }
  };

  const handlePointerLeaveContainer = () => {
    if (draggingMidiRef.current !== null) {
      onReleaseNote(draggingMidiRef.current);
      draggingMidiRef.current = null;
    }
  };

  const heightClass = compact ? 'h-32 sm:h-36' : 'h-36 sm:h-44 lg:h-48';

  return (
    <div
      className="relative w-full select-none overflow-hidden rounded-b-xl border border-[#D8D4CB] bg-[#232220] p-1 pt-1.5 shadow-inner"
      onPointerLeave={handlePointerLeaveContainer}
      aria-label="Casio MA-150 49-key piano keyboard (C2 to C6)"
    >
      <div className={`relative w-full ${heightClass}`}>
        {/* White keys (29) */}
        {whiteKeys.map((key) => {
          const geo = getKeyHorizontalGeometry(key.midi);
          const isPressed = activeMidis.has(key.midi);
          const isCollected = collectedMidis?.has(key.midi) ?? false;
          const isWrong = wrongMidis?.has(key.midi) ?? false;
          const target = targetKeys?.get(key.midi);
          const isExplored = highlightKeys?.has(key.midi) ?? false;
          const shortcut = showKeyShortcuts ? midiToKeyboardHint(key.midi, octaveOffset) : null;
          const isC = key.shortName === 'C';

          let bgClass = 'bg-[#FFFEFB] hover:bg-[#F3F1EC] text-[#57534E]';
          if (isWrong) {
            bgClass = 'bg-[#FEE2E2] text-[#991B1B]';
          } else if (isCollected || (isPressed && target)) {
            bgClass = 'bg-[#A7F3D0] text-[#065F46]';
          } else if (isPressed) {
            bgClass = 'bg-[#BFDBFE] text-[#1E3A8A]';
          } else if (target?.hand === 'right') {
            bgClass = 'bg-[#DBEAFE] text-[#1E40AF]';
          } else if (target?.hand === 'left') {
            bgClass = 'bg-[#FEF3C7] text-[#92400E]';
          } else if (isExplored) {
            bgClass = 'bg-[#E0E7FF] text-[#1E3A8A]';
          }

          return (
            <button
              key={key.midi}
              type="button"
              data-midi={key.midi}
              data-note={key.name}
              aria-label={`Play ${key.name}`}
              onPointerDown={(e) => {
                e.preventDefault();
                handlePointerDown(key.midi);
              }}
              onPointerEnter={(e) => handlePointerEnter(key.midi, e.buttons)}
              onPointerUp={() => handlePointerUp(key.midi)}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  onPressNote(key.midi);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  onReleaseNote(key.midi);
                }
              }}
              style={{
                left: `${geo.leftFraction * 100}%`,
                width: `${geo.widthFraction * 100}%`,
              }}
              className={`absolute top-0 bottom-0 flex flex-col items-center justify-end border-r border-[#C9C5BC] pb-1.5 transition-colors duration-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] first:rounded-bl-md last:rounded-br-md last:border-r-0 ${bgClass} ${
                isPressed ? 'translate-y-[2px] shadow-inner' : 'shadow-[inset_0_-3px_0_rgba(0,0,0,0.08)]'
              }`}
            >
              {/* Target indicator stripe positioned cleanly below black keys */}
              {target && (
                <span
                  className={`mb-1 h-1 w-3/5 rounded-full ${
                    target.hand === 'right' ? 'bg-[#1D4ED8]' : 'bg-[#B45309]'
                  }`}
                />
              )}

              {/* Finger number */}
              {showFingerings && target?.finger && (
                <span
                  className={`mb-0.5 flex h-4 w-4 items-center justify-center rounded-full font-mono text-[9px] font-semibold text-white ${
                    target.hand === 'right' ? 'bg-[#1D4ED8]' : 'bg-[#B45309]'
                  }`}
                >
                  {target.finger}
                </span>
              )}

              {/* PC shortcut */}
              {shortcut && (
                <span className="mb-0.5 font-mono text-[9px] font-medium text-[#78716C]">
                  {shortcut}
                </span>
              )}

              {/* Note label */}
              {(showNoteNames || isC || Boolean(target)) && (
                <span
                  className={`font-mono text-[9px] leading-none tracking-tight sm:text-[10px] ${
                    isC ? 'font-semibold text-[#171614]' : 'font-normal opacity-80'
                  }`}
                >
                  {isC ? key.name : showNoteNames || target ? key.shortName : ''}
                </span>
              )}
            </button>
          );
        })}

        {/* Black keys (20) */}
        {blackKeys.map((key) => {
          const geo = getKeyHorizontalGeometry(key.midi);
          const isPressed = activeMidis.has(key.midi);
          const isCollected = collectedMidis?.has(key.midi) ?? false;
          const isWrong = wrongMidis?.has(key.midi) ?? false;
          const target = targetKeys?.get(key.midi);
          const isExplored = highlightKeys?.has(key.midi) ?? false;
          const shortcut = showKeyShortcuts ? midiToKeyboardHint(key.midi, octaveOffset) : null;

          let bgClass = 'bg-[#1D1C1A] hover:bg-[#2E2C29] text-[#D6D3CD]';
          if (isWrong) {
            bgClass = 'bg-[#DC2626] text-white';
          } else if (isCollected || (isPressed && target)) {
            bgClass = 'bg-[#047857] text-white';
          } else if (isPressed) {
            bgClass = 'bg-[#1D4ED8] text-white';
          } else if (target?.hand === 'right') {
            bgClass = 'bg-[#2563EB] text-white ring-1 ring-white/50';
          } else if (target?.hand === 'left') {
            bgClass = 'bg-[#D97706] text-white ring-1 ring-white/50';
          } else if (isExplored) {
            bgClass = 'bg-[#3730A3] text-white';
          }

          return (
            <button
              key={key.midi}
              type="button"
              data-midi={key.midi}
              data-note={key.name}
              aria-label={`Play ${key.name}`}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handlePointerDown(key.midi);
              }}
              onPointerEnter={(e) => {
                e.stopPropagation();
                handlePointerEnter(key.midi, e.buttons);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                handlePointerUp(key.midi);
              }}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  onPressNote(key.midi);
                }
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                  e.stopPropagation();
                  onReleaseNote(key.midi);
                }
              }}
              style={{
                left: `${geo.leftFraction * 100}%`,
                width: `${geo.widthFraction * 100}%`,
              }}
              className={`absolute top-0 z-10 flex h-[60%] flex-col items-center justify-end rounded-b-[4px] border border-black/40 pb-1.5 transition-colors duration-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA] ${bgClass} ${
                isPressed ? 'translate-y-[2px]' : 'shadow-[0_3px_4px_rgba(0,0,0,0.35)]'
              }`}
            >
              {showFingerings && target?.finger && (
                <span className="mb-0.5 font-mono text-[8px] font-semibold leading-none text-white">
                  {target.finger}
                </span>
              )}
              {shortcut && (
                <span className="font-mono text-[8px] leading-none opacity-85">{shortcut}</span>
              )}
              {!shortcut && showNoteNames && target && (
                <span className="font-mono text-[7px] leading-none opacity-90">
                  {key.shortName}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
