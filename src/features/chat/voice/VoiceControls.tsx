import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { useAppearance } from '../../../components/appearance';
import type { BackdropSource } from '../../../components/depth-glass';
import { FocusedGlass } from '../../../components/focused-glass';
import { Icon } from '../../../components/ui';
import { cancelDiameter, cancelGap } from './model';

type Material = { morph: SharedValue<number>; glow: SharedValue<number>; source?: BackdropSource };

export function VoiceHighlights({ morph }: Pick<Material, 'morph'>) {
  const light = useAnimatedStyle(() => ({ opacity: morph.value }));
  return <Animated.View pointerEvents="none" aria-hidden style={[local.glint, light]}>
    <LinearGradient colors={['#FFFFFF6B', '#BBDFFF14', '#81B6EF46']} locations={[0, .45, 1]}
      start={{ x: 0, y: 0 }} end={{ x: .94, y: 1 }} style={StyleSheet.absoluteFill} />
  </Animated.View>;
}

export function VoiceCancel({ morph, glow, source }: Material) {
  const style = useAnimatedStyle(() => ({
    opacity: morph.value, transform: [{ translateY: 7 * (1 - morph.value) }, { scale: .87 + morph.value * .13 + glow.value * .12 }],
  }));
  const shine = useAnimatedStyle(() => ({ opacity: glow.value * .76 }));
  return <Animated.View accessibilityLabel="取消录音区域" pointerEvents="none" style={[local.cancel, style]}>
    <FocusedGlass kind="cancel" source={source} />
    <Animated.View style={[local.glint, shine]}>
      <LinearGradient colors={['#FFFFFFDD', '#A3164E52']} style={StyleSheet.absoluteFill} />
    </Animated.View>
    <Icon name="close-outline" size={28} color="#721632C9" />
  </Animated.View>;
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
  wave: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 3 },
  bar: { width: 3, height: 24, borderRadius: 2, opacity: .86 },
  cancel: { position: 'absolute', top: -cancelDiameter - cancelGap, left: '50%', marginLeft: -cancelDiameter / 2,
    width: cancelDiameter, height: cancelDiameter, borderRadius: cancelDiameter / 2, alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 3px 11px #54203423' },
});
