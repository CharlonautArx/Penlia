import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text } from 'react-native';
import { Icon } from '../../../components/ui';
import { apiOrigin } from '../../../services/api';
import { useSession } from '../../../services/session';
import { colors, space, type } from '../../../theme';
import type { MessageLongPress } from '../record-model';
import { useChatBubbleInk } from '../bubble-ink';
import { durationLabel, voiceBubbleWidth, type VoiceMedia } from './model';
import { canPlayVoice, playVoiceWithTicket, voicePlaybackTicket } from './audio-session';

export function VoiceBubble({ durationMs, uri, media, load, onLongPress }: {
  durationMs: number; uri?: string; media?: VoiceMedia; load?: () => Promise<string>; onLongPress?: MessageLongPress;
}) {
  const { session } = useSession();
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const focused = useIsFocused();
  const ink = useChatBubbleInk() ?? colors.text;
  const assigned = useRef(false);
  const live = useRef(false);
  const busy = useRef(false);
  const [failure, setFailure] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    live.current = focused;
    function pause() {
      try { player.pause(); } catch { /* The native player can be released during navigation. */ }
    }
    const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') pause(); });
    if (!focused) pause();
    return () => { live.current = false; sub.remove(); pause(); };
  }, [focused, player]);

  async function toggle() {
    if (busy.current || !live.current) return;
    if (status.playing) { player.pause(); return; }
    const ticket = voicePlaybackTicket();
    if (ticket === undefined) return;
    busy.current = true;
    setFailure(false);
    try {
      if (!assigned.current || status.error) {
        setLoading(true);
        const local = uri ?? media?.demoUri ?? await load?.();
        if (!live.current || AppState.currentState !== 'active') return;
        if (local) player.replace(local);
        else if (media && session?.token) player.replace({
          uri: apiOrigin() + '/v1/moment-media/' + encodeURIComponent(media.id),
          headers: { Authorization: 'Bearer ' + session.token },
        });
        else throw new Error('语音暂不可用。');
        assigned.current = true;
      }
      if (status.didJustFinish || status.duration > 0 && status.currentTime >= status.duration - 0.05) await player.seekTo(0);
      if (!live.current || AppState.currentState !== 'active') return;
      if (!canPlayVoice(ticket)) return;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: false,
        interruptionMode: 'mixWithOthers' });
      if (!live.current || AppState.currentState !== 'active') return;
      playVoiceWithTicket(ticket, () => player.play(), () => {
        try { player.pause(); } catch { /* Released by Expo. */ }
      });
    } catch {
      if (live.current) setFailure(true);
      assigned.current = false;
    } finally {
      busy.current = false;
      if (live.current) setLoading(false);
    }
  }

  const clock = durationLabel(status.playing ? status.currentTime * 1000 : durationMs);
  const unavailable = failure || !!status.error;
  const action = status.playing ? '暂停语音' : unavailable ? '重试语音' : '播放语音';
  return <Pressable accessibilityRole="button" accessibilityLabel={action + ' ' + durationLabel(durationMs)}
    accessibilityState={{ busy: loading }} onPress={() => void toggle()} onLongPress={onLongPress} style={[local.row, { width: voiceBubbleWidth(durationMs) }]}>
    <Icon name={status.playing ? 'pause' : 'play'} size={18} color={ink} />
    <Text style={[local.label, { color: ink }]}>{loading ? '正在读取…' : unavailable ? '点按重试' : clock}</Text>
  </Pressable>;
}

const local = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: '100%', minHeight: 34, paddingRight: space.xs },
  label: { ...type.support, fontVariant: ['tabular-nums'] },
});
