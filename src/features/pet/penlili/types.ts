export const penliliPoses = {
  Welcome: '打招呼', Joy: '开心', Shy: '害羞', Curious: '好奇', Pout: '撒娇', Surprise: '惊喜',
  Wink: '调皮', Content: '满足', Drowsy: '困倦', Sleep: '睡觉', Play: '玩耍',
} as const;
export type PenliliPose = keyof typeof penliliPoses;
export type PenliliStageProps = {
  dark: boolean;
  reduced: boolean;
  eco: boolean;
  sound: boolean;
  funded: boolean;
  fed: number;
  rejected: number;
  pose?: { name: PenliliPose; at: number };
  onReady: (ready: boolean) => void;
  onFeed: () => void;
  onReaction: (reaction: string) => void;
};
