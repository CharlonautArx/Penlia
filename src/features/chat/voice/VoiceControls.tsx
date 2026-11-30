import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { useAppearance } from '../../../components/appearance';
import { DepthGlass, type BackdropSource } from '../../../components/depth-glass';
import { FocusedGlass } from '../../../components/focused-glass';
import { colors, radius } from '../../../theme';
import { Icon } from '../../../components/ui';
import { cancelDiameter, cancelGap } from './model';

type Material = { morph: SharedValue<number>; glow: SharedValue<number>; source?: BackdropSource };

export function VoiceHighlights({ morph }: Pick<Material, 'morph'>) {
  const light = useAnimatedStyle(() => ({ opacity: morph.value }));
  const reflection = useAnimatedStyle(() => ({ transform: [{ translateX: -30 * (1 - morph.value) }] }));
  return <Animated.View pointerEvents="none" aria-hidden style={[local.glint, light]}>
    <LinearGradient colors={['#FFFFFF84', '#FFFFFF15', '#81B6EF39']} locations={[0, .35, 1]}
      start={{ x: .12, y: 0 }} end={{ x: .75, y: 1 }} style={StyleSheet.absoluteFill} />
    <Animated.View style={[local.reflection, reflection]}>
      <LinearGradient colors={['#FFFFFF00', '#FFFFFFAC', '#FFFFFF00']} locations={[0, .34, 1]}
        start={{ x: 0, y: .5 }} end={{ x: 1, y: .5 }} style={StyleSheet.absoluteFill} />
    </Animated.View>
    <View style={local.rim} />
  </Animated.View>;
}

export function VoiceCancel({ morph, glow, source }: Material) {
  const style = useAnimatedStyle(() => ({ opacity: morph.value }));
  const shine = useAnimatedStyle(() => ({
    opacity: .26 + glow.value * .6,
    transform: [{ scale: 1 + glow.value * .09 }, { translateY: -glow.value * 1.5 }],
  }));
  return <Animated.View accessibilityLabel="取消录音区域" pointerEvents="none" style={[local.cancel, style]}>
    <FocusedGlass kind="cancel" source={source} />
    <View style={local.cancelClip}>
      <Animated.View style={[local.cancelGlint, shine]}>
        <LinearGradient colors={['#FFFFFFDC', '#FFFFFF00']} locations={[0, .85]}
          start={{ x: 0, y: 0 }} end={{ x: .44, y: 1 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
    <Icon name="close-outline" size={36} color="#7B263EC9" />
  </Animated.View>;
}

export function VoiceShortToast() {
  const { scheme, reduced } = useAppearance();
  const [visible, setVisible] = useState(true);
  const opacity = useSharedValue(reduced ? 1 : 0);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  useEffect(() => {
    if (!reduced) opacity.value = withSequence(
      withTiming(1, { duration: 90 }), withDelay(560, withTiming(0, { duration: 150 })),
    );
    else opacity.value = 1;
    const timer = setTimeout(() => setVisible(false), 800);
    return () => { clearTimeout(timer); cancelAnimation(opacity); };
  }, [opacity, reduced]);
  if (!visible) return null;
  return <Animated.View pointerEvents="none" style={[local.toast, animated]}>
    <View style={[local.toastPill, { backgroundColor: scheme === 'dark' ? '#26232EAC' : '#FFFFFFAD' }]}>
      <DepthGlass level="medium" roundness={radius.pill} rimOnly />
      <Text accessibilityLiveRegion="polite" style={local.toastText}>说话时间太短</Text>
    </View>
  </Animated.View>;
}

export function VoiceLimit() {
  const { scheme } = useAppearance();
  return <View pointerEvents="none" style={local.limit}>
    <Text accessibilityLiveRegion="polite" style={[local.limitText, scheme === 'dark' && local.limitDark]}>
      已录满 60 秒 · 松手发送，上滑取消
    </Text>
  </View>;
}

export const VoiceWave = memo(function VoiceWave({ morph, levels, held }: {
  morph: SharedValue<number>; levels: SharedValue<number[]>; held: boolean;
}) {
  const { scheme, reduced } = useAppearance();
  const style = useAnimatedStyle(() => ({ opacity: morph.value }));
  return <Animated.View pointerEvents="none" accessible={held} accessibilityLabel={held ? '正在录音' : undefined}
    importantForAccessibility={held ? 'yes' : 'no-hide-descendants'} style={[local.wave, style]}>
    {Array.from({ length: 25 }, (_, index) => <VoiceBar key={index} index={index}
      levels={levels} reduced={reduced} color={scheme === 'dark' ? '#B2DEFF' : '#3B769E'} />)}
  </Animated.View>;
});

function VoiceBar({ levels, index, reduced, color }: {
  levels: SharedValue<number[]>; index: number; reduced: boolean; color: string;
}) {
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: withTiming(.13 + (levels.value[index] ?? 0) * .87, { duration: reduced ? 0 : 115 }) }],
  }));
  return <Animated.View style={[local.bar, { backgroundColor: color }, style]} />;
}

const local = StyleSheet.create({
  glint: { ...StyleSheet.absoluteFill, borderRadius: 26, overflow: 'hidden' },
  reflection: { position: 'absolute', left: 13, right: 17, top: 1, height: 7 },
  rim: { ...StyleSheet.absoluteFill, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#FFFFFFD9', borderLeftColor: '#FFFFFF77', borderRightColor: '#CAE2FF64', borderBottomColor: '#86ADD05C' },
  cancelClip: { ...StyleSheet.absoluteFill, borderRadius: cancelDiameter / 2, overflow: 'hidden' },
  cancelGlint: { ...StyleSheet.absoluteFill },
  toast: { position: 'absolute', bottom: '100%', left: 0, right: 0, marginBottom: 8, alignItems: 'center' },
  toastPill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  toastText: { color: colors.ink, fontSize: 13, fontWeight: '500' },
  limit: { position: 'absolute', bottom: '100%', left: 0, right: 0, alignItems: 'center', marginBottom: 7 },
  limitText: { color: '#183D54', backgroundColor: '#F9FCFFED', fontSize: 12,
    borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 },
  limitDark: { color: '#EBF7FF', backgroundColor: '#23344AEB' },
  wave: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 3 },
  bar: { width: 3, height: 24, borderRadius: 2, opacity: .86 },
  cancel: { position: 'absolute', top: -cancelDiameter - cancelGap, left: '50%', marginLeft: -cancelDiameter / 2,
    width: cancelDiameter, height: cancelDiameter, borderRadius: cancelDiameter / 2, alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 6px 16px #55263A16, 0px 1px 3px #55263A12' },
});
