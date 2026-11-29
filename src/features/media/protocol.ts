import type { CallRecord } from '../calls/record.ts';
import { isBuiltInStickerOnly, stickerCaption } from '../stickers/wire.ts';
import { placeCaption } from '../play/place-card-model.ts';
import { parseQuote, readRecordId, type MessageReferences } from '../chat/record-model.ts';
import type { ChatMessage } from 'react-native-chat-sdk';
import type { ImConnection, TextMessage } from '../../services/im';

export type LocationValue = { latitude: number; longitude: number; name: string; address: string };
export type ImageItem = { id: string; timestamp: number; mine: boolean; kind: 'image'; width: number; height: number;
  photoId?: string; source?: ChatMessage; silent?: boolean; noReply?: boolean };
export type LocationItem = LocationValue & { id: string; timestamp: number; mine: boolean; kind: 'location'; silent?: boolean; noReply?: boolean };
export type VideoItem = { id: string; timestamp: number; mine: boolean; kind:'video'; source?:ChatMessage; videoId?:string; silent?:boolean; noReply?:boolean };
export type FileItem = { id: string; timestamp: number; mine: boolean; kind: 'file'; name: string; bytes: number; source?: ChatMessage; sampleText?: string; silent?: boolean; noReply?: boolean };
export type VoiceClip = { voiceId: string; uri: string; bytes: number; durationMs: number };
export type VoiceItem = { id: string; timestamp: number; mine: boolean; kind: 'voice'; durationMs: number;
  uri?: string; voiceId?: string; source?: ChatMessage; silent?: boolean; noReply?: boolean };
export type RichMessage = (TextMessage | ImageItem | LocationItem | VideoItem | FileItem | VoiceItem) & MessageReferences & { confirmedAt?: number; callRecord?: CallRecord };
export type PendingMessage = (
  | { kind: 'text'; text: string; sticker?: boolean }
  | { kind: 'image'; photoId: string; width: number; height: number; bytes: number }
  | { kind:'video'; uri?:string; videoId?:string; bytes:number; duration?:number }
  | ({ kind: 'voice' } & VoiceClip)
  | ({ kind: 'location' } & LocationValue)
) & { silent?: boolean; noReply?: boolean } & MessageReferences;

export function summaryOf(message: RichMessage) {
  if (message.recordId) return '[聊天记录]';
  if ('text' in message) {
    if (isBuiltInStickerOnly(message.text)) return '[表情]';
    const caption = stickerCaption(placeCaption(message.text));
    return message.sticker ? '[表情] ' + caption : caption;
  }
  if (message.kind === 'image') return '[图片]';
  if (message.kind === 'video') return '[视频]';
  if (message.kind === 'voice') return '[语音]';
  return message.kind === 'file' ? '[文件] ' + message.name : '[位置] ' + message.name;
}

function decimal(value: unknown, max: number) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[+-]?\d+(\.\d+)?(?:e[+-]?\d+)?$/i.test(value))) return;
  const number = Number(value);
  if (Number.isFinite(number) && Math.abs(number) <= max) return number;
}

export function locationValue(latitude: unknown, longitude: unknown, name: unknown, address: unknown): LocationValue | undefined {
  const lat = decimal(latitude, 90);
  const lon = decimal(longitude, 180);
  if (lat === undefined || lon === undefined) return;
  return {
    latitude: lat, longitude: lon,
    name: typeof name === 'string' ? name.trim().slice(0, 48) || '位置' : '位置',
    address: typeof address === 'string' ? address.trim().slice(0, 240) : '',
  };
}

export function readPeerMessage(connection: ImConnection, message: ChatMessage | undefined, own: string, peer: string): RichMessage | null {
  const { sdk } = connection;
  if (!message || message.chatType !== sdk.ChatMessageChatType.PeerChat) return null;
  const mine = message.from === own && message.to === peer;
  const fromPeer = message.from === peer && message.to === own;
  if ((!mine && !fromPeer) || (mine && message.status !== sdk.ChatMessageStatus.SUCCESS)) return null;
  const metadata = { id: message.msgId, timestamp: message.serverTime || message.localTime, mine,
    confirmedAt: message.serverTime > 0 ? message.serverTime : undefined,
    quote: parseQuote(message.attributes?.penlia_quote), recordId: readRecordId(message.attributes?.penlia_record),
    ...(message.attributes?.penlia_quiet === true ? { silent:true } : {}),
    ...(message.attributes?.penlia_no_reply === true ? { noReply:true } : {}) };
  if (message.body instanceof sdk.ChatTextMessageBody) return { ...metadata, text: message.body.content,
    sticker: isBuiltInStickerOnly(message.body.content) || message.attributes?.penlia_sticker === true };
  if (typeof sdk.ChatCustomMessageBody === 'function' && message.body instanceof sdk.ChatCustomMessageBody
    && message.body.event === 'penlia_sticker' && typeof message.body.params?.label === 'string')
    return { ...metadata, text: message.body.params.label.slice(0, 32), sticker: true };
  if (typeof sdk.ChatVoiceMessageBody === 'function' && message.body instanceof sdk.ChatVoiceMessageBody) {
    const exact = message.attributes?.penlia_voice_duration;
    const durationMs = typeof exact === 'number' && Number.isFinite(exact) && exact >= 350 && exact <= 61000
      ? exact : Math.max(0, Math.min(61000, (Number(message.body.duration) || 0) * 1000));
    return { ...metadata, kind: 'voice', source: message, durationMs, voiceId: readRecordId(message.attributes?.penlia_voice_id) };
  }
  if (typeof sdk.ChatFileMessageBody === 'function' && message.body instanceof sdk.ChatFileMessageBody) {
    return { ...metadata, kind: 'file', source: message, name: message.body.displayName?.slice(0, 180) || '文件',
      bytes: Math.max(0, message.body.fileSize || 0) };
  }
  if (message.body instanceof sdk.ChatImageMessageBody) {
    const body = message.body;
    return { ...metadata, kind: 'image', width: body.width || 1, height: body.height || 1, source: message };
  }
  if (typeof sdk.ChatVideoMessageBody === 'function' && message.body instanceof sdk.ChatVideoMessageBody) {
    return { ...metadata, kind:'video', source:message };
  }
  if (message.body instanceof sdk.ChatLocationMessageBody) {
    const body = message.body;
    const value = locationValue(body.latitude, body.longitude, message.attributes?.penlia_place_name, body.address);
    return value ? { ...metadata, ...value, kind: 'location' } : null;
  }
  return null;
}


export function buildPeerMessage(connection: ImConnection, peer: string, value: PendingMessage, photoUri?: string) {
  const message=buildContent(connection,peer,value,photoUri);
  if(value.silent) {
    message.attributes.penlia_quiet=true;
    message.attributes.em_ignore_notification=true;
  }
  if (value.noReply && value.kind !== 'location') message.attributes.penlia_no_reply=true;
  if (value.kind === 'text' && (value.sticker || isBuiltInStickerOnly(value.text))) message.attributes.penlia_sticker = true;
  if (value.quote) message.attributes.penlia_quote = JSON.stringify(value.quote);
  if (value.recordId) message.attributes.penlia_record = value.recordId;
  return message;
}

function buildContent(connection: ImConnection, peer: string, value: PendingMessage, photoUri?: string) {
  const { sdk } = connection;
  const peerType = sdk.ChatMessageChatType.PeerChat;
  if (value.kind === 'image') {
    const path = photoUri?.replace(/^file:\/\//, '');
    if (!path?.startsWith('/')) throw new Error('这张本机照片已失效，请重新选择。');
    return sdk.ChatMessage.createImageMessage(peer, path, peerType, {
      width: value.width, height: value.height, fileSize: value.bytes, displayName: 'photo.jpg', sendOriginalImage: true,
    });
  }
  if (value.kind === 'video') {
    const path = photoUri?.replace(/^file:\/\//, '');
    if (!path?.startsWith('/')) throw new Error('这段本机视频已失效，请重新选择。');
    return sdk.ChatMessage.createVideoMessage(peer,path,peerType,{
      displayName:'video.mp4',fileSize:value.bytes,duration:value.duration,
    });
  }
  if (value.kind === 'voice') {
    const path = photoUri?.replace(/^file:\/\//, '');
    if (!path?.startsWith('/')) throw new Error('本机语音文件已经不可用。');
    const message = sdk.ChatMessage.createVoiceMessage(peer, path, peerType, {
      displayName: 'voice.m4a', duration: Math.ceil(value.durationMs / 1000), fileSize: value.bytes,
    });
    message.attributes.penlia_voice_id = value.voiceId;
    message.attributes.penlia_voice_duration = value.durationMs;
    return message;
  }
  if (value.kind === 'location') {
    const point = locationValue(value.latitude, value.longitude, value.name, value.address);
    if (!point) throw new Error('无效的地理位置。');
    const message = sdk.ChatMessage.createLocationMessage(peer, String(point.latitude), String(point.longitude), peerType, { address: point.address });
    message.attributes.penlia_place_name = point.name;
    return message;
  }
  return sdk.ChatMessage.createTextMessage(peer, value.text, peerType);
}

export function easemobAttachmentUrl(value: unknown) {
  if (typeof value !== 'string' || !/^https:\/\/[^/?#@\s\\]+\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['easemob.com', 'hyphenate.com', 'easemob.com.cn'].some((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain));
  } catch { return false; }
}
