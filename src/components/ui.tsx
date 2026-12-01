import type { PressableProps } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Easing, Image, type ImageSourcePropType, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView,
  type ScrollViewProps, type StyleProp, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { demoPortrait } from '../demo/visuals';
import { useLocalPhotoUri } from '../features/space/media';
import { useIdentityResolver } from '../services/friends';
import { useAccountDemoPortrait, useAccountPhoto } from '../services/session';
import { colors, contentWidth, fixed, motion, radius, space, styles, touch, type, weight } from '../theme';
import { useFontScale } from './Typography';
import { useAppearance } from './appearance';
import { KeyboardInsets } from './keyboard-insets';
import { GlassLayer } from './material';
import { useDockClearance } from './liquid-dock';
import { DepthGlass } from './depth-glass';
import { LiquidSurface } from './liquid-surface';
import { isLiquidGlass } from '../demo/mode';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 21, color = colors.ink }: { name: IconName; size?: number; color?: ComponentProps<typeof Ionicons>['color'] }) {
  return <Ionicons accessible={false} name={name} size={size} color={color ?? undefined} />;
}

export function IconButton({ label, icon, onPress, color, tinted = false, disabled = false, iconOffsetX, iconSize, busy }: {
  label: string; icon: IconName; onPress: () => void; color?: ComponentProps<typeof Icon>['color']; tinted?: boolean; disabled?: boolean;
  iconOffsetX?: number; iconSize?: number; busy?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityState={{ disabled, busy }} onPress={onPress}
      style={({ pressed }) => [ui.iconButton, pressed && ui.pressed, disabled && ui.disabled]}>
      {({ pressed }) => <>
      {isLiquidGlass && (tinted || pressed)
        ? <DepthGlass level={tinted ? 'strong' : 'light'} roundness={radius.pill} tone={tinted ? 'brand' : 'clear'} rimOnly={!tinted} />
        : tinted && <GlassLayer tone="control" roundness={radius.pill} />}
      {iconOffsetX === undefined && !busy ? <Icon name={icon} color={color} size={iconSize} /> :
        <View pointerEvents="none" style={[ui.iconFace, { transform: [{ translateX: iconOffsetX ?? 0 }] }]}>
          {busy ? <ActivityIndicator size="small" color={color ?? colors.ink} /> : <Icon name={icon} color={color} size={iconSize} />}
        </View>}
      </>}
    </Pressable>
  );
}

export function Screen({ title, actions, children, inset = true, refreshing, onRefresh, solid = false, back, onScroll, fill = false, renderScroll }: {
  title?: string; actions?: ReactNode; children: ReactNode; inset?: boolean; refreshing?: boolean;
  onRefresh?: () => void; solid?: boolean; back?: () => void; onScroll?: ScrollViewProps['onScroll']; fill?: boolean;
  renderScroll?: (props: ScrollViewProps) => ReactNode;
}) {
  const clearance = useDockClearance();
  const scrollProps: ScrollViewProps = {
    onScroll, keyboardShouldPersistTaps: 'handled', showsVerticalScrollIndicator: false,
    refreshControl: onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.accent} /> : undefined,
    contentContainerStyle: [ui.column, inset && ui.inset, fill && ui.fill, !!clearance && { paddingBottom: space.xl + clearance }], children,
  };
  return (
    <SafeAreaView style={[ui.safe, solid && ui.white]} edges={back ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']}>
      {title && <TopBar title={title} actions={actions} back={back} />}
      {renderScroll ? renderScroll(scrollProps) : <ScrollView {...scrollProps} />}
    </SafeAreaView>
  );
}

export function TopBar({ title, actions, back }: { title: string; actions?: ReactNode; back?: () => void }) {
  const large = useFontScale() > 1;
  return <View style={ui.barWrap}>
    {isLiquidGlass && <DepthGlass level="light" roundness={0} rimOnly />}
    <View style={[ui.bar, ui.width, back && ui.backBar]}>
      {back && <IconButton label="返回" icon="chevron-back" onPress={back} />}
      <Text accessibilityRole="header" numberOfLines={large ? undefined : 1} style={[ui.title, back && ui.pageTitle]}>{title}</Text>
      <View style={styles.grow} />
      <View style={ui.actions}>{actions}</View>
    </View>
  </View>;
}

export function Tag({ children }: { children: string }) {
  return <View style={ui.tag}>
    {isLiquidGlass ? <DepthGlass level="light" roundness={radius.small} /> : <GlassLayer roundness={radius.small} />}
    <Text style={ui.tagText}>{children}</Text>
  </View>;
}

export function BrandMark({ size = 54 }: { size?: number }) {
  return <Image accessible={false} source={require('../../assets/icon.png')}
    style={{ width: size, height: size, borderRadius: size * 0.31 }} />;
}

export function Avatar({ name, source, size = 46, userId, localPhotoId }: {
  name: string; source?: ImageSourcePropType; size?: number; userId?: string; localPhotoId?: string;
}) {
  const accountPhoto = useAccountPhoto(userId);
  const uri = useLocalPhotoUri(localPhotoId ?? accountPhoto);
  const identity = useIdentityResolver()(userId);
  const sample = useAccountDemoPortrait(userId);
  const imageSource = uri ? { uri } : identity?.avatar ? { uri: 'data:image/jpeg;base64,' + identity.avatar } : sample ? demoPortrait(sample) ?? source : source;
  const shades = [colors.tint, colors.lavender, colors.ice, colors.search];
  const color = shades[(name.codePointAt(0) ?? 0) % shades.length];
  const frame = { width: size, height: size, borderRadius: size / 2 };
  return imageSource
    ? <Image accessible={false} source={imageSource} style={[frame, { backgroundColor: color }]} />
    : <View accessible={false} style={[ui.avatar, frame, { backgroundColor: color }]}>
      <Text allowFontScaling={false} style={[ui.avatarText, { fontSize: Math.round(size * 0.39) }]}>{Array.from(name)[0] || '朋'}</Text>
    </View>;
}

export function Button({ label, icon, onPress, onLongPress, disabled, capsule = false, variant = 'primary' }: {
  label: string; icon?: IconName; onPress: () => void; onLongPress?: PressableProps['onLongPress']; disabled?: boolean;
  capsule?: boolean;
  variant?: 'primary' | 'soft' | 'danger' | 'gradient' | 'quiet';
}) {
  const { reduced } = useAppearance();
  const primary = variant === 'primary' || variant === 'gradient';
  const foreground = variant === 'danger' ? colors.danger : colors.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
      disabled={disabled} onPress={onPress} onLongPress={onLongPress}
      style={({ pressed }) => [
        ui.button, capsule && { borderRadius: radius.pill }, variant === 'soft' && ui.soft,
        variant === 'danger' && ui.danger, pressed && ui.pressed,
        isLiquidGlass && pressed && !reduced && ui.compress, disabled && ui.disabled,
      ]}>
      {isLiquidGlass && variant !== 'quiet' ? <DepthGlass level={primary ? 'strong' : 'medium'}
        roundness={capsule ? radius.pill : radius.control} tone={primary ? 'brand' : 'clear'} rimOnly={variant === 'danger'} />
        : primary && <GlassLayer tone={variant === 'gradient' ? 'feature' : 'control'} />}
      {icon && <Icon name={icon} size={17} color={foreground} />}
      <Text style={[ui.buttonText, { color: foreground }]}>{label}</Text>
    </Pressable>
  );
}

export function SearchField({ label, value, onChangeText, onFocus, onBlur, variant, threeColor, ...props }: TextInputProps & {
  label: string; variant?: 'glass' | 'neutral'; threeColor?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const glazed = variant === 'glass';
  const neutral = variant === 'neutral';
  const capsule = glazed || neutral;
  const searchRadius = capsule ? radius.pill : radius.control;
  return <View style={[ui.search, capsule && ui.glassSearch,
    neutral && ui.neutralSearch]}>
    {glazed ? (isLiquidGlass ? <LiquidSurface finish="search" roundness={radius.pill} threeColor={threeColor} />
      : <GlassLayer tone={focused ? 'soft' : 'chrome'} roundness={radius.pill} />)
      : isLiquidGlass && <DepthGlass level="medium" roundness={searchRadius} />}
    <Icon name="search-outline" size={19} color={colors.quiet} />
    <TextInput {...props} accessibilityLabel={label} value={value} onChangeText={onChangeText}
      onFocus={capsule ? (event) => { setFocused(true); onFocus?.(event); } : onFocus}
      onBlur={capsule ? (event) => { setFocused(false); onBlur?.(event); } : onBlur}
      placeholderTextColor={colors.quiet} style={[ui.searchInput, glazed && ui.glassSearchInput, props.style]} />
    {focused && <View pointerEvents="none" style={ui.searchFocus} />}
    {!!value && <IconButton label="清空搜索" icon="close-circle-outline" onPress={() => onChangeText?.('')} />}
  </View>;
}

export function Notice({ children, action, onAction }: { children: string; action?: string; onAction?: () => void }) {
  return <View style={ui.notice} accessibilityLiveRegion="polite">
    {isLiquidGlass && <DepthGlass level="light" roundness={radius.control} rimOnly />}
    <Icon name="information-circle-outline" size={20} color={colors.accent} />
    <Text style={[styles.muted, styles.grow]}>{children}</Text>
    {action && onAction && <Button label={action} variant="quiet" onPress={onAction} />}
  </View>;
}

export function Empty({ children, busy = false, icon = 'chatbubble-ellipses-outline' }: {
  children: string; busy?: boolean; icon?: IconName;
}) {
  return <View style={ui.empty}>
    {busy ? <ActivityIndicator color={colors.accent} /> : <Icon name={icon} size={25} color={colors.quiet} />}
    <Text style={[styles.muted, ui.centerText]}>{children}</Text>
  </View>;
}

export function Section({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return <View style={ui.section}>
    <Text accessibilityRole="header" style={styles.section}>{title}</Text>
    {detail && <Text style={[styles.small, styles.grow]}>{detail}</Text>}
    {children}
  </View>;
}

export function ListRow({ title, detail, left, trailing, onPress, separator = true, style }: {
  title: string; detail?: string; left?: ReactNode; trailing?: ReactNode; onPress?: () => void; separator?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const content = <>
    {left}
    <View style={styles.grow}>
      <Text style={styles.strong} numberOfLines={2}>{title}</Text>
      {!!detail && <Text numberOfLines={3} style={styles.small}>{detail}</Text>}
    </View>
    {trailing ?? (onPress && <Icon name="chevron-forward" size={17} color={colors.quiet} />)}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail} onPress={onPress}
    style={({ pressed }) => [ui.listRow, separator && styles.divider, style, pressed && ui.pressed]}>{content}</Pressable>
    : <View style={[ui.listRow, separator && styles.divider, style]}>{content}</View>;
}

export function Sheet({ title, onClose, children, footer, tone, surface, scrimColor, avoidKeyboard = false, ...props }: ScrollViewProps & {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; tone?: 'neutral'; surface?: ReactNode; scrimColor?: string; avoidKeyboard?: boolean;
}) {
  const { reduced } = useAppearance();
  const entering = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      entering.setValue(1);
      return;
    }
    entering.setValue(0);
    const transition = Animated.timing(entering, {
      toValue: 1, duration: motion.sheet, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    transition.start();
    return () => transition.stop();
  }, [entering, reduced]);
  const content = <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[ui.scrim, scrimColor && { backgroundColor: scrimColor }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭浮层" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View style={[ui.sheetFrame, !reduced && {
        transform: [{ translateY: entering.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }]}>
      <SafeAreaView edges={['bottom', 'left', 'right']} accessibilityViewIsModal style={[ui.sheet, !!surface && { backgroundColor: 'transparent' }]}>
        {surface ?? (isLiquidGlass ? <DepthGlass level="strong" roundness={radius.sheet}
          corners={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }} />
          : (tone !== 'neutral' && <GlassLayer tone="chrome" roundness={radius.sheet} />))}
        <View accessibilityElementsHidden style={ui.grip} />
        <View style={ui.sheetTop}>
          <Text accessibilityRole="header" style={[styles.section, styles.grow]}>{title}</Text>
          <IconButton label="关闭" icon="close-outline" onPress={onClose} />
        </View>
        <ScrollView {...props} keyboardShouldPersistTaps="handled" contentContainerStyle={ui.sheetBody}>{children}</ScrollView>
        {footer && <View style={ui.sheetFooter}>{footer}</View>}
      </SafeAreaView>
      </Animated.View>
    </KeyboardAvoidingView>;
  return <Modal visible animationType={reduced ? 'none' : 'fade'} transparent onRequestClose={onClose}>
    {avoidKeyboard && Platform.OS === 'android' ? <KeyboardInsets>{content}</KeyboardInsets> : content}
  </Modal>;
}

export function LoadingSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}>
    {Array.from({ length: rows }, (_, index) => <View key={index} aria-hidden style={ui.skeletonRow}>
      <View style={ui.skeletonAvatar} />
      <View style={styles.grow}>
        <View style={[ui.skeletonLine, { width: '43%' }]} />
        <View style={[ui.skeletonLine, { width: index % 2 === 0 ? '76%' : '63%' }]} />
      </View>
    </View>)}
  </View>;
}

export function Segments<T extends string>({ options, value, onChange, label }: {
  options: readonly { id: T; label: string }[]; value?: T; onChange: (value: T) => void; label: string;
}) {
  return <View accessibilityLabel={label} style={ui.segments}>
    {options.map((option) => <Pressable key={option.id} accessibilityRole="button"
      accessibilityState={{ selected: option.id === value }} onPress={() => onChange(option.id)}
      style={({ pressed }) => [ui.segment, option.id === value && ui.activeSegment, pressed && ui.pressed]}>
      {option.id === value && <GlassLayer roundness={radius.small} />}
      <Text style={[ui.segmentText, option.id === value && ui.activeSegmentText]}>{option.label}</Text>
    </Pressable>)}
  </View>;
}

export function MaterialCard({ children }: { children: ReactNode }) {
  return <View style={styles.card}>
    {isLiquidGlass && <DepthGlass level="medium" roundness={radius.surface} />}
    {children}
  </View>;
}

export function SettingGroup({ children, title }: { children: ReactNode; title?: string }) {
  return <View style={ui.settings}>
    {!!title && <View style={ui.settingLabel}><Section title={title} /></View>}
    <View style={ui.settingRows}>
      {isLiquidGlass && <DepthGlass level="light" roundness={radius.surface} rimOnly />}
      {children}
    </View>
  </View>;
}

const ui = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.backdrop },
  white: { backgroundColor: colors.panel },
  width: { width: '100%', maxWidth: contentWidth, alignSelf: 'center' },
  column: { width: '100%', maxWidth: contentWidth, alignSelf: 'center', paddingBottom: space.xl },
  fill: { flexGrow: 1 },
  inset: { paddingHorizontal: space.md, paddingTop: space.sm, gap: space.md },
  barWrap: { backgroundColor: colors.panel },
  bar: { minHeight: 60, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  backBar: { minHeight: 54, paddingLeft: space.xxs },
  title: { flexShrink: 1, ...type.title, color: colors.text },
  pageTitle: { ...type.heading },
  actions: { flexDirection: 'row', alignItems: 'center' },
  tag: { alignSelf: 'center', borderRadius: radius.small, flexShrink: 0, paddingHorizontal: space.xs, paddingVertical: 2 },
  tagText: { ...type.tag, color: colors.ink },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.ink, fontWeight: weight.medium },
  iconButton: { width: touch, minHeight: touch, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconFace: { width: 21, height: 24, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: touch, borderRadius: radius.control, paddingHorizontal: space.sm, paddingVertical: space.xs, gap: space.xs,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', flexShrink: 1 },
  soft: { backgroundColor: colors.search },
  danger: { backgroundColor: colors.dangerSurface },
  pressed: { opacity: 0.76 },
  compress: { transform: [{ scale: .986 }] },
  disabled: { opacity: 0.48 },
  buttonText: { ...type.control, flexShrink: 1, textAlign: 'center' },
  search: { minHeight: touch, borderRadius: radius.control, backgroundColor: colors.search, flexDirection: 'row',
    alignItems: 'center', paddingLeft: space.sm, gap: space.xs },
  glassSearch: { minHeight: touch + space.xxs, borderRadius: radius.pill, backgroundColor: 'transparent',
    paddingLeft: space.md, ...(isLiquidGlass && { boxShadow: '0px 3px 7px #51465523' }) },
  neutralSearch: { backgroundColor: colors.panel, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  searchFocus: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.accent },
  searchInput: { flex: 1, minWidth: 0, minHeight: touch, paddingVertical: space.xs, paddingRight: space.xs, ...type.support, color: colors.text },
  glassSearchInput: { position: 'relative', zIndex: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs, backgroundColor: colors.lavender, borderRadius: radius.control,
    minHeight: touch, paddingHorizontal: space.sm, paddingVertical: space.xxs },
  empty: { gap: space.xs, minHeight: 112, padding: space.lg, justifyContent: 'center', alignItems: 'center' },
  centerText: { textAlign: 'center' },
  section: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.xs, minHeight: 26 },
  listRow: { ...styles.row, minHeight: 60, paddingVertical: space.xs, paddingHorizontal: space.sm },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: fixed.overlay },
  sheetFrame: { width: '100%', maxWidth: contentWidth, maxHeight: '90%', alignSelf: 'center' },
  sheet: { flexShrink: 1, backgroundColor: colors.panel, borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet, paddingBottom: space.xs, overflow: 'hidden' },
  grip: { height: 4, width: 30, borderRadius: 2, alignSelf: 'center', marginTop: space.xs, backgroundColor: colors.border },
  sheetTop: { ...styles.row, ...styles.divider, paddingLeft: space.md, paddingRight: space.xs },
  sheetBody: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  sheetFooter: { paddingHorizontal: space.md, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  skeletonRow: { ...styles.row, minHeight: 72, paddingHorizontal: space.md },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.search },
  skeletonLine: { height: 8, borderRadius: 4, marginVertical: space.xxs, backgroundColor: colors.search },
  segments: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 0, ...styles.divider },
  segment: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.xs, paddingVertical: space.xxs },
  activeSegment: { borderRadius: radius.small },
  segmentText: { ...type.control, color: colors.muted },
  activeSegmentText: { color: colors.ink },
  settings: { gap: space.xs },
  settingLabel: { paddingHorizontal: space.xxs },
  settingRows: { borderRadius: radius.surface, backgroundColor: colors.panel, overflow: 'hidden' },
});
