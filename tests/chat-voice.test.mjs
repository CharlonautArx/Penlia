import assert from 'node:assert/strict';
import test from 'node:test';
import { durationLabel, voiceLevel, voiceZone, parseVoicePending, voiceBubbleWidth } from '../src/features/chat/voice/model.ts';

test('a release requires the input capsule or the circular cancel target', () => {
  const frame = { x: 8, y: 600, width: 344, height: 54 };
  assert.deepEqual(
    [[160, 625], [180, 500.5], [218, 500.5], [180, 500.5], [165, 627]].map(([x, y]) => voiceZone(frame, x, y)),
    ['send', 'cancel', 'outside', 'cancel', 'send'],
  );
  assert.equal(voiceZone(frame, 7, 620), 'outside');
  assert.equal(voiceZone({ ...frame, y: 320 }, 180, 220.5), 'cancel');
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

test('an outbox cleared by a previously successful send reopens as an empty slot', () => {
  assert.equal(parseVoicePending(null), null);
  assert.equal(parseVoicePending('null'), null);
  assert.equal(parseVoicePending('not-json'), null);
  assert.equal(parseVoicePending('{}'), null);
  const valid = { voiceId: 'bc11996f-d68c-402c-9e9d-5e3038f8e679', uri: 'file:///private/voice.m4a', bytes: 8111, durationMs: 1900 };
  assert.deepEqual(parseVoicePending(JSON.stringify(valid)), valid);
  assert.equal(parseVoicePending(JSON.stringify({ ...valid, bytes: 0 })), null);
});

test('voice messages preserve a bounded and strictly increasing short-duration width', () => {
  const widths = [1, 2, 4, 10, 30, 60].map((seconds) => voiceBubbleWidth(seconds * 1000));
  assert.deepEqual(widths, [72, 84, 102, 135, 185, 220]);
  assert.equal(voiceBubbleWidth(0), 72);
  assert.equal(voiceBubbleWidth(Infinity), 72);
  assert.equal(voiceBubbleWidth(90_000), 220);
});
