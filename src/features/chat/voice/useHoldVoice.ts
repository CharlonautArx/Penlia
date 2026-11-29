import { requireOptionalNativeModule } from 'expo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRecordingPermissionsAsync, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, findNodeHandle, Platform, type TextInput, type View } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { measure, useAnimatedRef, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAppearance } from '../../../components/appearance';
import { useLocalDocument } from '../../local/document';
import { UnknownDelivery, type VoiceClip } from '../../media/messages';
import { stopVoicePlayback } from './VoiceBubble';
import { cancelDiameter, cancelGap, maximumVoiceBytes, maximumVoiceMs, minimumVoiceMs, voiceLevel, voiceZone, type HoldFrame, type VoicePending } from './model';

export type VoiceDelivery = {
  key: string; account: string; send: (voice: VoiceClip) => Promise<void>; keepLocal?: boolean;
  disabled?: boolean;
};

const settings = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, sampleRate: 44100, bitRate: 64000, isMeteringEnabled: true };
const nativeVoice = Platform.OS === 'android' ? requireOptionalNativeModule<{
  bind: (id: string, editor: number, controls: number, delay: number, diameter: number, gap: number) => Promise<boolean>;
  unbind: (id: string) => Promise<void>;
  addListener: (event: 'onHold', callback: (event: { id: string; phase: 'start' | 'hover' | 'leave' | 'send' | 'cancel' }) => void) => { remove: () => void };
}>('PenliaVoiceGesture') : null;
const activateAfterLongPress = 360;
const barCount = 25;
const quietBars = Array<number>(barCount).fill(0);
let mic: object | undefined;

type Capture = {
  prepared: boolean; stopped: boolean; requested: boolean; started?: number;
  meter?: ReturnType<typeof setInterval>; limit?: ReturnType<typeof setTimeout>;
};

function remove(uri?: string | null) {
  if (!uri?.startsWith('file://')) return;
  try { const file = new File(uri); if (file.exists) file.delete(); } catch { /* A missing cache file is already clean. */ }
}

export function useHoldVoice(editor: RefObject<ComponentRef<typeof TextInput> | null>, delivery?: VoiceDelivery) {
  const { reduced } = useAppearance();
  const screenFocused = useIsFocused();
  const { account, key } = delivery ?? {};
  const storedKey = delivery && 'penlia.chat-voice.pending.v1.' + encodeURIComponent(delivery.account) + '.' + delivery.key;
  const draft = useLocalDocument<VoicePending | null>(storedKey, async () => {
    const value = storedKey && await AsyncStorage.getItem(storedKey);
    if (!value) return null;
    const entry = JSON.parse(value) as VoicePending;
    if (!account || typeof entry.voiceId !== 'string' || !/^[\da-f-]{36}$/i.test(entry.voiceId)) return null;
    const file = new File(new Directory(Paths.document, 'penlia-chat-voice', encodeURIComponent(account)), entry.voiceId + '.m4a');
    if (entry.uri !== file.uri || !file.exists) return null;
    return entry;
  });
  const [error, setError] = useState('');
  const [held, setHeld] = useState(false);
  const [sending, setSending] = useState(false);
  const active = useRef<Capture | undefined>(undefined);
  const saving = useRef(false);
  const onRecorderError = useRef(() => {});
  const sendingRef = useRef(false);
  const focused = useRef(false);
  const latest = useRef(delivery);
  latest.current = delivery;
  const recorder = useAudioRecorder(settings, (status) => { if (status.hasError) onRecorderError.current(); });
  const controls = useAnimatedRef<View>();
  const frame = useSharedValue<HoldFrame>({ x: 0, y: 0, width: 0, height: 0 });
  const inGesture = useSharedValue(false);
  const morph = useSharedValue(0);
  const cancelGlow = useSharedValue(0);
  const cancelHit = useSharedValue(false);
  const levels = useSharedValue(quietBars);

  function resetVisual() {
    inGesture.value = false;
    morph.value = withTiming(0, { duration: reduced ? 0 : 170 });
    cancelGlow.value = 0;
    cancelHit.value = false;
    levels.value = quietBars;
    if (focused.current) setHeld(false);
  }

  async function send(clip: VoiceClip) {
    if (sendingRef.current || !latest.current || !focused.current || AppState.currentState !== 'active') return;
    sendingRef.current = true;
    setSending(true);
    setError('');
    const target = latest.current;
    try {
      // Persist the delivery state before invoking a network or SDK transport.
      await draft.save(() => ({ ...clip, uncertain: true }));
      try { await target.send(clip); }
      catch (error) {
        if (!(error instanceof UnknownDelivery)) await draft.save(() => clip);
        throw error;
      }
      await draft.save(() => null);
      if (!target.keepLocal) remove(clip.uri);
    } catch (failure) {
      if (focused.current) setError(failure instanceof Error ? failure.message : '语音未发送，可重试。');
    } finally {
      sendingRef.current = false;
      if (focused.current) setSending(false);
    }
  }

  async function stop(attempt: Capture, deliver: boolean) {
    if (attempt.stopped || !attempt.prepared) return;
    attempt.stopped = true;
    clearInterval(attempt.meter);
    clearTimeout(attempt.limit);
    let temporary: string | null = null;
    let durable: string | undefined;
    let clip: VoiceClip | undefined;
    try {
      const status = recorder.getStatus();
      const durationMs = status.durationMillis;
      temporary = recorder.uri ?? status.url;
      await recorder.stop();
      temporary = recorder.uri ?? temporary;
      if (!deliver || !attempt.started || !status.isRecording || !temporary || !account) return;
      if (durationMs < minimumVoiceMs || durationMs > maximumVoiceMs + 1000) {
        if (focused.current) setError('按住久一点，再发送语音。');
        return;
      }
      const input = new File(temporary);
      const bytes = input.size;
      if (!input.exists || !bytes || bytes > maximumVoiceBytes) throw new Error('这段录音不可用，请重新录制。');
      const folder = new Directory(Paths.document, 'penlia-chat-voice', encodeURIComponent(account));
      folder.create({ intermediates: true, idempotent: true });
      const voiceId = randomUUID();
      const output = new File(folder, voiceId + '.m4a');
      durable = output.uri;
      await input.copy(output);
      if (!output.exists || output.size !== bytes) throw new Error('未能完整保存录音。');
      clip = { voiceId, uri: durable, bytes, durationMs: Math.round(durationMs) };
    } catch {
      remove(durable);
      if (focused.current && deliver) setError('录音未能保存，请重新录制。');
    } finally {
      remove(temporary);
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      if (mic === attempt) mic = undefined;
    }
    if (clip) {
      saving.current = true;
      // A release followed by navigation must retain the file for retry.
      try { await draft.save(() => clip!); }
      catch {
        remove(clip.uri);
        if (focused.current) setError('无法保存本机语音。');
        return;
      } finally { saving.current = false; }
      await send(clip);
    }
  }

  function finish(deliver: boolean) {
    const attempt = active.current;
    resetVisual();
    if (!attempt || !attempt.requested) return;
    attempt.requested = false;
    active.current = undefined;
    if (attempt.prepared) void stop(attempt, deliver && focused.current && AppState.currentState === 'active');
  }

  const cancelRef = useRef(() => finish(false));
  cancelRef.current = () => finish(false);
  onRecorderError.current = () => {
    if (!active.current) return;
    finish(false);
    if (focused.current) setError('录音已中断。');
  };
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setHeld(false);
    setSending(sendingRef.current);
    return () => { focused.current = false; cancelRef.current(); };
  }, [key]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') cancelRef.current(); });
    return () => sub.remove();
  }, []);

  async function begin() {
    if (!focused.current || AppState.currentState !== 'active' || active.current || mic || saving.current || draft.getLatest() || sendingRef.current || !latest.current || latest.current.disabled) {
      resetVisual();
      return;
    }
    const attempt: Capture = { prepared: false, stopped: false, requested: true };
    active.current = attempt;
    mic = attempt;
    const stillHeld = () => attempt.requested && active.current === attempt && focused.current && AppState.currentState === 'active';
    setError('');
    try {
      const permission = await getRecordingPermissionsAsync();
      if (!stillHeld()) return;
      if (!permission.granted) {
        finish(false);
        const result = permission.canAskAgain ? await requestRecordingPermissionsAsync() : permission;
        if (focused.current) setError(result.granted ? '麦克风已就绪，再按住输入框即可录音。' : '麦克风权限未开启，可在系统设置中授权。');
        return;
      }
      stopVoicePlayback();
      await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: false, shouldPlayInBackground: false, interruptionMode: 'doNotMix' });
      if (!stillHeld()) return;
      await recorder.prepareToRecordAsync();
      attempt.prepared = true;
      if (!stillHeld()) return;
      recorder.record({ forDuration: maximumVoiceMs / 1000 });
      attempt.started = Date.now();
      setHeld(true);
      attempt.meter = setInterval(() => {
        try {
          const status = recorder.getStatus();
          if (status.mediaServicesDidReset || !status.isRecording && Date.now() - attempt.started! > 240) {
            finish(false);
            if (focused.current) setError('录音已中断。');
            return;
          }
          const level = voiceLevel(status.metering);
          levels.value = [...levels.value.slice(1), level];
        } catch { finish(false); }
      }, 70);
      attempt.limit = setTimeout(() => {
        finish(false);
        if (focused.current) setError('录音已达到 60 秒上限，请分段录制。');
      }, maximumVoiceMs);
    } catch {
      finish(false);
      if (focused.current) setError('暂时无法使用麦克风，请稍后重试。');
    } finally {
      if (!stillHeld() || !attempt.started) {
        if (attempt.prepared) await stop(attempt, false);
        else {
          await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
          if (mic === attempt) mic = undefined;
        }
      }
    }
  }

  const enabled = screenFocused && !!delivery && !delivery.disabled && Platform.OS !== 'web' && !draft.loading && draft.value === null && !sending;
  const nativeHandler = useRef<(phase: 'start' | 'hover' | 'leave' | 'send' | 'cancel') => void>(() => {});
  nativeHandler.current = (phase) => {
    if (phase === 'start') {
      morph.value = withTiming(1, { duration: reduced ? 0 : 180 });
      void begin();
    } else if (phase === 'hover' || phase === 'leave') {
      cancelGlow.value = withTiming(Number(phase === 'hover'), { duration: reduced ? 0 : 110 });
    } else {
      finish(phase === 'send');
    }
  };
  useEffect(() => {
    if (!nativeVoice || !enabled) return;
    const id = randomUUID();
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const sub = nativeVoice.addListener('onHold', (event) => {
      if (!disposed && event.id === id) nativeHandler.current(event.phase);
    });
    async function bind(attempt: number) {
      const inputTag = findNodeHandle(editor.current);
      const controlsTag = findNodeHandle(controls.current);
      const attached = !!inputTag && !!controlsTag && await nativeVoice!.bind(id, inputTag, controlsTag,
        activateAfterLongPress, cancelDiameter, cancelGap).catch(() => false);
      if (!disposed && !attached && attempt < 3) retry = setTimeout(() => void bind(attempt + 1), 80);
    }
    void bind(0);
    return () => {
      disposed = true;
      clearTimeout(retry);
      sub.remove();
      void nativeVoice.unbind(id).catch(() => {});
      if (active.current) cancelRef.current();
    };
  }, [controls, editor, enabled, key]);
  const gesture = usePanGesture({
    enabled: enabled && !nativeVoice, activateAfterLongPress, maxPointers: 1, shouldCancelWhenOutside: false,
    onActivate: () => {
      'worklet';
      const box = measure(controls);
      if (!box) return;
      frame.value = { x: box.pageX, y: box.pageY, width: box.width, height: box.height };
      inGesture.value = true;
      morph.value = withTiming(1, { duration: reduced ? 0 : 180 });
      scheduleOnRN(begin);
    },
    onUpdate: (event) => {
      'worklet';
      if (!inGesture.value) return;
      const next = voiceZone(frame.value, event.absoluteX, event.absoluteY) === 'cancel';
      if (cancelHit.value !== next) {
        cancelHit.value = next;
        cancelGlow.value = withTiming(Number(next), { duration: reduced ? 0 : 110 });
      }
    },
    onDeactivate: (event) => {
      'worklet';
      if (!inGesture.value) return;
      inGesture.value = false;
      morph.value = withTiming(0, { duration: reduced ? 0 : 170 });
      scheduleOnRN(finish, !event.canceled && voiceZone(frame.value, event.absoluteX, event.absoluteY) === 'send');
    },
  });

  async function discard() {
    const clip = draft.value;
    if (!clip || sendingRef.current) return;
    try {
      await draft.save(() => null);
      if (!clip.uncertain || !latest.current?.keepLocal) remove(clip.uri);
      setError('');
    } catch { setError('暂时无法清理本机语音。'); }
  }

  return { controls, gesture, native: !!nativeVoice, morph, cancelGlow, levels, held, enabled, sending, pending: draft.value, error: error || draft.error,
    retry: () => { if (draft.value && !draft.value.uncertain) void send(draft.value); }, discard };
}
