import type { VoiceClip } from '../../media/protocol';

export const minimumVoiceMs = 350;
export const maximumVoiceMs = 60_000;
export const maximumVoiceBytes = 1024 * 1024;
export const cancelDiameter = 75;
export const cancelGap = 62;

export type VoiceMedia = { id: string; mime: 'audio/mp4'; durationMs: number; demoUri?: string };
export type HoldFrame = { x: number; y: number; width: number; height: number };
export type VoicePending = VoiceClip & { uncertain?: boolean };

export function voiceZone(frame: HoldFrame, x: number, y: number) {
  'worklet';
  const radius = cancelDiameter / 2;
  const dx = x - (frame.x + frame.width / 2);
  const dy = y - (frame.y - cancelGap - radius);
  if (dx * dx + dy * dy <= radius * radius) return 'cancel';
  if (x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height) return 'send';
  return 'outside';
}

export function voiceLevel(db: number | undefined) {
  if (db === undefined || !Number.isFinite(db)) return 0;
  return Math.max(0, Math.min(1, (db + 58) / 54));
}

export function durationLabel(durationMs: number) {
  const seconds = Math.max(1, Math.ceil(durationMs / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

// The current and legacy empty outbox encodings both describe an empty slot.
export function parseVoicePending(raw: string | null): VoicePending | null {
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const entry = value as Partial<VoicePending>;
  if (typeof entry.voiceId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(entry.voiceId)
    || typeof entry.uri !== 'string' || !entry.uri.startsWith('file://')
    || typeof entry.bytes !== 'number' || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > maximumVoiceBytes
    || typeof entry.durationMs !== 'number' || !Number.isFinite(entry.durationMs)
    || entry.durationMs < minimumVoiceMs || entry.durationMs > maximumVoiceMs + 1000
    || (entry.uncertain !== undefined && typeof entry.uncertain !== 'boolean')) return null;
  return entry as VoicePending;
}

export function voiceBubbleWidth(durationMs: number) {
  const seconds = Number.isFinite(durationMs) ? Math.max(1, Math.min(60, durationMs / 1000)) : 1;
  return Math.round(72 + 148 * Math.log1p((seconds - 1) / 4) / Math.log1p(59 / 4));
}
