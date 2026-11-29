import { Asset } from 'expo-asset';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { palette, type } from '../../../theme';
import { penliliPoses, type PenliliStageProps } from './types';

type NoAdditionalWebViewProps = Record<never, never>;
const sceneFile = require('../../../../assets/penlili/mobile.html') as number;

export function Stage(props: PenliliStageProps) {
  const { dark, reduced, eco, sound, funded, fed, rejected, pose, onReady, onFeed, onReaction } = props;
  const focus = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [uri, setUri] = useState<string>();
  const [failure, setFailure] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const web = useRef<WebView<NoAdditionalWebViewProps>>(null);
  const config = useMemo(() => ({ type: 'config', dark, reduced, eco, sound, funded, playing: focus && foreground }),
    [dark, reduced, eco, sound, funded, focus, foreground]);
  const colors = palette[dark ? 'dark' : 'light'];
  const source = useMemo(() => uri ? { uri } : undefined, [uri]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    let alive = true;
    void Asset.loadAsync(sceneFile).then(([asset]) => {
      if (!alive) return;
      if (asset.localUri?.startsWith('file://')) setUri(asset.localUri);
      else setFailure(true);
    }).catch(() => { if (alive) setFailure(true); });
    return () => { alive = false; };
  }, [attempt]);
  useEffect(() => {
    if (ready || failure || !focus || !foreground || !uri) return;
    const deadline = setTimeout(() => setFailure(true), 15_000);
    return () => clearTimeout(deadline);
  }, [ready, failure, focus, foreground, uri, attempt]);
  useEffect(() => { onReady(ready && !failure); }, [ready, failure, onReady]);
  function deliver(command: object) {
    web.current?.injectJavaScript('window.Penlili?.receive(' + JSON.stringify(command) + '); true;');
  }
  useEffect(() => { if (ready && !failure) deliver(config); }, [config, ready, failure]);
  useEffect(() => { if (fed) deliver({ type: 'feed-accepted' }); }, [fed]);
  useEffect(() => { if (rejected) deliver({ type: 'feed-refused' }); }, [rejected]);
  useEffect(() => { if (pose) deliver({ type: 'pose', name: pose.name }); }, [pose]);

  function fail() {
    setReady(false);
    setFailure(true);
  }
  function handle(event: WebViewMessageEvent) {
    const raw = event.nativeEvent.data;
    if (raw.length > 256) return;
    let data: { type?: string; value?: unknown };
    try { data = JSON.parse(raw); } catch { return; }
    if (!data || typeof data !== 'object') return;
    if (data.type === 'ready') { setReady(true); deliver(config); }
    else if (data.type === 'error') fail();
    else if (focus && foreground && !failure && ready) {
      if (data.type === 'feed') onFeed();
      if (data.type === 'haptic' && !reduced) Vibration.vibrate(11);
      if (data.type === 'reaction' && typeof data.value === 'string' &&
          (Object.hasOwn(penliliPoses, data.value) || ['Feed', 'Tickle', 'HighFive'].includes(data.value))) onReaction(data.value);
    }
  }

  return <View style={StyleSheet.absoluteFill}>
    {source && !failure && <WebView<NoAdditionalWebViewProps> ref={web} key={attempt} source={source} containerStyle={surface.transparent}
      style={surface.transparent} accessibilityLabel={ready ? 'Penlili 三维互动区' : '正在加载小宠物'}
      scrollEnabled={false} nestedScrollEnabled overScrollMode="never"
      javaScriptEnabled domStorageEnabled={false} cacheEnabled={false} sharedCookiesEnabled={false}
      allowFileAccess allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      originWhitelist={['file://*','about:blank']} setSupportMultipleWindows={false}
      mixedContentMode="never" onShouldStartLoadWithRequest={request => request.url === uri || request.url === 'about:blank'}
      onMessage={handle} onError={fail} onRenderProcessGone={fail} onContentProcessDidTerminate={fail} />}
    {!ready && !failure && <View pointerEvents="none" style={surface.message}>
      <ActivityIndicator accessibilityLabel="正在加载小宠物" color={colors.ink} />
    </View>}
    {failure && <View style={surface.message}>
      <Text style={[type.support, { color: colors.muted }]}>暂时无法显示 3D 角色</Text>
      <Pressable accessibilityRole="button" style={surface.retry} onPress={() => {
        setFailure(false);
        setReady(false);
        setAttempt(value => value + 1);
      }}><Text style={[type.support, { color: colors.ink }]}>重新加载</Text></Pressable>
    </View>}
  </View>;
}

const surface = StyleSheet.create({
  transparent: { backgroundColor: 'transparent', flex: 1 },
  message: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', gap: 8 },
  retry: { paddingHorizontal: 20, paddingVertical: 12 },
});
