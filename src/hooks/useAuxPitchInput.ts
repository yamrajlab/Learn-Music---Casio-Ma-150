import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuxSettings, DetectedPitch } from '../types';
import { computeRms, detectPitchYIN } from '../utils/pitch';

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

interface UseAuxPitchInputParams {
  settings: AuxSettings;
  onNoteOn: (midi: number, pitch: DetectedPitch) => void;
  onNoteOff: (midi: number) => void;
}

export function useAuxPitchInput({ settings, onNoteOn, onNoteOff }: UseAuxPitchInputParams) {
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<AudioDeviceOption[]>([]);
  const [rmsLevel, setRmsLevel] = useState(0);
  const [detected, setDetected] = useState<DetectedPitch | null>(null);

  const settingsRef = useRef(settings);
  const onNoteOnRef = useRef(onNoteOn);
  const onNoteOffRef = useRef(onNoteOff);
  settingsRef.current = settings;
  onNoteOnRef.current = onNoteOn;
  onNoteOffRef.current = onNoteOff;

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeMidiRef = useRef<number | null>(null);
  const lastHitTimeRef = useRef<number>(0);
  const candidateMidiRef = useRef<{ midi: number; count: number }>({ midi: -1, count: 0 });
  const lastUiUpdateRef = useRef<number>(0);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
        }));
      setDevices(inputs);
    } catch {
      // Ignore permission-restricted enumeration
    }
  }, []);

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeMidiRef.current !== null) {
      onNoteOffRef.current(activeMidiRef.current);
      activeMidiRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    candidateMidiRef.current = { midi: -1, count: 0 };
    setIsListening(false);
    setRmsLevel(0);
    setDetected(null);
  }, []);

  const start = useCallback(
    async (overrideDeviceId?: string) => {
      stop();
      setError(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Your browser does not support audio line-in capture.');
        return;
      }

      const targetDeviceId = overrideDeviceId ?? settingsRef.current.deviceId;
      try {
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          ...(targetDeviceId ? { deviceId: { exact: targetDeviceId } } : {}),
        };

        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        streamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        ctxRef.current = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0;
        source.connect(analyser);

        const buffer = new Float32Array(analyser.fftSize);
        setIsListening(true);
        refreshDevices();

        const loop = () => {
          analyser.getFloatTimeDomainData(buffer);
          const cfg = settingsRef.current;
          const now = performance.now();
          const rms = computeRms(buffer);
          const pitch = detectPitchYIN(buffer, {
            sampleRate: ctx.sampleRate,
            rmsThreshold: cfg.threshold,
            confidenceMin: cfg.confidenceMin,
            a4Hz: cfg.a4Hz,
          });

          if (pitch) {
            lastHitTimeRef.current = now;
            if (candidateMidiRef.current.midi === pitch.midi) {
              candidateMidiRef.current.count += 1;
            } else {
              candidateMidiRef.current = { midi: pitch.midi, count: 1 };
            }

            // Require 2 consecutive stable frames to suppress transient key-thump glitches
            if (candidateMidiRef.current.count >= 2 && activeMidiRef.current !== pitch.midi) {
              if (activeMidiRef.current !== null) {
                onNoteOffRef.current(activeMidiRef.current);
              }
              activeMidiRef.current = pitch.midi;
              onNoteOnRef.current(pitch.midi, pitch);
            }
          } else if (
            activeMidiRef.current !== null &&
            now - lastHitTimeRef.current > cfg.holdMs
          ) {
            onNoteOffRef.current(activeMidiRef.current);
            activeMidiRef.current = null;
            candidateMidiRef.current = { midi: -1, count: 0 };
          }

          // Throttle UI meter updates to ~20 Hz so the practice canvas remains buttery smooth
          if (now - lastUiUpdateRef.current > 50) {
            lastUiUpdateRef.current = now;
            setRmsLevel(Math.min(1, rms * 6));
            setDetected(pitch);
          }

          rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unable to access AUX audio input.';
        if (/denied|permission/i.test(message)) {
          setError('Microphone / Line-In permission was denied. Allow audio input in your browser and try again.');
        } else {
          setError(`Could not open audio input: ${message}`);
        }
        setIsListening(false);
      }
    },
    [refreshDevices, stop]
  );

  useEffect(() => {
    refreshDevices();
    return () => {
      stop();
    };
  }, [refreshDevices, stop]);

  return {
    isListening,
    error,
    devices,
    rmsLevel,
    detected,
    start,
    stop,
    refreshDevices,
  };
}
