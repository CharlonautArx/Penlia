import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router/react-navigation';
import { useRef, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { brandLocations, brandStops } from '../../components/brand-gradient';
import { useAppearance } from '../../components/appearance';
import { Icon } from '../../components/ui';
import { colors, radius, space, styles, type } from '../../theme';

const glassTint = brandStops(['4D', '38', '4D', '38', '4D']);
const supportsAndroidBlur = Platform.OS === 'android' && Number(Platform.Version) >= 31;
const supportsBlur = supportsAndroidBlur || Platform.OS === 'ios' || Platform.OS === 'web';

export function DiscoveryEntrance({ onPress, gathering = false }: { onPress: () => void; gathering?: boolean }) {
  const title = gathering ? '一键约局' : '一起';
  const { reduced, scheme } = useAppearance();
  const focused = useIsFocused();
  const target = useRef<ComponentRef<typeof View>>(null);

  return <View style={local.shadow}>
    {/* Android samples a separate copy of the page's backdrop so the card never blurs its own contents. */}
    {supportsAndroidBlur && <BlurTargetView ref={target} pointerEvents="none" aria-hidden style={local.backdrop}>
      <View style={local.backdropPaint} />
    </BlurTargetView>}
    <Pressable accessibilityLabel={title} accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => [local.entrance, gathering && local.compact, pressed && !reduced && local.shrink]}>
      {({ pressed }) => <>
        <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
          {focused && supportsBlur && <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus"
            tint={scheme === 'dark' ? 'dark' : 'default'} intensity={24} blurReductionFactor={1}
            style={StyleSheet.absoluteFill} />}
          <LinearGradient colors={glassTint} locations={brandLocations} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
            style={[StyleSheet.absoluteFill, pressed && local.pressed]} />
          <View style={local.rim} />
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
          style={[local.title, gathering && type.title]}>
          {title}
        </Text>
        <View style={local.arrow}><Icon name="chevron-forward" size={17} /></View>
      </>}
    </Pressable>
  </View>;
}

const local = StyleSheet.create({
  shadow: { borderRadius: radius.sheet, boxShadow: '0px 3px 10px #24212A0B' },
  backdrop: { ...StyleSheet.absoluteFill, borderRadius: radius.sheet, overflow: 'hidden' },
  backdropPaint: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
  entrance: { ...styles.row, minHeight: 83, padding: space.lg, borderRadius: radius.sheet, overflow: 'hidden' },
  compact: { minHeight: 54, paddingVertical: space.xxs },
  rim: { ...StyleSheet.absoluteFill, borderRadius: radius.sheet, borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FFFFFF52', borderTopColor: '#FFFFFF8F' },
  title: { ...type.display, color: colors.ink, flex: 1, minWidth: 0 },
  arrow: { width: 32, height: 32, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  shrink: { transform: [{ scale: 0.991 }] },
});
