let microphone: object | undefined;
let playbackEpoch = 0;
let pause: (() => void) | undefined;

export function takeVoiceMicrophone(owner: object) {
  if (microphone) return false;
  microphone = owner;
  stopVoicePlayback();
  return true;
}

export function releaseVoiceMicrophone(owner: object) {
  if (microphone === owner) microphone = undefined;
}

export function stopVoicePlayback() {
  playbackEpoch++;
  const previous = pause;
  pause = undefined;
  previous?.();
}

export function voicePlaybackTicket() {
  if (microphone) return undefined;
  stopVoicePlayback();
  return playbackEpoch;
}

export function canPlayVoice(ticket: number) { return !microphone && ticket === playbackEpoch; }

export function playVoiceWithTicket(ticket: number, start: () => void, stop: () => void) {
  if (!canPlayVoice(ticket)) return;
  pause = stop;
  start();
}
