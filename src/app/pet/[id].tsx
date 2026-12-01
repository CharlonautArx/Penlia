import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { useAppearance } from '../../components/appearance';
import { GlassLayer } from '../../components/material';
import { Avatar, Button, Empty, Icon, IconButton, Notice, Screen, Section, Sheet } from '../../components/ui';
import { demoPortrait } from '../../demo/visuals';
import { confirmName, defaultPetName, emptyPet, energyMeal, petMood, proposeName } from '../../features/pet/model';
import { Stage } from '../../features/pet/penlili/Stage';
import { penliliPoses, type PenliliPose } from '../../features/pet/penlili/types';
import { usePets } from '../../features/pet/store';
import { useFriends } from '../../services/friends';
import { useSession } from '../../services/session';
import { colors, radius, styles, type } from '../../theme';

const newborn = emptyPet();
const preferencesKey = 'penlia.penlili.stage.v1';
const reactions: Record<string, string> = {
  ...penliliPoses,
  Feed: '接住能量', Tickle: '被逗笑了', HighFive: '和你击掌',
};
const lightStage = ['#F9F3F6', '#EEF5F7', '#F5F0F9'] as const;
const darkStage = ['#292632', '#222D3C', '#261F30'] as const;

export default function PetScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { relationships } = useFriends();
  const { session, demoAvatarKey } = useSession();
  const { scheme, reduced } = useAppearance();
  const { height } = useWindowDimensions();
  const state = usePets();
  const friend = relationships?.find(item => item.userId === id && item.status === 'accepted');
  const pet = state.value?.[id] ?? newborn;
  const [sheet, setSheet] = useState<'name' | 'rules' | 'confirm' | 'faces'>();
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [fed, setFed] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [pose, setPose] = useState<{ name: PenliliPose; at: number }>();
  const [reaction, setReaction] = useState('');
  const [settings, setSettings] = useState({ eco: false, sound: false });
  const feedLock = useRef(false);
  const canFeed = Boolean(pet.name && pet.energy >= energyMeal.cost);

  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(preferencesKey).then(value => {
      if (!live || !value) return;
      const saved = JSON.parse(value);
      setSettings({ eco: saved?.eco === true, sound: saved?.sound === true });
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  function flip(key: 'eco' | 'sound') {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    void AsyncStorage.setItem(preferencesKey, JSON.stringify(next)).catch(() => setFeedback('本次偏好已生效，稍后可重试保存。'));
  }
  function startNaming() {
    setName(pet.proposal?.name ?? pet.name ?? '');
    setSheet('name');
  }
  function submitName() {
    state.mutate(id, item => proposeName(item, name, Date.now()));
    setSheet(undefined);
  }
  async function feed() {
    if (feedLock.current) return;
    if (!ready || !canFeed) {
      setRejected(value => value + 1);
      return;
    }
    feedLock.current = true;
    setSending(true);
    setFeedback('');
    try {
      const accepted = await state.feed(id, randomUUID());
      if (accepted) {
        setFed(value => value + 1);
        setFeedback((pet.name ?? defaultPetName) + ' 收到了一团聊天能量');
      } else {
        setRejected(value => value + 1);
      }
    } catch {
      setRejected(value => value + 1);
      setFeedback('能量没有扣除，请再试一次。');
    } finally {
      feedLock.current = false;
      setSending(false);
    }
  }

  return <Screen title="共同小宠物" back={() => router.canGoBack() ? router.back() : router.replace('/')}
    actions={<IconButton label="小宠物规则" icon="information-circle-outline" onPress={() => setSheet('rules')} />}>
    {state.error && <Notice action="重试" onAction={state.retry}>{state.error}</Notice>}
    {state.value && friend && session ? <>
      <View style={local.hero}>
        <LinearGradient colors={scheme === 'dark' ? darkStage : lightStage}
          style={[local.art, { height: Math.max(325, Math.min(472, Math.round(height * .53))) }]}>
          <Stage dark={scheme === 'dark'} reduced={reduced} eco={settings.eco} sound={settings.sound}
            funded={canFeed} fed={fed} rejected={rejected} pose={pose} onFeed={() => void feed()}
            onReady={setReady} onReaction={setReaction} />
          <View pointerEvents="none" style={local.wordMark}>
            <Text style={local.brand}>{defaultPetName}</Text>
          </View>
        </LinearGradient>
        <View style={local.heroCaption}>
          <View style={styles.grow}>
            <Text accessibilityRole="header" style={local.name}>{pet.name ?? defaultPetName}</Text>
            <Text style={styles.muted} accessibilityLiveRegion="polite">
              {reaction && reactions[reaction] ? reactions[reaction] : pet.name ? petMood(pet) : '等待你们一起起名'}
            </Text>
          </View>
          <View style={local.partners}>
            <Avatar userId={session.user.id} name={session.user.name} source={demoPortrait(demoAvatarKey ?? session.user.username)} size={32} />
            <View style={local.second}><Avatar userId={friend.userId} name={friend.name} source={demoPortrait(friend.username)} size={32} /></View>
          </View>
        </View>
      </View>
      {pet.name && <View style={local.control}>
        <GlassLayer roundness={radius.surface} />
        <View style={styles.grow}>
          <Text style={styles.small}>聊天能量 · 本机体验</Text>
          <Text style={local.balance} accessibilityLabel={'剩余聊天能量 ' + pet.energy + ' 点'}>{pet.energy} 点</Text>
        </View>
        <Button label={'喂食 · ' + energyMeal.cost + ' 点'} icon="sparkles-outline"
          variant="soft" disabled={!ready || !canFeed || sending} onPress={() => void feed()} />
      </View>}
      {!!feedback && <Notice>{feedback}</Notice>}
      {pet.proposal ? <View style={styles.card}>
        <Section title={pet.name ? '改名提议' : '命名提议'} />
        <Text style={styles.body}>「{pet.proposal.name}」等待 {friend.name} 确认。</Text>
        <View style={local.inline}>
          <Button label="模拟好友确认" variant="soft" onPress={() => setSheet('confirm')} />
          <Button label="撤回提议" variant="quiet" onPress={() => state.mutate(id, item => ({ ...item, proposal: undefined }))} />
        </View>
      </View> : !pet.name ? <View style={styles.card}>
        <Section title="一起起个名字" />
        <Text style={styles.muted}>你和 {friend.name} 都点头之后，名字才会生效。</Text>
        <Button label="提议名字" icon="create-outline" variant="soft" onPress={startNaming} />
      </View> : null}
      <View style={[local.activity, local.inline]}>
        <Button label="看看其他表情" variant="quiet" disabled={!ready} onPress={() => setSheet('faces')} />
        {pet.name && !pet.proposal && <Button label="提议改名" variant="quiet" onPress={startNaming} />}
        <Button label="回到双人聊天" variant="quiet" icon="chatbubble-outline" onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace({ pathname: '/chat/[id]', params: { id } });
        }} />
      </View>
    </> : <Empty busy={state.loading || !relationships} icon="heart-outline">
      {state.loading || !relationships ? '正在读取共同宠物…' : '只有已添加的好友可以一起养宠物。'}
    </Empty>}
    {sheet === 'rules' && <Sheet title="一起养的小规则" onClose={() => setSheet(undefined)}>
      <Text style={styles.body}>想起它时，就来看看。聊天隔了几天，回来还是原来的它。</Text>
      <Text style={styles.body}>体验版在本机根据双方收发事件攒能量。两分钟最多计一轮，每 24 小时最多四轮，每轮 4 点。余额最多 99 点。</Text>
      <Text style={styles.body}>取名和改名都由另一位好友确认，当前由本机模拟。</Text>
      <Button label={settings.eco ? '画质 · 轻量' : '画质 · 标准'} variant="soft" onPress={() => flip('eco')} />
      <Button label={settings.sound ? '趣味音效 · 已开启' : '趣味音效 · 已关闭'} variant="soft" onPress={() => flip('sound')} />
      {pet.name && <Button label="模拟好友回复" variant="quiet" disabled={pet.waiting?.side !== 'mine'}
        onPress={() => state.simulateResponse?.(id, '收到啦，回头见面再接着聊 🌿')} />}
    </Sheet>}
    {sheet === 'faces' && <Sheet title={`看看 ${pet.name ?? defaultPetName} 的表情`} onClose={() => setSheet(undefined)}>
      <View style={local.inline}>
        {Object.entries(penliliPoses).map(([key, label]) => <Pressable key={key} accessibilityRole="button"
          style={local.face} onPress={() => { setPose({ name: key as PenliliPose, at: Date.now() }); setSheet(undefined); }}>
          <Text style={styles.strong}>{label}</Text>
          <Icon name="chevron-forward" size={13} color={colors.quiet} />
        </Pressable>)}
      </View>
    </Sheet>}
    {sheet === 'name' && <Sheet title={pet.name ? '提议改名' : '提议名字'} onClose={() => setSheet(undefined)}>
      <Text style={styles.muted}>{friend?.name} 确认后，新名字才会生效。</Text>
      <TextInput accessibilityLabel="宠物名字" style={styles.input} value={name} onChangeText={setName}
        placeholder="一起想个名字" placeholderTextColor={colors.quiet} maxLength={32} />
      <Button label="提出名字" variant="soft"
        disabled={!name.trim() || Array.from(name.trim()).length > 16 || name.trim() === pet.name || name.trim() === pet.proposal?.name}
        onPress={submitName} />
    </Sheet>}
    {sheet === 'confirm' && pet.proposal && <Sheet title="模拟好友确认" onClose={() => setSheet(undefined)}>
      <Text style={styles.body}>以 {friend?.name} 的模拟身份确认「{pet.proposal.name}」。</Text>
      <Button label="确认名字" variant="soft" onPress={() => {
        state.mutate(id, item => confirmName(item, Date.now(), true));
        setSheet(undefined);
      }} />
    </Sheet>}
  </Screen>;
}

const local = StyleSheet.create({
  hero: { borderRadius: radius.surface, backgroundColor: colors.panel, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border, overflow: 'hidden' },
  art: { overflow: 'hidden' },
  wordMark: { position: 'absolute', top: 12, left: 15 },
  brand: { ...type.support, fontWeight: '700', color: colors.ink, letterSpacing: 0.5 },
  heroCaption: { ...styles.row, paddingHorizontal: 15, paddingVertical: 11 },
  name: { ...type.title, color: colors.text },
  partners: { flexDirection: 'row', alignItems: 'center' },
  second: { marginLeft: -7, borderWidth: 2, borderColor: colors.panel, borderRadius: 17 },
  inline: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  control: { ...styles.card, ...styles.row, position: 'relative', overflow: 'hidden', padding: 12 },
  balance: { ...type.title, color: colors.ink, fontVariant: ['tabular-nums'] },
  activity: { alignItems: 'center' },
  face: { ...styles.row, minHeight: 48, width: '47%', paddingHorizontal: 12, justifyContent: 'space-between',
    backgroundColor: colors.backdrop, borderRadius: radius.control },
});
