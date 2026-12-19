import { Cable, Check, Mic, MicOff, RefreshCw, X } from 'lucide-react';
import type { AuxSettings, DetectedPitch } from '../types';
import type { AudioDeviceOption } from '../hooks/useAuxPitchInput';

interface AuxSetupDrawerProps {
  open: boolean;
  onClose: () => void;
  isListening: boolean;
  error: string | null;
  devices: AudioDeviceOption[];
  rmsLevel: number;
  detected: DetectedPitch | null;
  settings: AuxSettings;
  monoChordAssist: boolean;
  onUpdateSettings: (patch: Partial<AuxSettings>) => void;
  onToggleMonoChordAssist: (val: boolean) => void;
  onStart: (deviceId?: string) => void;
  onStop: () => void;
  onRefreshDevices: () => void;
}

export function AuxSetupDrawer({
  open,
  onClose,
  isListening,
  error,
  devices,
  rmsLevel,
  detected,
  settings,
  monoChordAssist,
  onUpdateSettings,
  onToggleMonoChordAssist,
  onStart,
  onStop,
  onRefreshDevices,
}: AuxSetupDrawerProps) {
  if (!open) return null;

  const thresholdPct = Math.min(100, Math.round(settings.threshold * 6 * 100));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Casio MA-150 AUX Audio Setup"
    >
      <div
        className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-[#E4E2DC] bg-[#FFFFFF] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E4E2DC] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#171614]">
              Casio MA-150 AUX Input
            </h2>
            <p className="text-xs text-[#78716C]">
              Direct 3.5mm audio cable pitch detection
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AUX setup drawer"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E2DC] text-[#57534E] transition-colors hover:bg-[#F7F6F2] hover:text-[#171614]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 p-6">
          {/* Studio visual */}
          <div className="overflow-hidden rounded-xl border border-[#E4E2DC] bg-[#EFECE5]">
            <img
              src="/src/assets/images/casio_setup_studio_1797710074319.jpg"
              alt="Compact 49-key keyboard connected via 3.5mm AUX cable to a computer audio interface"
              referrerPolicy="no-referrer"
              className="aspect-[16/9] w-full object-cover"
            />
          </div>

          {/* Primary Listen Toggle */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => (isListening ? onStop() : onStart())}
              className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-medium transition-colors ${
                isListening
                  ? 'bg-[#047857] text-white hover:bg-[#065F46]'
                  : 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="h-4 w-4" />
                  Listening on AUX · Click to Stop
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" />
                  Start Listening to Casio MA-150
                </>
              )}
            </button>

            {error && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
                {error}
              </div>
            )}
          </div>

          {/* Device Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="aux-device-select" className="text-xs font-semibold text-[#171614]">
                Audio Input Source
              </label>
              <button
                type="button"
                onClick={onRefreshDevices}
                className="flex items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#171614]"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
            </div>
            <select
              id="aux-device-select"
              value={settings.deviceId}
              onChange={(e) => {
                const nextId = e.target.value;
                onUpdateSettings({ deviceId: nextId });
                if (isListening) onStart(nextId);
              }}
              className="w-full rounded-lg border border-[#D8D4CB] bg-[#F7F6F2] px-3 py-2 text-sm text-[#171614] focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="">System Default (Line-In / Mic)</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          {/* Live Signal Meter & Detected Note */}
          <div className="space-y-3 rounded-xl border border-[#E4E2DC] bg-[#F7F6F2] p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium text-[#57534E]">Live Detected Note</span>
              <span className="font-mono text-xs text-[#78716C]">
                {detected ? `${detected.frequency.toFixed(1)} Hz` : 'No note'}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-display text-3xl font-bold text-[#171614]">
                {detected ? detected.noteName : '—'}
              </span>
              {detected && (
                <span className="font-mono text-xs text-[#047857]">
                  {detected.cents >= 0 ? `+${detected.cents}` : detected.cents} cents ·{' '}
                  {Math.round(detected.confidence * 100)}% lock
                </span>
              )}
            </div>

            {/* RMS bar with noise-gate notch */}
            <div className="space-y-1">
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#E4E2DC]">
                <div
                  className={`h-full transition-all duration-75 ${
                    rmsLevel * 100 > thresholdPct ? 'bg-[#047857]' : 'bg-[#78716C]'
                  }`}
                  style={{ width: `${Math.round(rmsLevel * 100)}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-[#B45309]"
                  style={{ left: `${thresholdPct}%` }}
                  aria-hidden="true"
                />
              </div>
              <div className="flex justify-between text-[11px] text-[#78716C]">
                <span>Quiet cable floor</span>
                <span>Noise gate: {settings.threshold.toFixed(3)}</span>
              </div>
            </div>
          </div>

          {/* Calibration sliders */}
          <div className="space-y-4">
            <div>
              <div className="mb-1 flex justify-between text-xs">
                <label htmlFor="aux-threshold" className="font-medium text-[#171614]">
                  AUX Noise Gate
                </label>
                <span className="font-mono text-[#57534E]">{settings.threshold.toFixed(3)}</span>
              </div>
              <input
                id="aux-threshold"
                type="range"
                min={0.005}
                max={0.1}
                step={0.001}
                value={settings.threshold}
                onChange={(e) => onUpdateSettings({ threshold: parseFloat(e.target.value) })}
                className="w-full accent-[#1D4ED8]"
              />
              <p className="mt-1 text-[11px] text-[#78716C]">
                Raise slightly if idle cable hum triggers false notes.
              </p>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <label htmlFor="aux-tuning" className="font-medium text-[#171614]">
                  Concert Tuning (A4)
                </label>
                <span className="font-mono text-[#57534E]">{settings.a4Hz} Hz</span>
              </div>
              <input
                id="aux-tuning"
                type="range"
                min={432}
                max={448}
                step={1}
                value={settings.a4Hz}
                onChange={(e) => onUpdateSettings({ a4Hz: parseInt(e.target.value, 10) })}
                className="w-full accent-[#1D4ED8]"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[#E4E2DC] p-3 hover:bg-[#F7F6F2]">
              <input
                type="checkbox"
                checked={monoChordAssist}
                onChange={(e) => onToggleMonoChordAssist(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
              />
              <span>
                <span className="block text-xs font-semibold text-[#171614]">
                  Mono AUX Chord Assist
                </span>
                <span className="block text-[11px] text-[#78716C]">
                  Lets you roll chord notes one-by-one quickly since direct audio pitch tracks the strongest single note.
                </span>
              </span>
            </label>
          </div>

          {/* Wiring checklist */}
          <div className="space-y-2.5 border-t border-[#E4E2DC] pt-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#171614]">
              <Cable className="h-3.5 w-3.5 text-[#57534E]" />
              Best Casio MA-150 Cable Setup
            </div>
            <ul className="space-y-2 text-xs text-[#57534E]">
              <li className="flex gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                <span>Plug a 3.5mm cable from the MA-150 Phones/Output jack into your PC Line-In (or USB audio input).</span>
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                <span>Select tone 00 (Piano) on the MA-150 and keep volume around 60–70% to avoid clipping.</span>
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                <span>Turn off OS Audio Enhancements / Noise Suppression on that Line-In port so sustained notes hold cleanly.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
