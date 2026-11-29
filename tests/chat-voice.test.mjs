import assert from 'node:assert/strict';
import test from 'node:test';
import { durationLabel, voiceLevel, voiceZone } from '../src/features/chat/voice/model.ts';

test('a release requires the input capsule or the circular cancel target', () => {
  const frame = { x: 8, y: 600, width: 344, height: 54 };
  assert.deepEqual(
    [[160, 625], [180, 563], [202, 585], [180, 563], [165, 627]].map(([x, y]) => voiceZone(frame, x, y)),
    ['send', 'cancel', 'outside', 'cancel', 'send'],
  );
  assert.equal(voiceZone(frame, 7, 620), 'outside');
  assert.equal(voiceZone({ ...frame, y: 320 }, 180, 283), 'cancel');
});

test('waveform input clamps actual decibels and duration labels reflect the saved clip', () => {
  assert.equal(voiceLevel(-160), 0);
  assert.equal(voiceLevel(undefined), 0);
  assert.equal(voiceLevel(Infinity), 0);
  assert.equal(voiceLevel(-31), 0.5);
  assert.equal(voiceLevel(-4), 1);
  assert.equal(voiceLevel(0), 1);
  assert.equal(durationLabel(390), '0:01');
  assert.equal(durationLabel(60200), '1:01');
});
