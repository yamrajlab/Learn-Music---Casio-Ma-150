import type { DetectedPitch } from '../types';
import { frequencyToMidiInfo, MA150_MAX_MIDI, MA150_MIN_MIDI } from './music';

export interface PitchDetectOptions {
  sampleRate: number;
  rmsThreshold?: number;
  confidenceMin?: number;
  a4Hz?: number;
  minFreq?: number; // Default ~60 Hz (below C2 = 65.41 Hz)
  maxFreq?: number; // Default ~1100 Hz (above C6 = 1046.5 Hz)
}

export function computeRms(buffer: Float32Array): number {
  if (buffer.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    sumSq += buffer[i] * buffer[i];
  }
  return Math.sqrt(sumSq / buffer.length);
}

/**
 * YIN-inspired cumulative mean normalized difference pitch detector.
 * Works cleanly on direct 3.5mm AUX cable piano audio (strong fundamentals + harmonics)
 * across the full Casio MA-150 range (C2 65.41 Hz to C6 1046.50 Hz).
 */
export function detectPitchYIN(
  buffer: Float32Array,
  options: PitchDetectOptions
): DetectedPitch | null {
  const {
    sampleRate,
    rmsThreshold = 0.015,
    confidenceMin = 0.78,
    a4Hz = 440,
    minFreq = 60,
    maxFreq = 1100,
  } = options;

  const rms = computeRms(buffer);
  if (rms < rmsThreshold) return null;

  const size = buffer.length;
  const maxLag = Math.min(Math.floor(size / 2), Math.floor(sampleRate / minFreq));
  const minLag = Math.max(2, Math.floor(sampleRate / maxFreq));
  if (minLag >= maxLag) return null;

  const yinBuffer = new Float32Array(maxLag + 1);
  // Step 1: Squared difference function
  for (let tau = 1; tau <= maxLag; tau += 1) {
    let diffSum = 0;
    const limit = size - maxLag;
    for (let i = 0; i < limit; i += 1) {
      const delta = buffer[i] - buffer[i + tau];
      diffSum += delta * delta;
    }
    yinBuffer[tau] = diffSum;
  }

  // Step 2: Cumulative mean normalized difference
  yinBuffer[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau += 1) {
    runningSum += yinBuffer[tau];
    yinBuffer[tau] = runningSum === 0 ? 1 : (yinBuffer[tau] * tau) / runningSum;
  }

  // Step 3: Absolute threshold dip search (avoids octave doubling errors)
  const dipThreshold = 1 - confidenceMin;
  let bestTau = -1;
  for (let tau = minLag; tau <= maxLag; tau += 1) {
    if (yinBuffer[tau] < dipThreshold) {
      while (tau + 1 <= maxLag && yinBuffer[tau + 1] < yinBuffer[tau]) {
        tau += 1;
      }
      bestTau = tau;
      break;
    }
  }

  // Fallback to global minimum inside the valid lag range if confidence is close
  if (bestTau === -1) {
    let minVal = 1;
    let minIdx = -1;
    for (let tau = minLag; tau <= maxLag; tau += 1) {
      if (yinBuffer[tau] < minVal) {
        minVal = yinBuffer[tau];
        minIdx = tau;
      }
    }
    if (minIdx !== -1 && minVal < dipThreshold + 0.08) {
      bestTau = minIdx;
    } else {
      return null;
    }
  }

  const confidence = Math.max(0, Math.min(1, 1 - yinBuffer[bestTau]));
  if (confidence < confidenceMin) return null;

  // Step 4: Parabolic interpolation around bestTau for sub-sample accuracy
  let refinedTau = bestTau;
  if (bestTau > minLag && bestTau < maxLag) {
    const s0 = yinBuffer[bestTau - 1];
    const s1 = yinBuffer[bestTau];
    const s2 = yinBuffer[bestTau + 1];
    const denom = 2 * s1 - s2 - s0;
    if (Math.abs(denom) > 1e-6) {
      refinedTau = bestTau + (s2 - s0) / (2 * denom);
    }
  }

  if (refinedTau <= 0) return null;
  const frequency = sampleRate / refinedTau;
  const info = frequencyToMidiInfo(frequency, a4Hz);
  if (!info) return null;

  if (info.midi < MA150_MIN_MIDI - 1 || info.midi > MA150_MAX_MIDI + 1) {
    return null;
  }

  return {
    frequency,
    midi: info.midi,
    noteName: info.noteName,
    cents: info.cents,
    confidence,
    rms,
  };
}
