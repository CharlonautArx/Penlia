import type { VoiceClip } from '../../media/protocol';

export const minimumVoiceMs = 350;
export const maximumVoiceMs = 60_000;
export const maximumVoiceBytes = 1024 * 1024;
export const cancelDiameter = 50;
export const cancelGap = 12;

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
