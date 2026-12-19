import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRms, detectPitchYIN } from './pitch';

function makePianoTone(freq: number, sampleRate: number, length: number, amplitude = 0.4): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    // Fundamental + realistic soft piano overtones
    buf[i] =
      amplitude *
      (0.75 * Math.sin(2 * Math.PI * freq * t) +
        0.18 * Math.sin(2 * Math.PI * freq * 2 * t) +
        0.07 * Math.sin(2 * Math.PI * freq * 3 * t));
  }
  return buf;
}

test('computeRms returns 0 for silence and expected level for sine wave', () => {
  assert.equal(computeRms(new Float32Array(1024)), 0);
  const wave = makePianoTone(440, 44100, 2048, 0.5);
  assert.ok(computeRms(wave) > 0.2);
});

test('detectPitchYIN accurately detects C3, A4, and C5 piano tones', () => {
  const sr = 44100;
  const targets = [
    { freq: 130.81, expectedMidi: 48, note: 'C3' },
    { freq: 261.63, expectedMidi: 60, note: 'C4' },
    { freq: 440.0, expectedMidi: 69, note: 'A4' },
    { freq: 523.25, expectedMidi: 72, note: 'C5' },
  ];

  for (const t of targets) {
    const buf = makePianoTone(t.freq, sr, 2048, 0.45);
    const result = detectPitchYIN(buf, { sampleRate: sr, rmsThreshold: 0.015, confidenceMin: 0.78 });
    assert.ok(result, `Expected pitch detection for ${t.note}`);
    assert.equal(result.midi, t.expectedMidi, `Wrong MIDI for ${t.note}`);
    assert.equal(result.noteName, t.note);
    assert.ok(Math.abs(result.cents) <= 5, `Excessive tuning error for ${t.note}: ${result.cents}`);
  }
});

test('detectPitchYIN rejects silence and quiet cable hiss below RMS threshold', () => {
  const sr = 44100;
  assert.equal(detectPitchYIN(new Float32Array(2048), { sampleRate: sr }), null);

  const hiss = new Float32Array(2048);
  for (let i = 0; i < hiss.length; i += 1) {
    hiss[i] = Math.sin(i * 1.7) * 0.002;
  }
  assert.equal(detectPitchYIN(hiss, { sampleRate: sr, rmsThreshold: 0.015 }), null);
});
