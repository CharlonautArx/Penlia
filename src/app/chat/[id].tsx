import { VoiceBubble } from '../../features/chat/voice/VoiceBubble';
import type { VoiceClip } from '../../features/media/protocol';
import { callCaption } from '../../features/calls/record';
import { useCallRecords } from '../../features/calls/records';
import { useChatBubbleInk } from '../../features/chat/bubble-ink';
import { GlassFooter } from '../../components/focused-glass';
import { parsePlaceCard } from '../../features/play/place-card-model';
import { GatheringMessage, type ChatInvitation } from '../../features/chat/GatheringMessage';
import { useRecord } from '../../features/social/ui';
import { useDirectory } from '../../features/friends/store';
import { useFontScale } from '../../components/Typography';
import { useHistoryJump } from '../../features/chat/history';
import { useRecalls } from '../../features/chat/recalls';
import { applyRecalls, canRecall, recalledCaption, recalledQuote, recallWindow } from '../../features/chat/recall-model';
import { fetchPeerPage, mergePeerRows } from '../../features/chat/peer-data';
import { PeerFile } from '../../features/media/PeerFile';
import type { MessageLongPress } from '../../features/chat/record-model';
import { ManagementUI, QuotePreview, RecordLink, SelectionBar, SelectionCheck, useMessageManagement, type ManagedMessage } from '../../features/chat/MessageManagement';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View, type ListRenderItem } from 'react-native';
import type { ChatMessage } from 'react-native-chat-sdk';

import { Avatar, Button, Empty, Icon, IconButton, Notice, Sheet } from '../../components/ui';
import { PetShortcut } from '../../features/pet/mark';
import { demoPortrait } from '../../demo/visuals';
import { useDemo } from '../../demo/state';
import { errorMessage, type Relationship } from '../../services/api';
import { useFriends } from '../../services/friends';
import { StickerPanel } from '../../features/stickers/StickerPanel';
import { appendOfficialSticker, encodeOfficialDraft } from '../../features/stickers/catalog';
import { isBuiltInStickerOnly } from '../../features/stickers/wire';
import { MessageMarks, NoReply } from '../../features/media/NoReply';
import { PeerVideo } from '../../features/media/PeerVideo';
import { MomentVideo, persistGalleryVideo, readGalleryVideo } from '../../features/moments/media';
import { ReportForm, ReportSelectionBar, useReportSelection } from '../../features/social/ReportSheet';
import { Moon } from '../../features/media/Moon';
import { ImageBubble } from '../../features/media/ImageBubble';
import { LocationBubble, LocationComposer } from '../../features/media/LocationCard';
import { deliverPeerMessage, fetchAttachment, readPeerMessage, summaryOf, SendRejected, UnknownDelivery, type PendingMessage, type RichMessage } from '../../features/media/messages';
import { isGalleryVideo, pickGallery, preparePhoto, validatePhoto } from '../../features/media/picker';
import { removeSpaceMedia, useLocalPhotoUri } from '../../features/space/media';
import { imUserId, useIm } from '../../services/im';
import { useSession } from '../../services/session';
import { colors, radius, space, styles, touch } from '../../theme';
import { ChatBubble, ChatTimestamp, MessageBody, MessageComposer, chatLayout, isTextMessageBody, startsMessageBlock } from '../../features/chat/ui';
import { useConversationPreferences } from '../../features/chat/useConversationPreferences';
import { ChatViewport } from '../../features/chat/Viewport';
import { PeerChatFog } from '../../features/chat/PeerChatFog';
import { PeerSendMenu, type PeerSendOptions } from '../../features/chat/PeerSendMenu';

const headerHeight = 54;
const slowPhotoThreshold = 450;
const noMarkers = {};
const noInvitations: ChatInvitation[] = [];
type QueuedMedia = { id: string; value: Extract<PendingMessage, { kind: 'image' | 'video' }> };

function sameAttachment(first: PendingMessage, second: PendingMessage) {
  if (first.kind === 'image' && second.kind === 'image') return first.photoId === second.photoId;
  if (first.kind === 'video' && second.kind === 'video')
    return first.videoId ? first.videoId === second.videoId : first.uri === second.uri;
  return false;
}
type ShownMessage = ReturnType<typeof applyRecalls<RichMessage>>[number];
const isRecalled = (message: ShownMessage): message is Extract<ShownMessage, {kind:'recalled'}> =>
  'kind' in message && message.kind === 'recalled';
const messageKey = (message: ShownMessage) => message.id;

function CallHistoryLine({ text, video, mine, simulated }: { text: string; video: boolean; mine: boolean; simulated: boolean }) {
  const color = useChatBubbleInk() ?? colors.text;
  return <View style={[styles.row, { gap: space.xs, flexDirection: mine ? 'row-reverse' : 'row' }]}>
    <Icon name={video ? 'videocam-outline' : 'call-outline'} size={19} color={color} />
    <View style={{ flexShrink: 1 }}>
      <Text style={[styles.body, { color }]}>{text}</Text>
      {simulated && <Text style={[styles.small, { color }]}>本机模拟</Text>}
    </View>
  </View>;
}

function EmptyConversation() {
  return <View style={chatLayout.inverted}><Empty>还没有消息，可以先打个招呼。</Empty></View>;
}

function Conversation({ person, initialDraft, chromeHeight }: { person: Relationship; initialDraft: string; chromeHeight: number }) {
  const { session, request } = useSession();
  const demo = useDemo();
  const [invitationLimit, setInvitationLimit] = useState(40);
  const { data: chatInvitations } = useRecord<{ invitations: ChatInvitation[]; more: boolean }>(
    '/p1/gathering-chat/' + person.userId + '?limit=' + invitationLimit, 12000);
  const invitationRows = chatInvitations?.invitations ?? noInvitations;
  const localInvitations = useMemo(() => invitationRows.map((gathering) => ({
    id: 'gathering:' + gathering.id, timestamp: Date.parse(gathering.sentAt),
    text: '约局邀请 · ' + gathering.title, mine: gathering.mine, gathering,
  })), [invitationRows]);
  const markDemoRead = demo?.markRead;
  const { value: preferences, clearManualUnread } = useConversationPreferences();
  const preferencesReady = !!preferences;
  useFocusEffect(useCallback(() => {
    if (preferencesReady) clearManualUnread(person.userId);
  }, [clearManualUnread, person.userId, preferencesReady]));
  const demoText = demo?.messages[person.userId];
  const demoMedia = demo?.media[person.userId];
  const isDemo = !!demo;
  const shownMessages = useMemo(() => isDemo ? [...(demoText ?? []), ...(demoMedia ?? [])]
    .sort((a, b) => b.timestamp - a.timestamp) : undefined, [demoMedia, demoText, isDemo]);
  const { connection, online, status, revision, retry, changed } = useIm();
  const [draft, setDraft] = useState(initialDraft);
  const encodedDraft = encodeOfficialDraft(draft.trim());
  const [picker, setPicker] = useState<'emoji' | 'attachments' | 'location'>();
  const [sendError, setSendError] = useState(false);
  const [messages, setMessages] = useState<RichMessage[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [actionError, setActionError] = useState('');
  const [sending, setSending] = useState(false);
  const [mediaQueue, setMediaQueue] = useState<QueuedMedia[]>([]);
  const [previewId, setPreviewId] = useState<string>();
  const currentMedia = (mediaQueue.find(({ id }) => id === previewId) ?? mediaQueue[0])?.value;
  const photo = currentMedia?.kind === 'image' ? currentMedia : undefined;
  const video = currentMedia?.kind === 'video' ? currentMedia : undefined;
  const [quiet,setQuiet]=useState(false);
  const [noReply,setNoReply]=useState(false);
  const [composerHeight, setComposerHeight] = useState(0);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [sendOptions, setSendOptions] = useState<PeerSendOptions>({ silent: false, noReply: false });
  const closeSendMenu = useCallback(() => setSendMenuOpen(false), []);
  const savedVideoUri = useLocalPhotoUri(video?.videoId);
  const videoUri = video?.uri ?? savedVideoUri;
  const report = useReportSelection(session?.user.id, person.userId, '/chat/[id]');
  const manage = useMessageManagement('peer:' + person.userId);
  const recalls = useRecalls();
  const markers = recalls.peers[person.userId] ?? noMarkers;
  const jumps = useHistoryJump();
  const [position, setPosition] = useState<string>();
  const [window, setWindow] = useState<RichMessage[]>();
  const list = useRef<FlatList<ShownMessage>>(null);
  const searchJump = useRef<string | undefined>(undefined);
  const retries = useRef(0);
  useFocusEffect(useCallback(() => {
    const target = jumps?.current[person.userId];
    if (!target || !jumps) return;
    delete jumps.current[person.userId];
    searchJump.current = target.id;
    retries.current = 0;
    setWindow(target.window);
    setPosition(target.id);
  }, [jumps, person.userId]));
  const batch=useRef(false);
  const preparingPhoto = useRef(false);
  const [photoLocked, setPhotoLocked] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [transferProgress, setTransferProgress] = useState<number>();
  const voiceRetry = useRef<{ id: string; original: ChatMessage } | undefined>(undefined);
  const pending = useRef<{ value: PendingMessage; original?: ChatMessage; uncertain?: boolean } | undefined>(undefined);
  const sendGuard = useRef(false);
  const photoUri = useLocalPhotoUri(photo?.photoId);
  const ownUsername = session ? imUserId(session.user.id) : '';
  const peer = imUserId(person.userId);

  const merge = useCallback((incoming: ChatMessage[]) => {
    if (!connection) return;
    setMessages((current) => mergePeerRows(current, incoming.flatMap((item) => {
      const row = readPeerMessage(connection, item, ownUsername, peer);
      return row ? [row] : [];
    })));
  }, [connection, ownUsername, peer]);

  useFocusEffect(useCallback(() => {
    markDemoRead?.(person.userId);
  }, [markDemoRead, person.userId]));

  useFocusEffect(useCallback(() => {
    if (!connection) return;
    let active = true;
    const { sdk, client } = connection;
    const manager = client.chatManager;
    const convType = sdk.ChatConversationType.PeerChat;
    async function loadLocal() {
      try {
        const conversation = await manager.getConversation(peer, convType);
        if (!conversation || !active) return;
        const local = await manager.getMsgs({ convId: peer, convType, startMsgId: '', loadCount: 50 });
        if (!active) return;
        merge(local);
        if (await conversation.getUnreadCount() > 0 && active) {
          await manager.clearConversationUnreadMessageCount(peer);
          if (active) changed();
        }
      } catch {
        if (active) setActionError('暂时无法读取本机消息。');
      }
    }
    void loadLocal();
    return () => { active = false; };
  }, [changed, connection, merge, peer, revision]));

  const fetchHistory = useCallback(async (after?: string) => {
    if (!connection || !online) return;
    return fetchPeerPage(connection, peer, after);
  }, [connection, online, peer]);

  useEffect(() => {
    let active = true;
    void fetchHistory().then((page) => {
      if (!active || !page) return;
      merge(page.list ?? []);
      setCursor(page.cursor || undefined);
      setHistoryError('');
    }).catch(() => { if (active) setHistoryError('暂时无法加载环信历史消息。'); });
    return () => { active = false; };
  }, [fetchHistory, merge]);

  async function loadOlder() {
    if (!cursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await fetchHistory(cursor);
      if (!page) return;
      merge(page.list ?? []);
      setCursor(page.cursor && page.cursor !== cursor ? page.cursor : undefined);
      setHistoryError('');
    } catch {
      setHistoryError('暂时无法加载更早的消息。');
    } finally {
      setLoadingOlder(false);
    }
  }

  async function prepareMedia() {
    if (preparingPhoto.current || !session) return;
    preparingPhoto.current = true;
    setPhotoLocked(true);
    let progress: ReturnType<typeof setTimeout> | undefined;
    const selected: QueuedMedia[] = [];
    try {
      const inputs = await pickGallery(['images', 'videos'], 6);
      if (!inputs.length) return;
      progress = setTimeout(() => setPhotoBusy(true), slowPhotoThreshold);
      // Let the system picker hand the screen back before starting the first image.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      for (const input of inputs) {
        if (isGalleryVideo(input)) {
          const clip = await readGalleryVideo(input);
          const local = demo ? await persistGalleryVideo(clip, session.user.id + '-chat') : clip;
          const { id, mime, ...rest } = local;
          selected.push({ id, value: { kind: 'video', ...rest } });
        } else {
          validatePhoto(input, false);
          const { id, ...photo } = await preparePhoto(input, session.user.id, undefined, { maxSide: 1800, maxBytes: Infinity });
          selected.push({ id, value: { kind: 'image', photoId: id, ...photo } });
        }
      }
      pending.current = undefined;
      setSendError(false);
      setPhotoError('');
      setActionError('');
      setPreviewId(undefined);
      setMediaQueue(selected);
    } catch (error) {
      void Promise.allSettled(selected.map(({ value }) => removeSpaceMedia(value.kind === 'image' ? value.photoId : value.videoId)));
      setPhotoError(errorMessage(error));
    } finally {
      clearTimeout(progress);
      preparingPhoto.current = false;
      setPhotoBusy(false);
      setPhotoLocked(false);
    }
  }

  async function transmit(value: PendingMessage, previous?: ChatMessage) {
    if (sendGuard.current || (!demo && (!connection || !online))) return false;
    sendGuard.current = true;
    setSending(true); setActionError(''); setSendError(false); setTransferProgress(undefined);
    try {
      if (demo) {
        if (value.kind === 'text') demo.send(person.userId, value.text, value);
        else await demo.addMedia(person.userId, value);
      } else if (connection) {
        await request('/im/contact', { method: 'POST', body: { userId: person.userId } });
        if (await connection.client.getCurrentUsername() !== ownUsername) throw new Error('聊天已断开，请重新连接。');
        const sent = await deliverPeerMessage(connection, peer, value, previous, setTransferProgress);
        merge([sent]);
        changed();
      }
      if (value.kind !== 'voice') pending.current = undefined;
      if (value.kind === 'text') setDraft((current) => encodeOfficialDraft(current.trim()) === value.text ? '' : current);
      if (value.kind === 'image' || value.kind === 'video')
        setMediaQueue((current) => current.filter((item) => !sameAttachment(item.value, value)));
      else { setQuiet(false); setNoReply(false); }
      return true;
    } catch (failure) {
      if (value.kind === 'voice') throw failure;
      const uncertain = failure instanceof UnknownDelivery;
      pending.current = { value, uncertain, original: failure instanceof SendRejected ? failure.original : previous };
      setSendError(!uncertain);
      setActionError(errorMessage(failure));
      return false;
    } finally {
      sendGuard.current = false;
      setSending(false);
    }
  }

  async function sendVoice(voice: VoiceClip) {
    const previous = voiceRetry.current?.id === voice.voiceId ? voiceRetry.current.original : undefined;
    try {
      if (!await transmit({ kind: 'voice', ...voice, silent: quiet, noReply, quote: manage.quote }, previous))
        throw new Error('语音已保存在本机，请连接后重试。');
      voiceRetry.current = undefined;
      manage.setQuote(undefined);
    } catch (failure) {
      if (failure instanceof SendRejected) voiceRetry.current = { id: voice.voiceId, original: failure.original };
      throw failure;
    }
  }

  async function sendText(options = { silent: quiet, noReply }) {
    const text = encodedDraft;
    if (!text || text.length > 500) return;
    const previous = pending.current;
    const retry = previous?.value.kind === 'text' && previous.value.text === text ? previous : undefined;
    if (retry?.uncertain) return;
    if (retry && retry.value.quote?.id === manage.quote?.id && !!retry.value.silent === options.silent && !!retry.value.noReply === options.noReply) {
      if (await transmit(retry.value, retry.original)) manage.setQuote(undefined);
    } else {
      if (await transmit({ kind: 'text', text, sticker: isBuiltInStickerOnly(text), quote: manage.quote, ...options })) manage.setQuote(undefined);
    }
  }

  async function sendMedia() {
    if (batch.current) return;
    batch.current = true;
    try {
      for (const { value } of mediaQueue) {
        const retry = pending.current;
        if (retry && sameAttachment(retry.value, value)) {
          if (retry.uncertain || !await transmit(retry.value, retry.original)) return;
        } else if (!await transmit({ ...value, silent: quiet, noReply, quote: manage.quote })) return;
      }
      setQuiet(false); setNoReply(false); manage.setQuote(undefined);
    } finally { batch.current = false; }
  }

  function openCall(kind: 'voice' | 'video') {
    setPicker(undefined);
    router.push({ pathname: '/peer-call', params: { peer: person.userId, kind } });
  }

  const regular = shownMessages ?? messages;
  const callRecords = useCallRecords().rows;
  const account = session?.user.id;
  const callRows = useMemo<RichMessage[]>(() => account ? callRecords.filter((record) =>
    (record.caller === account && record.recipient === person.userId)
    || (record.recipient === account && record.caller === person.userId)).map((record) => ({
    id: 'call:' + record.id, timestamp: record.endedAt, mine: record.caller === account,
    text: callCaption(record, account), callRecord: record,
  })) : [], [account, callRecords, person.userId]);
  const base = useMemo(() => window ?? (localInvitations.length || callRows.length
    ? [...regular, ...localInvitations, ...callRows].sort((a, b) => b.timestamp - a.timestamp) : regular),
  [window, regular, localInvitations, callRows]);
  const items = useMemo(() => {
    if (!manage.history.ready || !recalls.ready) return [];
    if (!window) return applyRecalls(base, markers, manage.history.hidden);
    const lower = base.at(-1)?.timestamp ?? 0, upper = base[0]?.timestamp ?? Infinity;
    return applyRecalls(base, Object.fromEntries(Object.entries(markers).filter(([, row]) => row.timestamp >= lower && row.timestamp <= upper)), manage.history.hidden);
  }, [base, manage.history.hidden, manage.history.ready, markers, recalls.ready, window]);
  useEffect(() => {
    if (manage.quote && Object.hasOwn(markers, manage.quote.id)) manage.setQuote(undefined);
  }, [manage.quote, manage.setQuote, markers]);
  useEffect(() => {
    if (!position) return;
    const index = items.findIndex((item) => item.id === position && !isRecalled(item));
    if (index < 0) return;
    const timer = setTimeout(() => list.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 }), 120);
    const fade = setTimeout(() => {
      setPosition(undefined);
      searchJump.current = undefined;
    }, 2700);
    return () => { clearTimeout(timer); clearTimeout(fade); };
  }, [items, position]);
  function managed(message: RichMessage): ManagedMessage {
    const text = 'text' in message;
    const file = !text && message.kind === 'file';
    const kind = text || message.kind === 'file' ? 'text' : message.kind;
    const invitation = text ? message.gathering : undefined;
    const sentAt = invitation || message.callRecord ? undefined : demo ? message.timestamp : message.confirmedAt;
    const revoke = recalls.available && !!sentAt && canRecall(message.mine, sentAt) ? async () => {
      await recalls.recall(person.userId, message);
      if (manage.quote?.id === message.id) manage.setQuote(undefined);
      changed();
    } : undefined;
    const asset = !text && (message.kind === 'image' || message.kind === 'video') ? {
      mime: message.kind === 'video' ? 'video/mp4' as const : 'image/jpeg' as const,
      photoId: message.kind === 'image' ? message.photoId : undefined,
      load: connection && message.source ? () => fetchAttachment(connection, message.source!) : undefined,
    } : !text && message.kind === 'voice' ? {
      mime: 'audio/mp4' as const, durationMs: message.durationMs, uri: message.uri,
      load: connection && message.source ? () => fetchAttachment(connection, message.source!) : undefined,
    } : undefined;
    return { recall: revoke, recallUntil: revoke && sentAt ? sentAt + recallWindow : undefined, portable: !file && !invitation && !message.callRecord, replyable: !invitation && !message.callRecord, id: message.id, time: message.timestamp, kind, author: message.mine ? session?.user.name ?? '我' : person.name,
      authorId: message.mine ? session?.user.id : person.userId,
      body: text ? message.text : message.kind === 'location' ? message.name + ' · ' + message.address : message.kind === 'file' ? '[文件] ' + message.name : message.kind === 'voice' ? '[语音]' : '',
      canCopy: (text && !message.recordId && !invitation && !message.callRecord && !parsePlaceCard(message.text)) || kind === 'location', recordId: message.recordId,
      quote: message.quote && message.quote.author + ' · ' + message.quote.body, assets: asset ? [asset] : undefined };
  }
  const selected = manage.selected && items.filter((message): message is RichMessage => !isRecalled(message) && !!manage.selected?.has(message.id)).map(managed);
  const reportLines = report.selected ? items.filter((line): line is RichMessage =>
    !isRecalled(line) && !!report.selected?.has(line.id)).reverse().map((line) => ({
      id: line.id, mine: line.mine, author: line.mine ? '我' : person.name, content: summaryOf(line),
      sentAt: new Date(line.timestamp).toISOString(),
    })) : [];

  const renderMessage = useCallback<ListRenderItem<ShownMessage>>(({ item: message, index }) => {
    if (isRecalled(message)) return <View>
      {startsMessageBlock(message.timestamp, items[index + 1]?.timestamp) && <ChatTimestamp value={message.timestamp} />}
      <Text style={local.recalled}>{recalledCaption(message.mine)}</Text>
    </View>;
    const invitation = 'text' in message ? message.gathering : undefined;
    const openActions: MessageLongPress = ({ nativeEvent }) => manage.setMenu(managed(message), { x: nativeEvent.pageX, y: nativeEvent.pageY });
    const older = items[index + 1];
    const newer = items[index - 1];
    const block = startsMessageBlock(message.timestamp, older?.timestamp);
    const first = block || message.mine !== older?.mine;
    const last = !newer || newer.mine !== message.mine || startsMessageBlock(newer.timestamp, message.timestamp);
    return <SelectionCheck active={!!(report.selected || manage.selected)} checked={!!(report.selected ?? manage.selected)?.has(message.id)}
      toggle={() => report.selected ? report.toggle(message.id) : manage.toggle(message.id)}><View style={position === message.id && local.highlight}>
      {block && <ChatTimestamp value={message.timestamp} />}
      <ChatBubble selfInteractive={!('text' in message) && message.kind === 'voice'} bare={!!invitation || 'text' in message && isBuiltInStickerOnly(message.text) || 'kind' in message && message.kind === 'image' || !message.recordId && 'text' in message && !!parsePlaceCard(message.text)} mine={message.mine} first={first} last={last} onActions={(anchor) => manage.setMenu(managed(message), anchor)}
        textMessage={'text' in message && !invitation && !message.recordId && !message.callRecord && isTextMessageBody(message.text)}
        avatar={<Pressable accessibilityRole="button" accessibilityLabel={'查看' + person.name + '的资料'} hitSlop={4}
          onPress={() => router.push({ pathname: '/person/[id]', params: { id: person.userId } })}>
          <Avatar userId={person.userId} name={person.name} source={demoPortrait(person.username)} size={31} />
        </Pressable>}>
        {message.quote && <QuotePreview quote={Object.hasOwn(markers, message.quote.id) ? { ...message.quote, body: recalledQuote } : message.quote} />}
        {invitation ? <GatheringMessage value={invitation} onLongPress={openActions} /> : message.recordId ? <RecordLink id={message.recordId} onLongPress={openActions} /> : 'text' in message && message.callRecord
          ? <CallHistoryLine text={message.text} video={message.callRecord.kind === 'video'} mine={message.mine} simulated={message.callRecord.simulated} />
          : 'text' in message ? <MessageBody text={message.text} onLongPress={openActions} />
          : message.kind === 'image' ? <ImageBubble item={message} onLongPress={openActions} connection={connection} online={online} onDownloaded={changed} />
          : message.kind === 'voice' ? <VoiceBubble key={message.id} durationMs={message.durationMs} uri={message.uri}
              load={connection && message.source ? () => fetchAttachment(connection, message.source!) : undefined} onLongPress={openActions} />
          : message.kind === 'video' ? <PeerVideo item={message} onLongPress={openActions} connection={connection} /> : message.kind === 'file' ? <PeerFile item={message} connection={connection} onLongPress={openActions} /> : <LocationBubble value={message} onLongPress={openActions} />}
        <MessageMarks sharing={message.noReply} silent={message.silent} />
      </ChatBubble>
    </View></SelectionCheck>;
  }, [changed, connection, items, online, person, manage.selected, manage.quote, report.selected, markers, position, recalls.available, session?.user.name, demo]);

  const hasTopNotice = !!(demo?.mediaError || status);
  const sendDisabled = (!demo && !online) || !encodedDraft || encodedDraft.length > 500 || sending
    || !!(pending.current?.uncertain && pending.current.value.kind === 'text' && pending.current.value.text === encodedDraft);
  return (
    <>
      <GlassFooter content={(clearance) => <View style={styles.grow}>
        {hasTopNotice && <View style={[local.headerClearance, { paddingTop: chromeHeight + space.xs }]}>
          {!!demo?.mediaError && <View style={local.notice}><Notice action="重试" onAction={demo.retryMedia}>{demo.mediaError}</Notice></View>}
          {!!status && <View style={local.notice}><Notice action="重连" onAction={retry}>{status}</Notice></View>}
        </View>}
        {window && <View style={[local.headerClearance, { paddingTop: chromeHeight + space.xs }]}><Button label="返回最新消息" variant="quiet" onPress={() => {
          setWindow(undefined); setPosition(undefined); list.current?.scrollToOffset({ offset: 0, animated: false });
        }} /></View>}
        <FlatList
          ref={list} onScrollToIndexFailed={({ index, averageItemLength }) => {
            if (!searchJump.current || retries.current++ >= 4) return;
            list.current?.scrollToOffset({ offset: Math.max(0, index - 1) * averageItemLength, animated: false });
            setTimeout(() => { if (searchJump.current) list.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 }); }, 120);
          }}
          inverted data={items} style={styles.grow}
          contentContainerStyle={[chatLayout.messages, !hasTopNotice && !window && { paddingBottom: chromeHeight + space.lg }, clearance > 0 && { paddingTop: clearance + space.xs }]}
          keyboardShouldPersistTaps="handled" keyExtractor={messageKey}
          ListEmptyComponent={EmptyConversation}
          ListFooterComponent={!window && (cursor && online || chatInvitations?.more) ? (
            <Button label={loadingOlder ? '加载中…' : '加载更早消息'} variant="quiet" disabled={loadingOlder}
              onPress={() => {
                if (chatInvitations?.more) setInvitationLimit((current) => Math.min(400, current + 40));
                if (cursor && online) void loadOlder();
              }} />
          ) : undefined}
          renderItem={renderMessage}
        />
      </View>} footer={(glassSource) => <>
      {!!photoError && <View style={local.notice}>
        <Notice action="重新选择" onAction={() => void prepareMedia()}>{photoError}</Notice>
      </View>}
      {!!(actionError || historyError) && <View style={local.notice}>
        <Notice action={sendError && (demo || online) ? '重试' : undefined} onAction={() => { const queued = pending.current; if (queued && !queued.uncertain) void transmit(queued.value, queued.original); }}>{actionError || historyError}</Notice>
      </View>}
      {report.selected ? <ReportSelectionBar state={report} lines={reportLines} /> : selected ? <SelectionBar manage={manage} selected={selected} /> : <>
      <MessageComposer label="消息" floating glassSource={glassSource} focusKey={manage.quote?.id}
        voiceDelivery={session ? { key: "peer-" + person.userId, account: session.user.id, send: sendVoice, keepLocal: true, disabled: sending } : undefined}
        value={draft} onChange={setDraft} maxLength={500}
        attachLabel="添加" photoLabel="从图库选择照片和视频" onAttach={() => setPicker('attachments')}
        onPhoto={() => void prepareMedia()} onEmoji={() => setPicker('emoji')}
        photoDisabled={photoLocked} photoBusy={photoBusy} toolsDisabled={sending}
        sendLabel={sending ? '发送中…' : '发送'} onSend={() => void sendText()} sendDisabled={sendDisabled}
        onLayout={({ nativeEvent }) => setComposerHeight(nativeEvent.layout.height)}
        onSendLongPress={() => { setSendOptions({ silent: quiet, noReply }); setSendMenuOpen(true); }}
        mode={manage.quote ? <QuotePreview quote={manage.quote} cancel={() => manage.setQuote(undefined)} /> :
          !demo && (quiet || noReply) ? <>{quiet && <Moon words />}{noReply && <NoReply />}</> : undefined} />
      <PeerSendMenu open={sendMenuOpen} bottom={composerHeight} options={sendOptions} disabled={sendDisabled} sending={sending}
        onToggle={(option) => setSendOptions((current) => ({ ...current, [option]: !current[option] }))}
        onSend={() => void sendText(sendOptions).then(closeSendMenu)} onClose={closeSendMenu} />
      </>}
      </>} />
      <ManagementUI manage={manage} />
      {picker === 'location' && <LocationComposer online={!!demo || online} onClose={() => setPicker(undefined)} onConfirm={(value) => {
        setPicker(undefined);
        void transmit({ kind: 'location', ...value, silent:quiet, quote: manage.quote }).then((ok) => { if (ok) manage.setQuote(undefined); });
      }} />}
      {picker === 'emoji' && <Sheet title="表情" tone="neutral" style={{ maxHeight: 315 }}
        onClose={() => setPicker(undefined)}
        footer={<Button label="完成选择" variant="soft" onPress={() => setPicker(undefined)} />}>
        <StickerPanel draft={draft} limit={500} onSelect={(item) => setDraft((current) => appendOfficialSticker(current, item, 500))} />
      </Sheet>}
      {picker === 'attachments' && <Sheet title="添加" tone="neutral" onClose={() => setPicker(undefined)}>
        <Button label="语音通话" icon="call-outline" variant="quiet" onPress={() => openCall('voice')} />
        <Button label="视频通话" icon="videocam-outline" variant="quiet" onPress={() => openCall('video')} />
        <Button label="位置" icon="location-outline" variant="quiet" disabled={(!demo && !online) || sending}
          onPress={() => setPicker('location')} />
        {!demo&&<>
          <Button label={quiet ? '关闭安静送达' : '安静送达'} icon={quiet ? 'moon' : 'moon-outline'}
            variant={quiet ? 'primary' : 'soft'} disabled={sending}
            onPress={() => { setQuiet(!quiet); setPicker(undefined); }} />
          <Button label={noReply?'关闭只是分享':'只是分享'} variant={noReply?'primary':'soft'}
            disabled={sending} onPress={()=>{setNoReply(!noReply);setPicker(undefined);}}/>
          <Text style={styles.muted}>可与安静送达同时使用。</Text>

        </>}
        <Button label="照片" icon="images-outline" variant="soft" disabled={(!demo && !online) || sending || photoLocked} onPress={() => {
          setPicker(undefined);
          void prepareMedia();
        }} />
        {!demo && !online && <Text style={styles.muted}>聊天连接恢复后即可选择并发送附件。</Text>}
      </Sheet>}
      {report.showForm && <ReportForm peerId={person.userId} lines={reportLines} onClose={() => report.setShowForm(false)} onFinish={report.cancel} />}
      {currentMedia && <Sheet title={mediaQueue.length > 1 ? '发送照片和视频' : video ? '发送短视频' : demo ? '图片预览' : '发送图片'}
        onClose={() => { if (!sending) setMediaQueue([]); }}>
        {video && videoUri ? <MomentVideo key={videoUri} source={{ uri: videoUri }} />
          : photo && photoUri ? <Image source={{ uri: photoUri }} style={local.imagePreview} resizeMode="contain" accessibilityLabel="待发送图片" />
          : <Empty busy>正在读取附件…</Empty>}
        {mediaQueue.length > 1 && <View style={local.mediaQueue}>
          {mediaQueue.map((item, index) => <QueuePreview key={item.id} item={item} index={index} active={item.value === currentMedia}
            onPress={() => setPreviewId(item.id)} />)}
        </View>}
        {quiet&&<Moon words/>}
        {noReply&&<NoReply/>}
        {photo && <Text style={styles.small}>{photo.width} × {photo.height} · {Math.max(1, Math.round(photo.bytes / 1024))} KB</Text>}
        {!!actionError && <Notice>{actionError}</Notice>}
        {!demo && !online && <Notice>聊天连接已断开，恢复后可以继续发送。</Notice>}
        <Button label={sending ? ('发送中' + (transferProgress === undefined ? '…' : ' ' + transferProgress + '%'))
          : sendError ? '重试发送' : mediaQueue.length > 1 ? '发送 ' + mediaQueue.length + ' 个附件' : video ? '发送视频' : '发送图片'} variant="gradient"
          disabled={!(video ? videoUri : photoUri) || sending || pending.current?.uncertain || (!demo && !online)} onPress={() => void sendMedia()} />
        {demo && photo && <Button label="模拟好友发来此图" variant="soft" disabled={!photoUri || sending} onPress={() => {
          try {
            demo.addMedia(person.userId, photo, false);
            setMediaQueue((current) => current.filter((item) => item.value !== photo));
          } catch (error) { setActionError(errorMessage(error)); }
        }} />}
      </Sheet>}
    </>
  );
}

function QueuePreview({ item, index, active, onPress }: { item: QueuedMedia; index: number; active: boolean; onPress: () => void }) {
  const uri = useLocalPhotoUri(item.value.kind === 'image' ? item.value.photoId : undefined);
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }}
    accessibilityLabel={'预览待发送附件 ' + (index + 1)} onPress={onPress}
    style={[local.queueThumb, active && local.queueActive]}>
    {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} /> : <Icon name="film-outline" />}
  </Pressable>;
}

export default function ConversationScreen() {
  const fontScale = useFontScale();
  const chromeHeight = fontScale <= 1 ? headerHeight : Math.max(headerHeight, 2 * Math.ceil(24 * fontScale) + 4);
  const { id, draft } = useLocalSearchParams<{ id: string; draft?: string }>();
  const { relationships, refresh, error } = useFriends();
  const { value: directory } = useDirectory();
  const person = relationships?.find((item) => item.userId === id && item.status === 'accepted');
  const title = person && (directory?.remarks[person.userId] || person.name);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <ChatViewport floatingChrome peer={person?.userId}>
      {/* Anchor absolute overlays inside the keyboard-adjusted area, using a stable native parent. */}
      <View collapsable={false} style={styles.grow}>
        {person ? <Conversation key={person.userId} person={person} chromeHeight={chromeHeight}
          initialDraft={typeof draft === 'string' ? draft.slice(0, 500) : ''} /> :
          <View style={local.headerClearance}>
            <Empty busy={!relationships && !error}>{error || (relationships ? '只能与已接受请求的好友聊天。' : '正在加载会话…')}</Empty>
          </View>}
        <View pointerEvents="box-none" style={[local.headerOverlay, { height: chromeHeight + space.xxl }]}>
          <PeerChatFog ready={!!person} />
          <View style={[local.header, { height: chromeHeight }]} pointerEvents="box-none">
            <IconButton label="返回" icon="chevron-back" onPress={goBack} />
            {person ? <Pressable accessibilityRole="button" accessibilityLabel={'查看' + title + '的个人主页'}
              style={({ pressed }) => [local.profileLink, pressed && local.profilePressed]}
              onPress={() => router.push({ pathname: '/person/[id]', params: { id: person.userId } })}>
              <Text accessibilityRole="header" style={[styles.strong, styles.grow]} numberOfLines={fontScale > 1 ? 2 : 1}>{title}</Text>
            </Pressable> : <Text accessibilityRole="header" style={[styles.strong, styles.grow]}>聊天</Text>}
            {person && <>
              <PetShortcut peer={person.userId} />
              <IconButton label="聊天设置" icon="menu" onPress={() => router.push({ pathname: '/chat-settings/[id]', params: { id: person.userId } })} />
            </>}
          </View>
        </View>
      </View>
    </ChatViewport>
  );
}

const local = StyleSheet.create({
  recalled: { ...styles.small, textAlign: 'center', paddingVertical: space.sm },
  mediaQueue: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  queueThumb: { width: 45, height: 45, borderRadius: radius.small, overflow: 'hidden', alignItems: 'center',
    justifyContent: 'center', backgroundColor: colors.search },
  queueActive: { borderColor: colors.accent, borderWidth: 1 },
  highlight: { backgroundColor: colors.lavender, borderRadius: radius.control },
  headerOverlay: { position: 'absolute', top: 0, left: 0, right: 0, height: headerHeight + space.xxl },
  header: { ...styles.row, height: headerHeight, gap: space.xxs, paddingLeft: space.xxs, paddingRight: space.xs },
  profileLink: { ...styles.row, ...styles.grow, minHeight: touch },
  headerClearance: { paddingTop: headerHeight + space.xs },
  profilePressed: { opacity: 0.72 },
  notice: { paddingHorizontal: space.md, paddingVertical: space.xxs },
  imagePreview: { width: '100%', height: 290, borderRadius: radius.control, backgroundColor: colors.backdrop },
});
